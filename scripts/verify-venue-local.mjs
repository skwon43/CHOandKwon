import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { randomBytes } from "node:crypto";
import { once } from "node:events";
import { access, mkdir, mkdtemp, readFile, realpath } from "node:fs/promises";
import { createRequire } from "node:module";
import { createServer } from "node:net";
import path from "node:path";
import { setTimeout as sleep } from "node:timers/promises";

const scenarios = {
  booking: "showcase-reservations",
  schedule: "showcase-public-schedule",
  journey: "world-journey",
  launch: "launch",
  first: "first-performance",
  stability: "venue-stability",
  chat: "world-chat",
  mobile: "world-extras",
  audio: "audio-poc",
  load: "world-load",
  voice: "world-voice-recovery",
  soak: "world-soak",
  lights: "world-stage-live",
  rehearsal: "world-rehearsal",
  dance: "venue-dance",
  auth: "auth",
  expiry: "auth-expiry",
  account: "account-safety",
};
const [scenario, ...args] = process.argv.slice(2);
assert.ok(
  Object.hasOwn(scenarios, scenario),
  `Choose one of: ${Object.keys(scenarios).join(", ")}`,
);
assert.ok(!process.env.VERCEL && !process.env.VERCEL_ENV, "Local only");
await access(".next/BUILD_ID");
const parent = path.resolve(
  ".data",
  scenario === "schedule" ? "service-03-e" : "service-03-c",
);
await mkdir(parent, { recursive: true });
assert.equal(await realpath(parent), parent);
const root = await mkdtemp(path.join(parent, `${scenario}-`));
const host = "127.0.0.1";
const probe = createServer();
probe.listen(0, host);
await once(probe, "listening");
const port = String(probe.address().port);
probe.close();
await once(probe, "close");
const origin = `http://${host}:${port}`;
const file = (name) => path.join(root, name);
const env = {
  ...process.env,
  NODE_ENV: "production",
  NEXT_TELEMETRY_DISABLED: "1",
  // Phase 03 covers anonymous legacy venue transitions. The 3D room
  // requires a signed-in account and is exercised by the dance/voice scenarios.
  WORLD_LOCAL_PREVIEW: ["account", "auth"].includes(scenario) ? "" : "1",
  VERCEL: "",
  VERCEL_ENV: "",
  DATABASE_URL: "",
  POSTGRES_URL: "",
  SUPABASE_DATABASE_URL: "",
  SUPABASE_URL: "",
  SUPABASE_DB_CA_CERT_BASE64: "",
  SUPABASE_SECRET_KEY: "",
  SUPABASE_SERVICE_ROLE_KEY: "",
  SUPABASE_PUBLISHABLE_KEY: "",
  SUPABASE_ANON_KEY: "",
  ...(scenario === "auth" ? { KC_SUPPORT_EMAIL: "" } : {}),
  RESEND_API_KEY: scenario === "account" ? "fixture-only" : "",
  KC_VERIFY_EMAIL: scenario === "account" ? "1" : "0",
  KC_RESET_EMAIL_FROM: scenario === "account" ? "test@example.test" : "",
  KC_FIXTURE_MAIL: scenario === "account" ? file("local-reset-link") : "",
  TURNIX_API_TOKEN: "",
  KC_LOOPBACK_SECRET: "",
  WEBRTC_STUN_URLS: "",
  WEBRTC_TURN_URLS: "",
  WEBRTC_TURN_SECRET: "",
  // Explicit control run to isolate the cost of local aggregate snapshots.
  KC_SHOW_METRICS:
    scenario === "voice" && args.includes("--no-local-metrics") ? "0" : "1",
  KC_REACTION_TIMELINE: "1",
  KC_SESSION_EXPIRES_IN: scenario === "expiry" ? "5" : "604800",
  KC_DATABASE_FILE: file("local.tar.gz"),
  KC_TRACK_STORAGE_DIR: file("tracks"),
  KC_MEDIA_STORAGE_DIR: file("media"),
  BETTER_AUTH_URL: origin,
  BETTER_AUTH_SECRET: randomBytes(32).toString("hex"),
  KC_SHOWCASE_TEST_ORIGIN: origin,
  KC_RESERVATION_REPORT: file("proof.json"),
  KC_RESERVATION_FIXTURE: file("fixture.json"),
  KC_WORLD_LOAD_REPORT: file("load.json"),
  KC_SCHEDULE_REPORT: file("proof.json"),
  KC_SCHEDULE_FIXTURE: file("fixture.json"),
  KC_WORLD_CHAT_EVIDENCE: root,
};
if (scenario === "voice") {
  if (args.includes("--turnix")) {
    assert.ok(!args.includes("--relay-only") && !args.includes("--bad-relay"));
    assert.ok(process.env.TURNIX_API_TOKEN?.trim(), "Missing TURNIX_API_TOKEN");
  }
  if (args.includes("--stun")) env.WEBRTC_STUN_URLS = "stun:stun.cloudflare.com:3478";
  if (args.includes("--blocked-stun")) env.WEBRTC_STUN_URLS = "stun:127.0.0.1:43478";
  if (args.includes("--relay-only") || args.includes("--bad-relay")) {
    const address = process.env.KC_LOOPBACK_RELAY ?? "";
    assert.match(address, /^turn:127\.0\.0\.1:[0-9]{1,5}\?transport=(udp|tcp)$/);
    const secret = process.env.KC_LOOPBACK_SECRET ?? "";
    assert.match(secret, /^[0-9a-f]{64}$/);
    env.WEBRTC_TURN_URLS = address;
  }
}
const entry = `tests/${scenarios[scenario]}.browser.mjs`;
const next = createRequire(import.meta.url).resolve("next/dist/bin/next");
// Only the local Next.js server contacts the provider or signs TURN credentials.
const serverEnv = { ...env };
if (scenario === "voice" && args.includes("--turnix"))
  serverEnv.TURNIX_API_TOKEN = process.env.TURNIX_API_TOKEN.trim();
