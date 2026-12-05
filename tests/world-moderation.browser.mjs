import assert from "node:assert/strict";
import { execFile, spawn } from "node:child_process";
import { randomBytes, randomUUID } from "node:crypto";
import { once } from "node:events";
import { mkdir, mkdtemp, writeFile } from "node:fs/promises";
import path from "node:path";
import { setTimeout as delay } from "node:timers/promises";
import { fileURLToPath } from "node:url";
import { promisify } from "node:util";
import { chromium } from "playwright";

const root = fileURLToPath(new URL("../", import.meta.url));
const port = Number(process.argv[2] ?? "4345");
assert.ok(Number.isInteger(port) && port > 1023 && port < 65_536);
const origin = `http://127.0.0.1:${port}`;
const fixtureRoot = path.join(root, ".data", "service-03-d");
await mkdir(fixtureRoot, { recursive: true });
const fixture = await mkdtemp(path.join(fixtureRoot, "world-social-03-moderation-"));
const snapshot = path.join(fixture, "postgres.tar.gz");
const evidenceFile =
  process.env.KC_WORLD_MODERATION_EVIDENCE ?? path.join(fixture, "browser.json");
const childEnv = Object.fromEntries(
  Object.entries(process.env).filter(
    ([key]) =>
      !/^(DATABASE_URL|POSTGRES_URL|KC_|SUPABASE_|NEXT_PUBLIC_SUPABASE_|VERCEL|BETTER_AUTH_|WEBRTC_|WORLD_|npm_|NODE_ENV$)/i.test(
        key,
      ),
  ),
);
Object.assign(childEnv, {
  NEXT_TELEMETRY_DISABLED: "1",
  WORLD_LOCAL_PREVIEW: "1",
  BETTER_AUTH_URL: origin,
  BETTER_AUTH_SECRET: randomBytes(32).toString("hex"),
  KC_DATABASE_FILE: snapshot,
  KC_TRACK_STORAGE_DIR: path.join(fixture, "tracks"),
  KC_MEDIA_STORAGE_DIR: path.join(fixture, "artwork"),
});

const execute = promisify(execFile);
const next = path.join(root, "node_modules", "next", "dist", "bin", "next");
const headers = { origin };
const pathReport = "/api/venue/world/reports";
const pathReview = "/api/showcase/venue-reports";
const evidence = {
  status: "FAIL",
  browser: null,
  checks: [],
  pageErrors: [],
  offOrigin: [],
};
let browser;
let server;

function command(args) {
  return execute(process.execPath, args, {
    cwd: root,
    env: childEnv,
    windowsHide: true,
    timeout: 180_000,
  });
}

async function start() {
  server = spawn(
    process.execPath,
    [next, "start", "--hostname", "127.0.0.1", "--port", String(port)],
    {
      cwd: root,
      env: childEnv,
      stdio: ["ignore", "pipe", "pipe"],
      windowsHide: true,
    },
  );
  server.stdout.pipe(process.stdout, { end: false });
  server.stderr.pipe(process.stderr, { end: false });
  const deadline = performance.now() + 100_000;
  do {
    if (server.exitCode !== null)
      throw new Error("The fixture server exited before readiness");
    try {
      const response = await fetch(`${origin}/api/venue/identity`, {
        signal: AbortSignal.timeout(2000),
      });
      if (response.ok && (await response.json()).mode === "local") return;
    } catch {
      // The fixture server has not started listening yet.
    }
    await delay(250);
  } while (performance.now() < deadline);
  throw new Error("The production venue fixture did not start");
}

async function stop() {
  if (!server || server.exitCode !== null || server.signalCode !== null) return;
  const exited = once(server, "exit");
  server.kill();
  await exited;
}

async function signup(name) {
  const context = await browser.newContext({ serviceWorkers: "block" });
  await context.route("**/*", (route) => {
    const target = new URL(route.request().url());
    if (
      target.origin === origin ||
      target.protocol === "data:" ||
      target.protocol === "blob:"
    ) {
      return route.continue();
    }
    evidence.offOrigin.push(target.origin);
    return route.abort();
  });
  const signup = await context.request.post(`${origin}/api/auth/sign-up/email`, {
    headers,
    timeout: 60_000,
    data: {
      name,
      email: `${randomUUID()}@example.test`,
      password: `LocalReport!${randomUUID()}`,
    },
  });
  assert.equal(signup.status(), 200);
  const { user } = await signup.json();
  const response = await context.request.get(`${origin}/api/venue/identity`);
  assert.equal(response.status(), 200);
  const identity = await response.json();
  assert.equal(identity.mode, "local");
  assert.equal(identity.identity.displayName, name);
  return { context, userId: user.id, publicId: identity.identity.publicId };
}

async function join(member) {
  const connectionId = randomUUID();
  const response = await member.context.request.post(`${origin}/api/venue/world`, {
    headers,
    data: { type: "join", connectionId },
  });
  assert.equal(response.status(), 200);
  assert.equal((await response.json()).selfId, member.publicId);
  return { ...headers, "x-world-connection-id": connectionId };
}

