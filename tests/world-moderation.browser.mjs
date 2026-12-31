import assert from "node:assert/strict";
import { execFile, spawn } from "node:child_process";
import { randomBytes, randomUUID } from "node:crypto";
import { once } from "node:events";
import { mkdir, mkdtemp, readFile, writeFile } from "node:fs/promises";
import { createServer } from "node:net";
import path from "node:path";
import { setTimeout as delay } from "node:timers/promises";
import { fileURLToPath } from "node:url";
import { promisify } from "node:util";
import { PGlite } from "@electric-sql/pglite";
import { chromium } from "playwright";

const root = fileURLToPath(new URL("../", import.meta.url));
const port = Number(process.argv[2] ?? "4362");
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
  DATABASE_URL: "",
  POSTGRES_URL: "",
  SUPABASE_DATABASE_URL: "",
  SUPABASE_URL: "",
  SUPABASE_SECRET_KEY: "",
  SUPABASE_SERVICE_ROLE_KEY: "",
  SUPABASE_PUBLISHABLE_KEY: "",
  SUPABASE_ANON_KEY: "",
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
  denied: {},
  shownStatuses: [],
  transitions: [],
  audit: [],
  pageErrors: 0,
  offOrigin: 0,
};
let browser;
let server;
let stage = "initializing local fixture";

function begin(nextStage) {
  stage = nextStage;
  console.log(`[moderation] ${stage}`);
}

async function bounded(pending, timeout = 30_000) {
  const controller = new AbortController();
  try {
    return await Promise.race([
      pending,
      delay(timeout, undefined, { signal: controller.signal, ref: false }).then(() => {
        throw new Error(`Timed out while ${stage}`);
      }),
    ]);
  } finally {
    controller.abort();
  }
}

function command(args) {
  return execute(process.execPath, args, {
    cwd: root,
    env: childEnv,
    windowsHide: true,
    timeout: 180_000,
  });
}

async function start() {
  const probe = createServer();
  const ready = once(probe, "listening");
  probe.listen(port, "127.0.0.1");
  await ready;
  const closed = once(probe, "close");
  probe.close();
  await closed;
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
  await bounded(exited, 15_000);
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
    evidence.offOrigin++;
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
  page.on("pageerror", () => evidence.pageErrors++);
  const response = await page.goto(`${origin}/showcases/manage`, {
    waitUntil: "domcontentloaded",
  });
  assert.equal(response.status(), 200);
  assert.equal(new URL(page.url()).pathname, "/showcases/manage");
  return page;
}

async function listReport(reviewer, reportId, status) {
  const response = await reviewer.context.request.get(
    `${origin}${pathReview}?status=${status}`,
  );
  assert.equal(response.status(), 200);
  const { reports } = await bounded(response.json());
  assert.equal(reports.length, 1);
  const [listed] = reports;
  assert.equal(listed.id, reportId);
  assert.equal(listed.status, status);
  return listed;
}

async function deniedHistory(member, reportId) {
  const statuses = ["received", "reviewing", "resolved"];
  const history = [];
  for (const status of statuses) {
    const result = await member.context.request.get(
      `${origin}${pathReview}?status=${status}`,
    );
    assert.equal(result.status(), 403);
    assert.deepEqual(await result.json(), { error: "forbidden" });
    history.push(result.status());
  }
  const attemptedReview = await member.context.request.post(origin + pathReview, {
    headers,
    data: { reportId, action: "resolve" },
  });
  assert.equal(attemptedReview.status(), 403);
  return { history, resolve: attemptedReview.status() };
}

