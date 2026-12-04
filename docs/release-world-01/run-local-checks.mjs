import assert from "node:assert/strict";
import { execFile, spawn } from "node:child_process";
import { randomBytes } from "node:crypto";
import { cp, mkdir, mkdtemp, readFile, realpath, rm, writeFile } from "node:fs/promises";
import { createServer } from "node:net";
import { homedir } from "node:os";
import path from "node:path";
import { setTimeout as pause } from "node:timers/promises";
import { fileURLToPath } from "node:url";
import { promisify } from "node:util";

const reportDir = path.dirname(fileURLToPath(import.meta.url));
const repository = path.resolve(reportDir, "../..");
const next = path.join(repository, "node_modules/next/dist/bin/next");
const suite = process.argv[2] ?? "release";
assert.ok(
  ["release", "core", "booking", "reservations", "regressions", "easter", "build"].includes(suite),
  "Use release, core, booking, reservations, regressions, easter, or build.",
);
const scratchParent = path.join(repository, ".data", "service-03-c");
await mkdir(scratchParent, { recursive: true });
const parent = await realpath(scratchParent);
assert.equal(parent, scratchParent);
const scratch = await mkdtemp(path.join(parent, "release-world-01-"));
const project = path.join(scratch, "project");
const reports = path.join(reportDir, "evidence");
await mkdir(reports, { recursive: true });
const results = [];
const execute = promisify(execFile);

async function availablePort() {
  const socket = createServer();
  await new Promise((resolve, reject) => {
    socket.once("error", reject);
    socket.listen(0, "127.0.0.1", resolve);
  });
  const { port } = socket.address();
  await new Promise((resolve) => socket.close(resolve));
  return port;
}

function redacted(value) {
  const userDirectory = homedir();
  return value
    .replaceAll(repository, "<workspace>")
    .replaceAll(repository.split(path.sep).join("/"), "<workspace>")
    .replaceAll(userDirectory, "<user-directory>")
    .replaceAll(userDirectory.split(path.sep).join("/"), "<user-directory>")
    .replace(/[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,}/gi, "<test-email>");
}

function start(args, env, cwd = repository) {
  const child = spawn(process.execPath, args, {
    cwd, env, windowsHide: true, detached: process.platform !== "win32",
    stdio: ["ignore", "pipe", "pipe"],
  });
  let transcript = "";
  for (const stream of [child.stdout, child.stderr]) {
    stream.setEncoding("utf8");
    stream.on("data", (chunk) => { transcript += chunk; });
  }
  const done = new Promise((resolve, reject) => {
    child.once("error", reject);
    child.once("close", (code, signal) => resolve({ code, signal }));
  });
  return { child, done, log: () => redacted(transcript) };
}

async function stop(run) {
  if (run.child.exitCode === null && run.child.signalCode === null) {
    if (process.platform === "win32") {
      await execute("taskkill.exe", ["/PID", String(run.child.pid), "/T", "/F"], { windowsHide: true })
        .catch((error) => {
          if (run.child.exitCode === null && run.child.signalCode === null) throw error;
        });
    } else {
      process.kill(-run.child.pid, "SIGTERM");
    }
  }
  await run.done;
}

async function check(label, args, env, timeoutMs = 120_000, cwd = repository) {
  const started = performance.now();
  const run = start(args, env, cwd);
  const result = await Promise.race([run.done, pause(timeoutMs, null, { ref: false })]);
  if (!result) await stop(run);
  const code = result?.code ?? 124;
  const entry = { label, code, elapsedMs: Math.round(performance.now() - started), output: run.log() };
  results.push(entry);
  console.log(`${label} exit ${code} (${entry.elapsedMs} ms)`);
  if (code !== 0) {
    console.error(entry.output);
    throw new Error(`${label} failed`);
  }
}