if (env.WEBRTC_TURN_URLS)
  serverEnv.WEBRTC_TURN_SECRET = args.includes("--bad-relay")
    ? randomBytes(32).toString("hex")
    : process.env.KC_LOOPBACK_SECRET;
const options = { env, windowsHide: true, stdio: "inherit" };
async function run(command, extra = {}) {
  const child = spawn(process.execPath, command, {
    ...options,
    env: { ...env, ...extra },
  });
  const [status] = await once(child, "exit");
  assert.equal(status, 0, command.join(" "));
}
async function online(...params) {
  const server = spawn(
    process.execPath,
    [
      ...(scenario === "account" ? ["--require", "./tests/local-reset-mail.cjs"] : []),
      ...(scenario === "voice" && args.includes("--timing")
        ? ["--require", "./tests/local-voice-timing.cjs"]
        : []),
      next,
      "start",
      "--hostname",
      host,
      "--port",
      port,
    ],
    { ...options, env: serverEnv, stdio: ["ignore", "pipe", "pipe"] },
  );
  const exited = once(server, "close");
  let serverError = false;
  for (const stream of [server.stdout, server.stderr]) {
    let tail = "";
    stream.on("data", (chunk) => {
      process.stdout.write(chunk);
      const text = tail + chunk.toString();
      if (/uncaughtException|unhandledRejection|ERR_INVALID_STATE/.test(text))
        serverError = true;
      tail = text.slice(-80);
    });
  }
  try {
    for (let i = 0; i < 80; i++) {
      assert.equal(server.exitCode, null, "Local Next server exited");
      const response = await fetch(`${origin}/api/venue/identity`, {
        redirect: "error",
        signal: AbortSignal.timeout(12000),
      }).catch(() => null);
      if (response?.ok) {
        assert.equal((await response.json()).mode, "local");
        assert.equal(server.exitCode, null);
        await run([entry, origin, ...params]);
        return;
      }
      await sleep(250);
    }
    throw new Error("Test server failed to become ready");
  } finally {
    server.kill();
    await exited;
    assert.ok(!serverError, "Unhandled server exception during local verification");
  }
}
console.log(scenario, root);
await run(["scripts/migrate-database.mjs"]);
if (scenario === "booking" || scenario === "schedule") {
  const booking = scenario === "booking";
  await online("setup");
  await run([entry, origin, booking ? "grant" : "seed"], {
    [booking ? "KC_RESERVATION_OFFLINE" : "KC_SCHEDULE_OFFLINE"]: "server-stopped",
  });
  await online(booking ? "returnBooking" : "exercise");
  if (!booking) await online("restart");
} else {
  await online(...args);
  if (scenario === "chat" && args.includes("--delivery-only")) {
    const evidence = JSON.parse(
      await readFile(file("world-chat-ui-timing.json"), "utf8"),
    );
    console.log(evidence.status, evidence.latencyMs);
  }
}
console.log("PASS", scenario);