async function checkAudit(report, reporter, reviewer) {
  const data = await readFile(snapshot);
  const db = new PGlite({ loadDataDir: new Blob([data]) });
  try {
    const { rows: stored } = await db.query(
      "SELECT status, reporter_user_id, evidence_kind FROM world_venue_reports WHERE id = $1",
      [report.id],
    );
    assert.equal(stored.length, 1);
    assert.deepEqual(stored[0], {
      status: "resolved",
      reporter_user_id: reporter.userId,
      evidence_kind: "world-chat",
    });
    const { rows: events } = await db.query(
      `SELECT event.status, event.actor_user_id, event.note, event.created_at,
              EXISTS (SELECT 1 FROM showcase_content_operators
                      WHERE user_id = event.actor_user_id) AS content_operator
       FROM world_venue_report_events AS event
       WHERE event.report_id = $1
       ORDER BY event.created_at`,
      [report.id],
    );
    const expected = ["received", "reviewing", "resolved"];
    assert.deepEqual(
      events.map(({ status }) => status),
      expected,
    );
    assert.deepEqual(
      report.events.map(({ status }) => status),
      expected,
    );
    for (let index = 0; index < events.length; index++) {
      const event = events[index];
      const shown = report.events[index];
      const isReviewAction = index > 0;
      assert.equal(
        event.actor_user_id,
        isReviewAction ? reviewer.userId : reporter.userId,
      );
      assert.equal(event.content_operator, isReviewAction);
      assert.equal(new Date(event.created_at).getTime(), shown.createdAt);
      assert.equal(event.note, shown.note);
      evidence.audit.push({
        status: event.status,
        actorRole: isReviewAction ? "content-operator" : "reporter",
        actorMatched: true,
        timestampMatched: true,
        noteMatched: true,
      });
    }
  } finally {
    await db.close();
  }
}