async function server(origin, env, label, body) {
  const dev = start([next, "start", "--hostname", "127.0.0.1", "--port", new URL(origin).port], env, project);
  try {
    let identity;
    const deadline = Date.now() + 90_000;
    while (!identity && Date.now() < deadline && dev.child.exitCode === null) {
      try {
        const response = await fetch(`${origin}/api/venue/identity`, { signal: AbortSignal.timeout(5000) });
        if (response.ok) identity = await response.json();
      } catch {
        // The fixture server may still be binding or opening its database.
      }
      if (!identity) await pause(350);
    }
    assert.equal(identity?.mode, "local", "Use the memory presence adapter.");
    assert.deepEqual(identity.iceServers, [], "Use no external ICE servers.");
    assert.equal(identity.identity, null, "The readiness request must be anonymous.");
    const gate = await fetch(`${origin}/api/venue/world`, { signal: AbortSignal.timeout(5000) });
    const gateStatus = env.WORLD_LOCAL_PREVIEW === "1" ? 401 : 404;
    assert.equal(gate.status, gateStatus, "The world state endpoint must enforce its local feature gate.");
    results.push({ label: `${label} unauthenticated world endpoint`, code: 0, status: gate.status });
    for (const route of ["/auth", "/venue", "/api/showcase/session"]) {
      const response = await fetch(new URL(route, origin), { signal: AbortSignal.timeout(45_000) });
      assert.equal(response.status, 200, `Warm ${route}`);
      await response.arrayBuffer();
    }
    await body();
    await rm(path.join(reports, `${label}-server-failure.log`), { force: true });
  } catch (error) {
    await writeFile(path.join(reports, `${label}-server-failure.log`), dev.log());
    throw error;
  } finally {
    await stop(dev);
  }
}

async function fixture(label, worldPreview) {
  const directory = path.join(scratch, label);
  await mkdir(directory, { recursive: true });
  const origin = `http://127.0.0.1:${await availablePort()}`;
  const env = Object.fromEntries(Object.entries(process.env).filter(([key]) =>
    !/^(SUPABASE_|NEXT_PUBLIC_SUPABASE_|VERCEL(?:_|$)|DATABASE_URL$|POSTGRES_URL$|WEBRTC_|KC_|WORLD_|BETTER_AUTH_|npm_lifecycle_event$)/i.test(key)));
  Object.assign(env, {
    NEXT_TELEMETRY_DISABLED: "1",
    NODE_ENV: "production",
    BETTER_AUTH_URL: origin,
    BETTER_AUTH_SECRET: randomBytes(32).toString("hex"),
    KC_SESSION_EXPIRES_IN: "604800",
    KC_DATABASE_FILE: path.join(directory, "database.tar.gz"),
    KC_TRACK_STORAGE_DIR: path.join(directory, "tracks"),
    KC_MEDIA_STORAGE_DIR: path.join(directory, "artwork"),
    KC_SHOWCASE_TEST_ORIGIN: origin,
    KC_PLAYER_TEST_ORIGIN: origin,
    KC_RELEASE_WORLD_TEST_ORIGIN: origin,
    KC_RELEASE_WORLD_EVIDENCE: reports,
    KC_RESERVATION_REPORT: path.join(directory, "scheduled-playback-proof.json"),
    KC_RESERVATION_FIXTURE: path.join(directory, "accounts.json"),
  });
  if (worldPreview) env.WORLD_LOCAL_PREVIEW = "1";
  await check(`${label} migrations`, ["scripts/migrate-database.mjs"], env);
  return { origin, env, directory };
}

async function regression(label, script) {
  const { origin, env } = await fixture(label, false);
  await server(origin, env, label, () => check(label, [script, origin], env, 240_000));
}

async function coreRegressions() {
  const failures = [];
  for (const [label, script] of [
    ["auth", "tests/auth.browser.mjs"],
    ["venue", "tests/venue.browser.mjs"],
    ["showcase", "tests/showcase.browser.mjs"],
    ["player", "tests/player.browser.mjs"],
  ]) {
    try {
      await regression(label, script);
    } catch (error) {
      failures.push(error);
    }
  }
  assert.equal(failures.length, 0, failures.map((error) => error.message).join(", "));
}