async function openManage(member) {
  const page = await member.context.newPage();
  page.setDefaultTimeout(60_000);
  page.on("pageerror", (error) => evidence.pageErrors.push(error.message));
  const response = await page.goto(`${origin}/showcases/manage`, {
    waitUntil: "domcontentloaded",
  });
  assert.equal(response.status(), 200);
  assert.equal(new URL(page.url()).pathname, "/showcases/manage");
  return page;
}

try {
  await command(["scripts/migrate-database.mjs"]);
  await start();
  browser = await chromium.launch({ channel: "chrome" });
  evidence.browser = browser.version();
  const reporter = await signup("Local report witness");
  const target = await signup("Local reported account");
  const reviewer = await signup("Local content operator");
  const targetLease = await join(target);
  const text = "Operator fixture evidence";
  const chat = await target.context.request.post(`${origin}/api/venue/world/chat`, {
    headers: targetLease,
    data: { clientId: randomUUID(), text },
  });
  assert.equal(chat.status(), 200);
  const { message } = await chat.json();
  assert.equal(message.senderId, target.publicId);
  const reporterLease = await join(reporter);
  const selfReport = await reporter.context.request.post(origin + pathReport, {
    headers: reporterLease,
    data: { targetId: reporter.publicId.toUpperCase(), reason: "spam" },
  });
  assert.equal(selfReport.status(), 403);
  const report = await reporter.context.request.post(origin + pathReport, {
    headers: reporterLease,
    data: {
      targetId: target.publicId,
      reason: "harassment",
      details: "Local operator review note",
      evidence: { kind: "world-chat", id: message.id },
    },
  });
  assert.equal(report.status(), 201);
  const receipt = await report.json();
  assert.deepEqual(Object.keys(receipt).sort(), ["id", "status"]);
  assert.equal(receipt.status, "received");
  assert.equal((await target.context.request.get(origin + pathReview)).status(), 403);
  evidence.checks.push(
    "Authenticated world chat evidence submitted; target has no queue access",
  );

  await stop();
  for (const [member, role] of [
    [reporter, "stage"],
    [reviewer, "content"],
  ]) {
    await command([
      "scripts/manage-showcase-operator.mjs",
      "grant",
      member.userId,
      "--snapshot",
      snapshot,
      "--isolated",
      "--server-stopped",
      "--role",
      role,
    ]);
  }
  await start();
  assert.equal((await reporter.context.request.get(origin + pathReview)).status(), 403);
  const stagePage = await openManage(reporter);
  assert.equal(await stagePage.getByTestId("venue-report-queue").count(), 0);
  await stagePage.close();
  evidence.checks.push("Stage-only operator has no moderation queue in the browser");

  const page = await openManage(reviewer);
  const queue = page.getByTestId("venue-report-queue");
  const entry = queue.getByTestId("venue-report");
  await queue.getByRole("heading", { name: "Venue reports" }).waitFor();
  await entry.getByText(text, { exact: true }).waitFor();
  assert.equal(
    await entry.getByText("Local report witness", { exact: true }).count(),
    0,
  );
  async function clickReview(button, expected) {
    const [response] = await Promise.all([
      page.waitForResponse(
        (response) =>
          new URL(response.url()).pathname === pathReview &&
          response.request().method() === "POST",
        { timeout: 30_000 },
      ),
      entry.getByRole("button", { name: button, exact: true }).click(),
    ]);
    assert.equal(response.status(), 200);
    assert.equal((await response.json()).status, expected);
    await entry.waitFor({ state: "detached" });
  }

  await clickReview("Start review", "reviewing");
  evidence.checks.push("Content operator records review from the browser");
  await queue.getByRole("button", { name: "Under review" }).click();
  await entry.getByRole("button", { name: "Mark resolved" }).waitFor();
  await entry.getByLabel("Review note (optional)").fill("Verified without a sanction");
  await clickReview("Mark resolved", "resolved");
  await queue.getByRole("button", { name: "Resolved" }).click();
  await entry.getByText(text, { exact: true }).waitFor();
  await entry.getByText("Report history", { exact: true }).click();
  await entry.getByText("Verified without a sanction", { exact: true }).waitFor();
  const read = await reviewer.context.request.get(
    `${origin + pathReview}?status=resolved`,
  );
  assert.equal(read.status(), 200);
  const { reports } = await read.json();
  const resolved = reports.find(({ id }) => id === receipt.id);
  assert.deepEqual(
    resolved.events.map(({ status }) => status),
    ["received", "reviewing", "resolved"],
  );
  assert.ok(!JSON.stringify(resolved).includes(reporter.userId));
  assert.ok(!JSON.stringify(resolved).includes("Local report witness"));
  evidence.checks.push(
    "Content operator reviews and resolves in the browser with protected audit history",
  );
  assert.deepEqual(evidence.pageErrors, []);
  assert.deepEqual(evidence.offOrigin, []);
  evidence.status = "PASS";
} catch (error) {
  evidence.failure =
    error instanceof Error
      ? error.message.replaceAll(origin, "<loopback>")
      : String(error);
  throw error;
} finally {
  await stop();
  await mkdir(path.dirname(evidenceFile), { recursive: true });
  await writeFile(evidenceFile, `${JSON.stringify(evidence, null, 2)}\n`);
  await browser?.close();
}