try {
  begin("migrating the isolated database and starting the production server");
  evidence.buildId = (
    await readFile(path.join(root, ".next", "BUILD_ID"), "utf8")
  ).trim();
  await command(["scripts/migrate-database.mjs"]);
  await start();
  browser = await chromium.launch({ channel: "chrome" });
  evidence.browser = browser.version();
  begin("signing in three independent fixture accounts");
  const reporter = await signup("Local report witness");
  const target = await signup("Local reported account");
  const reviewer = await signup("Local content operator");
  begin("filing an authenticated report with global chat evidence");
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
  begin("losing a mobile receipt after commit and retrying in the same dialog");
  const venue = await reporter.context.newPage();
  venue.on("pageerror", () => evidence.pageErrors++);
  await venue.setViewportSize({ width: 390, height: 844 });
  await venue.addInitScript(() => {
    Object.defineProperty(navigator, "connection", {
      configurable: true,
      value: { saveData: true },
    });
  });
  await venue.goto(`${origin}/venue`);
  await venue.locator('[data-venue-mode="lite"]').waitFor();
  await venue.locator('[data-world-connection="connected"]').waitFor();
  const tour = venue.getByTestId("world-venue-tour");
  if (await tour.isVisible()) await tour.getByRole("button", { name: "Skip" }).click();
  await venue.getByTestId("world-panel-chat").click();
  await venue.getByTestId("world-chat-report").first().click();
  const dialog = venue.getByTestId("world-social-confirmation");
  await dialog.getByText(/Reports are saved for review/).waitFor();
  await dialog.getByLabel("Reason", { exact: true }).selectOption("harassment");
  const details = dialog.getByLabel("Details (optional)", { exact: true });
  await details.fill("Local operator review note");
  const submit = dialog.getByRole("button", { name: "Submit report" });
  assert.ok(await dialog.evaluate((el) => el.scrollWidth <= el.clientWidth));
  let committed;
  let receipt;
  await venue.route(
    origin + pathReport,
    async (route) => {
      const saved = await route.fetch();
      assert.equal(saved.status(), 201);
      if (!committed) {
        committed = await saved.json();
        await route.abort("failed");
      } else {
        receipt = await saved.json();
        await route.fulfill({ response: saved });
      }
    },
    { times: 2 },
  );
  await submit.click();
  await dialog
    .getByRole("alert")
    .filter({ hasText: /confirm receipt/ })
    .waitFor();
  assert.equal(await details.inputValue(), "Local operator review note");
  await submit.click();
  await venue.getByText("Report submitted.", { exact: true }).waitFor();
  assert.deepEqual(receipt, committed);
  await venue.close();
  evidence.checks.push(
    "Mobile retry after a lost response returned the original receipt",
  );
  assert.deepEqual(Object.keys(receipt).sort(), ["id", "status"]);
  assert.equal(receipt.status, "received");
  assert.equal((await target.context.request.get(origin + pathReview)).status(), 403);
  evidence.checks.push(
    "Authenticated world chat evidence submitted; target has no queue access",
  );

  begin("granting separate stage and content roles on the stopped fixture");
  await stop();
  for (const [member, role] of [
    [reporter, "stage"],
    [reviewer, "content"],
  ]) {
    if (role === "content") {
      await start();
      const gapPage = await openManage(reporter);
      await gapPage.getByTestId("report-coverage-gap").waitFor();
      assert.equal(await gapPage.getByTestId("venue-report-queue").count(), 0);
      assert.equal(await gapPage.getByText(text, { exact: true }).count(), 0);
      await gapPage.close();
      await stop();
      evidence.checks.push(
        "Stage operator sees a gap without evidence or reviewer access",
      );
    }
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
  begin("checking history and mutation denials for the target and stage-only operator");
  evidence.denied.target = await deniedHistory(target, receipt.id);
  evidence.denied.stageOnlyOperator = await deniedHistory(reporter, receipt.id);
  const stagePage = await openManage(reporter);
  assert.equal(await stagePage.getByTestId("venue-report-queue").count(), 0);
  await stagePage.close();
  evidence.checks.push("Stage-only operator has no moderation queue in the browser");

  begin("checking the expiry timer on an open tab with a shortened test deadline");
  const expiring = await openManage(reviewer);
  const expiryQueue = expiring.getByTestId("venue-report-queue");
  await expiring.route(
    `${origin}${pathReview}?status=received`,
    async (route) => {
      const response = await route.fetch();
      const data = await response.json();
      await route.fulfill({
        response,
        json: { ...data, accessUntil: data.observedAt + 2000 },
      });
    },
    { times: 1 },
  );
  const [refreshed] = await Promise.all([
    expiring.waitForResponse(
      (r) => r.url() === `${origin}${pathReview}?status=received`,
      { timeout: 8000 },
    ),
    expiryQueue.getByRole("button", { name: "Refresh reports" }).click(),
  ]);
  assert.equal(refreshed.status(), 200);
  await expiryQueue.getByText(/Less than an hour left/).waitFor({ timeout: 8000 });
  await expiring.getByText(/Review access has ended/).waitFor({ timeout: 8000 });
  assert.equal(await expiryQueue.count(), 0);
  await expiring.close();
  evidence.checks.push("Shortened UI test deadline warns and hides an open queue");

  begin("opening the received queue as the content operator");
  const page = await openManage(reviewer);
  const queue = page.getByTestId("venue-report-queue");
  const entry = queue.getByTestId("venue-report");
  await queue.getByRole("heading", { name: "Venue reports" }).waitFor();
  async function verifyQueue(label, status) {
    await queue
      .getByRole("button", { name: label, exact: true, pressed: true })
      .waitFor();
    await entry.getByText(text, { exact: true }).waitFor();
    assert.equal(
      await entry.getByText("Local report witness", { exact: true }).count(),
      0,
    );
    const listed = await listReport(reviewer, receipt.id, status);
    assert.equal(listed.evidence.text, text);
    assert.ok(!JSON.stringify(listed).includes(reporter.userId));
    assert.ok(!JSON.stringify(listed).includes(reviewer.userId));
    assert.ok(!JSON.stringify(listed).includes("Local report witness"));
    evidence.shownStatuses.push(status);
    return listed;
  }
  async function clickReview(button, expected) {
    const action = expected === "reviewing" ? "review" : "resolve";
    const [response] = await Promise.all([
      page.waitForResponse(
        (response) =>
          new URL(response.url()).pathname === pathReview &&
          response.request().method() === "POST" &&
          response.request().postDataJSON()?.action === action &&
          response.request().postDataJSON()?.reportId === receipt.id,
        { timeout: 30_000 },
      ),
      entry.getByRole("button", { name: button, exact: true }).click(),
    ]);
    assert.equal(response.status(), 200);
    // Confirm the transition through the updated queue and its authenticated GET.
    evidence.transitions.push({ action, http: response.status() });
    await entry.waitFor({ state: "detached" });
  }

  const handoff = queue.getByTestId("report-handoff");
  await verifyQueue("Received", "received");
  assert.match(await handoff.textContent(), /review · 1 \/ Under review · 0/);
  begin("starting review in the browser");
  await clickReview("Start review", "reviewing");
  assert.match(await handoff.textContent(), /review · 0 \/ Under review · 1/);
  begin("checking the reviewing queue and submitting a resolution in the browser");
  await queue.getByRole("button", { name: "Under review", exact: true }).click();
  await verifyQueue("Under review", "reviewing");
  await entry.getByLabel("Review note (optional)").fill("Verified without a sanction");
  await clickReview("Mark resolved", "resolved");
  assert.match(await handoff.textContent(), /review · 0 \/ Under review · 0/);
  begin("reading the resolved queue and opening its audit history");
  await queue.getByRole("button", { name: "Resolved", exact: true }).click();
  const resolved = await verifyQueue("Resolved", "resolved");
  await entry.getByText("Report history", { exact: true }).click();
  await entry.getByText("Verified without a sanction", { exact: true }).waitFor();
  for (const label of ["Received", "Under review", "Resolved"]) {
    await entry.getByText(label, { exact: true }).waitFor();
  }
  evidence.checks.push(
    "Content operator reviews and resolves in the browser with protected audit history",
  );
  begin("checking resolved history denials once more");
  evidence.denied.targetAfterResolution = await deniedHistory(target, receipt.id);
  evidence.denied.stageOnlyAfterResolution = await deniedHistory(reporter, receipt.id);
  assert.equal(evidence.pageErrors, 0);
  assert.equal(evidence.offOrigin, 0);
  begin(
    "matching the browser statuses and redacted history against the persisted audit",
  );
  await stop();
  await checkAudit(resolved, reporter, reviewer);
  evidence.checks.push(
    "Stored actor, role, event time and note match each operator transition",
  );
  begin("revoking reviewer access while their history is open");
  await command([
    "scripts/manage-showcase-operator.mjs",
    "revoke",
    reviewer.userId,
    "--snapshot",
    snapshot,
    "--isolated",
    "--server-stopped",
    "--role",
    "content",
  ]);
  await start();
  await page.evaluate(() => document.dispatchEvent(new Event("visibilitychange")));
  await page.getByText(/Review access has ended/).waitFor();
  assert.equal(await queue.count(), 0);
  assert.equal(await page.getByText(text, { exact: true }).count(), 0);
  assert.equal((await reviewer.context.request.get(origin + pathReview)).status(), 403);
  assert.equal(evidence.pageErrors, 0);
  assert.equal(evidence.offOrigin, 0);
  evidence.checks.push("Revocation hides evidence and blocks the former reviewer");
  evidence.status = "PASS";
} catch (error) {
  evidence.failure = { stage, type: error instanceof Error ? error.name : "unknown" };
  throw error;
} finally {
  try {
    await stop();
  } finally {
    await mkdir(path.dirname(evidenceFile), { recursive: true });
    const json = `${JSON.stringify(evidence, null, 2)}\n`;
    assert.doesNotMatch(
      json,
      /[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,}|\b[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}\b|session[_-]token|LocalReport!|Bearer\s/i,
      "Evidence must not contain fixture credentials or identifiers",
    );
    await writeFile(evidenceFile, json);
    if (browser) await bounded(browser.close(), 15_000);
  }
}