async function reservationRegression(full) {
  const { origin, env } = await fixture("reservations", false);
  const phase = (label, timeoutMs, changes = {}) => check(
    `reservation ${label}`, ["tests/showcase-reservations.browser.mjs", origin, label], { ...env, ...changes }, timeoutMs,
  );
  const stopped = { KC_RESERVATION_OFFLINE: "server-stopped" };
  await server(origin, env, "reservation-setup", () => phase("setup", 120_000));
  await phase("grant", 90_000, stopped);
  await server(origin, env, "reservation-booking", () => phase("book", 150_000));
  await writeFile(path.join(reports, "reservation-booking-proof.json"), await readFile(env.KC_RESERVATION_REPORT));
  if (full) {
    await server(origin, env, "reservation-restart", () => phase("playback", 500_000));
    await phase("audit", 90_000, stopped);
    await writeFile(path.join(reports, "scheduled-playback-proof.json"), await readFile(env.KC_RESERVATION_REPORT));
  }
}

async function easterVerification() {
  const { origin, env, directory } = await fixture("easter", true);
  const accountsPath = path.join(directory, "easter-accounts.json");
  const script = path.join(reportDir, "check-easter.mjs");
  const registrationEnv = { ...env, KC_RELEASE_WORLD_EASTER_FIXTURE: accountsPath };
  await server(origin, registrationEnv, "easter-registration", () => check(
    "easter Better Auth fixtures and disabled gate", [script, origin, "register"], registrationEnv,
  ));
  const { developer, partner } = JSON.parse(await readFile(accountsPath, "utf8"));
  const enabled = {
    ...registrationEnv,
    WORLD_EASTER_ENABLED: "true",
    WORLD_EASTER_ALLOW_LOCAL: "true",
    WORLD_EASTER_DEVELOPER_ID: developer.publicId,
    WORLD_EASTER_PARTNER_ID: partner.publicId,
  };
  await server(origin, enabled, "easter-enabled", async () => {
    await check("easter authenticated HTTP", [script, origin, "http"], enabled);
    await check("easter two authenticated Chrome clients", [script, origin, "browser"], enabled, 180_000);
  });
}

try {
  await mkdir(project);
  for (const file of ["src", "public", "package.json", "tsconfig.json", "next.config.ts", "postcss.config.mjs"]) {
    await cp(path.join(repository, file), path.join(project, file), { recursive: true });
  }
  const studio = "docs/world-02-a/studio";
  await mkdir(path.join(project, studio), { recursive: true });
  for (const name of ["art-light.ts", "assets.ts", "camera.ts", "quality.ts"]) {
    await cp(path.join(repository, studio, name), path.join(project, studio, name));
  }
  const build = await fixture("build", suite === "release" || suite === "easter" || suite === "build");
  await check("isolated Next production build", [next, "build", "--webpack"], {
    ...build.env, npm_lifecycle_event: "build",
  }, 240_000, project);
  if (suite === "release") {
    const { origin, env } = await fixture("release", true);
    await server(origin, env, "release", () => check("release world", [path.join(reportDir, "check-venue.mjs"), origin], env, 240_000));
  } else if (suite === "easter") {
    await easterVerification();
  } else if (suite === "core") {
    await coreRegressions();
  } else if (suite === "regressions") {
    const outcomes = await Promise.allSettled([coreRegressions(), reservationRegression(true)]);
    const failures = outcomes.filter(({ status }) => status === "rejected").map(({ reason }) => reason);
    if (failures.length) throw new AggregateError(failures, failures.map(({ message }) => message).join(", "));
  } else if (suite !== "build") {
    await reservationRegression(suite === "reservations");
  }
} catch (error) {
  results.push({ label: "runner", code: 1, output: redacted(error.stack ?? error.message) });
  console.error(redacted(error.stack ?? error.message));
  process.exitCode = 1;
} finally {
  await writeFile(path.join(reports, `${suite}-results.json`), `${JSON.stringify(results, null, 2)}\n`);
  const target = await realpath(scratch);
  assert.equal(path.dirname(target), parent);
  assert.ok(path.basename(target).startsWith("release-world-01-"));
  await rm(target, { recursive: true, force: true, maxRetries: 4, retryDelay: 200 });
}
