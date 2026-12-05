import assert from "node:assert/strict";
import { execFile, spawn } from "node:child_process";
import { createHash, randomBytes, randomUUID } from "node:crypto";
import { cp, mkdir, mkdtemp, readFile, realpath, rm, symlink, writeFile } from "node:fs/promises";
import { createRequire } from "node:module";
import { createServer } from "node:net";
import { tmpdir } from "node:os";
import { dirname, join, resolve } from "node:path";
import { setTimeout as pause } from "node:timers/promises";
import { fileURLToPath } from "node:url";
import { parseArgs, promisify } from "node:util";


const here = dirname(fileURLToPath(import.meta.url));
const root = resolve(here, "../..");
const { values } = parseArgs({ options: {
  phase: { type: "string", default: "final" },
  dependencies: { type: "string" },
  output: { type: "string" },
  "warmed-small": { type: "boolean" },
  "verify-mobile": { type: "boolean" },
} });
assert.ok(["baseline", "final", "mobile"].includes(values.phase));
assert.ok(values.phase !== "mobile" || !values["warmed-small"]);
assert.ok(!values["verify-mobile"] || (values.phase === "final" && values["warmed-small"]));
const settleMs = values["warmed-small"] ? 7000 : 0;
const output = resolve(values.output ?? join(here, "interaction-" + values.phase + ".json"));
const dependencies = resolve(values.dependencies ?? root);
const require = createRequire(join(dependencies, "package.json"));
const { chromium } = require("playwright");
const next = require.resolve("next/dist/bin/next");
const execute = promisify(execFile);
const tmpParent = await realpath(tmpdir());
const scratch = await mkdtemp(join(tmpParent, "kc-world-interact-"));
const app = join(scratch, "venue");
const sha = (bytes) => createHash("sha256").update(bytes).digest("hex");
const baselineCommit = "06769a2efb9096ca2e5350cc7ef442b765e48e23";
const runtimeInputs = ["src", "public", "scripts", "package.json", "package-lock.json", "tsconfig.json", "next.config.ts", "postcss.config.mjs", "docs/world-02-a/studio"];
const sizes = [
  { viewport: { width: 1127, height: 724 }, buffer: [732, 470] },
  { viewport: { width: 1440, height: 960 }, buffer: [936, 624] },
];
const repeats = 3;
const warmFrames = 45;
const frameIntervals = 90;
const evidence = {
  status: "FAIL", phase: values.phase, baselineCommit, repeats, warmFrames, frameIntervals, settleMs,
  route: "/venue?worldDiagnostics=1", preset: "balanced", real: [],
  scope: "Two real Better Auth accounts, local-only ART-03, isolated production Next and PGlite, Chrome/Edge Iris Xe",
};

async function localPort() {
  const socket = createServer();
  await new Promise((done, fail) => {
    socket.once("error", fail);
    socket.listen(0, "127.0.0.1", done);
  });
  const port = socket.address().port;
  await new Promise((done) => socket.close(done));
  return port;
}

async function archive(commit, paths, destination) {
  const tarPath = join(scratch, commit.slice(0, 8) + ".tar");
  await mkdir(destination);
  await execute("git", ["archive", "--format=tar", "--output=" + tarPath, commit, ...paths], { cwd: root, windowsHide: true });
  await execute("tar", ["-xf", tarPath, "-C", destination], { cwd: scratch, windowsHide: true });
}

function launchNode(cwd, args, env) {
  const child = spawn(process.execPath, args, { cwd, env, windowsHide: true, stdio: ["ignore", "pipe", "pipe"] });
  const completed = new Promise((done, fail) => {
    child.once("error", fail);
    child.once("close", (code) => done(code));
  });
  for (const stream of [child.stdout, child.stderr]) stream.pipe(process.stdout, { end: false });
  return { child, completed };
}

async function stop(server) {
  if (server.child.exitCode === null) {
    if (process.platform === "win32") {
      await execute("taskkill.exe", ["/PID", String(server.child.pid), "/T", "/F"], { windowsHide: true });
    } else {
      server.child.kill("SIGTERM");
    }
  }
  await server.completed;
}

async function prepare() {
  if (values.phase === "baseline") await archive(baselineCommit, runtimeInputs, app);
  else {
    await mkdir(app);
    for (const item of runtimeInputs) await cp(join(root, item), join(app, item), { recursive: true });
  }
  await symlink(join(dependencies, "node_modules"), join(app, "node_modules"), "junction");
  const origin = "http://127.0.0.1:" + await localPort();
  const env = Object.fromEntries(Object.entries(process.env).filter(([key]) =>
    !/^(SUPABASE_|NEXT_PUBLIC_SUPABASE_|VERCEL(?:_|$)|DATABASE_URL$|POSTGRES_URL$|WEBRTC_|KC_|WORLD_|BETTER_AUTH_|npm_|NODE_ENV$)/i.test(key)));
  Object.assign(env, {
    NEXT_TELEMETRY_DISABLED: "1", NODE_ENV: "production", WORLD_LOCAL_PREVIEW: "1",
    BETTER_AUTH_URL: origin, BETTER_AUTH_SECRET: randomBytes(32).toString("hex"),
    KC_DATABASE_FILE: join(scratch, "database.tar.gz"),
    KC_TRACK_STORAGE_DIR: join(scratch, "tracks"),
    KC_MEDIA_STORAGE_DIR: join(scratch, "artwork"),
  });
  assert.equal(await launchNode(app, ["scripts/migrate-database.mjs"], env).completed, 0);
  assert.equal(await launchNode(app, [next, "build", "--webpack"], { ...env, npm_lifecycle_event: "build" }).completed, 0);
  return { origin, env };
}

async function validateAssets(origin, manifest) {
  const references = Object.values(manifest.venue).filter((item) => item?.url);
  references.push(manifest.avatar.model);
  return Promise.all(references.map(async ({ url, bytes: expectedBytes, sha256 }) => {
    assert.match(url, /^\/world\/(?:[A-Za-z0-9_-]+\/)*[A-Za-z0-9_-]+\.(glb|png|json)$/);
    const response = await fetch(origin + url);
    assert.equal(response.status, 200, "Venue asset did not resolve: " + url);
    const bytes = Buffer.from(await response.arrayBuffer());
    assert.equal(bytes.length, expectedBytes);
    assert.equal(sha(bytes), sha256);
    return { url, bytes: bytes.length, sha256 };
  }));
}

function nearestRank(series, percentile) {
  const sorted = [...series].sort((a, b) => a - b);
  return Number(sorted[Math.ceil(sorted.length * percentile) - 1].toFixed(3));
}

const canvas = (page) => page.getByTestId("world-play-canvas");
const snapshot = (page) => page.evaluate(() => window.venueRenderSnapshot());
const poseOf = (state) => state.camera;

async function waitReady(page, count, extraFrames = warmFrames) {
  await page.waitForFunction((count) => {
    const state = window.venueRenderSnapshot?.();
    return state?.ready && state.actors.length === count
      && document.querySelector('[data-world-connection="connected"]');
  }, count, { timeout: 45_000 });
  const start = (await snapshot(page)).frames;
  await page.waitForFunction((frame) => window.venueRenderSnapshot().frames >= frame, start + extraFrames, { timeout: 45_000 });
}

async function selectBalanced(page, expected) {
  await page.getByTestId("world-panel-settings").click();
  await page.getByTestId("world-quality").selectOption("balanced");
  await page.getByTestId("world-dock-close").click();
  await page.waitForFunction(() => window.venueRenderSnapshot?.().quality === "balanced");
  assert.deepEqual((await snapshot(page)).drawingBuffer, expected);
}

async function measure(page, count, buffer) {
  const current = await snapshot(page);
  assert.equal(current.quality, "balanced");
  assert.deepEqual(current.drawingBuffer, buffer);
  const points = await page.evaluate(({ count, intervals }) => new Promise((done, fail) => {
    const samples = [];
    let frame;
    const sample = (stamp) => {
      const state = window.venueRenderSnapshot();
      if (!state.ready || state.actors.length !== count) {
        fail(new Error("Venue actor count changed during a frame sample."));
        return;
      }
      if (state.frames !== frame) {
        frame = state.frames;
        samples.push([stamp, state.drawCalls, state.triangles]);
      }
      if (samples.length > intervals) done(samples);
      else requestAnimationFrame(sample);
    };
    requestAnimationFrame(sample);
  }), { count, intervals: frameIntervals });
  const readout = await snapshot(page);
  const frameMs = points.slice(1).map(([time], index) => time - points[index][0]);
  const fps = Number((1000 * frameMs.length / (points.at(-1)[0] - points[0][0])).toFixed(3));
  const gpu = await canvas(page).evaluate((element) => {
    const gl = element.getContext("webgl2");
    const extension = gl.getExtension("WEBGL_debug_renderer_info");
    return gl.getParameter(extension?.UNMASKED_RENDERER_WEBGL ?? gl.RENDERER);
  });
  return {
    fps, frameP95Ms: nearestRank(frameMs, 0.95),
    drawCalls: nearestRank(points.map(([, calls]) => calls), 0.5),
    triangles: nearestRank(points.map(([, , triangles]) => triangles), 0.5),
    camera: poseOf(current), drawingBuffer: buffer, gpu,
    interior: readout.interior ?? null,
    building: readout.building ?? null,
    actorTiers: readout.actors.reduce((counts, actor) => {
      const tier = actor.tier ?? "unreported";
      counts[tier] = (counts[tier] ?? 0) + 1;
      return counts;
    }, {}),
    frames: frameMs.map((value) => Number(value.toFixed(3))),
  };
}

async function browserContext(browser, origin, viewport, { errors, external, mobile, storageState }) {
  const context = await browser.newContext({ viewport, deviceScaleFactor: 1, serviceWorkers: "block", storageState, ...(mobile ? { isMobile: true, hasTouch: true } : {}) });
  await context.route("**/*", (route) => {
    const target = new URL(route.request().url());
    if (target.origin !== origin && !["blob:", "data:"].includes(target.protocol)) {
      external.add(target.origin);
      return route.abort();
    }
    return route.continue();
  });
  await context.routeWebSocket(/.*/, (socket) => {
    const target = new URL(socket.url());
    if (target.host === new URL(origin).host) return socket.connectToServer();
    external.add(target.origin);
    socket.close();
  });
  context.on("page", (page) => page.on("pageerror", (error) => errors.push(error.message)));
  return context;
}

async function signup(context, origin, name) {
  const response = await context.request.post(origin + "/api/auth/sign-up/email", {
    headers: { Origin: origin },
    data: { name, email: "venue-ab-" + randomUUID() + "@example.test", password: "LocalVenue!" + randomUUID() },
  });
  assert.equal(response.status(), 200);
  const identityResponse = await context.request.get(origin + "/api/venue/identity");
  assert.equal(identityResponse.status(), 200);
  const identity = await identityResponse.json();
  assert.equal(identity.mode, "local");
  assert.deepEqual(identity.iceServers, []);
  assert.equal(identity.identity.displayName, name);
  return identity.identity.publicId;
}

async function visit(page, origin, manifest) {
  const manifestPath = "/world/art-03/manifest.json";
  const manifestRequest = page.waitForResponse((response) =>
    new URL(response.url()).pathname === manifestPath && response.ok());
  const model = page.waitForResponse((response) =>
    new URL(response.url()).pathname === manifest.venue.model.url && response.ok());
  const pageResponse = await page.goto(origin + evidence.route);
  assert.equal(pageResponse?.status(), 200);
  assert.equal(new URL(page.url()).pathname, "/venue");
  await model;
  assert.deepEqual(await (await manifestRequest).json(), manifest);
}


async function joinClient(browser, origin, viewport, manifest, options, index) {
  const context = await browserContext(browser, origin, viewport, options);
  try {
    const id = await signup(context, origin, "Local Audience " + (index + 1));
    const page = await context.newPage();
    const client = { context, page, id, channel: index === 0 ? "Chrome" : "Edge", browser: browser.version(), connectionId: null };
    const room = { get: 0, post: 0 };
    page.on("request", (request) => {
      if (new URL(request.url()).pathname !== "/api/venue/world" || request.method() !== "POST") return;
      const body = request.postDataJSON();
      if (body?.type === "join") client.connectionId = body.connectionId;
    });
    page.on("response", (response) => {
      if (new URL(response.url()).pathname !== "/api/venue/world" || !response.ok()) return;
      const method = response.request().method().toLowerCase();
      if (method in room) room[method] += 1;
    });
    client.room = room;
    await visit(page, origin, manifest);
    await page.waitForFunction((id) => {
      const state = window.venueRenderSnapshot?.();
      return state?.ready && state.player?.id === id && document.querySelector('[data-world-connection="connected"]');
    }, id, { timeout: 45_000 });
    assert.match(client.connectionId, /^[0-9a-f-]{36}$/i);
    return client;
  } catch (error) {
    await context.close();
    throw error;
  }
}

async function realTrial(browsers, origin, manifest, { viewport, buffer }, options, interact) {
  const clients = [];
  try {
    for (const [index, browser] of browsers.entries()) clients.push(await joinClient(browser, origin, viewport, manifest, options, index));
    for (const { page } of clients) await selectBalanced(page, buffer);
    await Promise.all(clients.map(({ page }) => waitReady(page, 2)));
    if (values.phase === "mobile") {
      const { verifyMobileSeat } = await import("./verify-seat-scenarios.mjs");
      await verifyMobileSeat({ browsers, clients, origin, manifest, options, browserContext, here, evidence, visit });
      return null;
    }
    if (settleMs) await pause(settleMs);
    const timings = [];
    for (let repeat = 0; repeat < repeats; repeat += 1) {
      timings.push(await Promise.all(clients.map(({ page }) => measure(page, 2, buffer))));
    }
    const result = {
      viewport, buffer, timings,
      clients: clients.map(({ channel, browser, room }) => ({ channel, browser, room })),
    };
    const name = ["interaction", values.phase, buffer.join("x"), "standing.png"].join("-");
    if (!settleMs) result.capture = { name, sha256: sha(await clients[0].page.screenshot({ path: join(here, name) })) };
    if (interact) {
      const { verifySeatScenarios } = await import("./verify-seat-scenarios.mjs");
      try {
        await verifySeatScenarios({
          browsers, clients, origin, manifest, options, buffer, measure, browserContext, here, evidence, visit,
        });
      } catch (error) {
        evidence.interactionFailure = error.message;
        evidence.interactionFailureAt = error.stack?.split("\n").slice(1, 5).map((line) => line.trim());
      }
    }
    if (values["verify-mobile"]) {
      console.log("Additional warmed desktop timings complete. Starting final mobile verification.");
      const { verifyMobileSeat } = await import("./verify-seat-scenarios.mjs");
      try {
        await verifyMobileSeat({ browsers, clients, origin, manifest, options, browserContext, here, evidence, visit });
      } catch (error) {
        evidence.interactionFailure = error.message;
        evidence.interactionFailureAt = error.stack?.split("\n").slice(1, 5).map((line) => line.trim());
      }
    }
    for (const { room } of clients) assert.ok(room.get > 0 && room.post > 0);
    return result;
  } finally {
    await Promise.all(clients.map(({ context }) => context.close()));
    await pause(5250);
  }
}

let failure;
let server;
const browsers = [];
try {
  const { origin, env } = await prepare();
  server = launchNode(app, [next, "start", "--hostname", "127.0.0.1", "--port", new URL(origin).port], env);
  const deadline = Date.now() + 30_000;
  let online = false;
  while (!online && server.child.exitCode === null && Date.now() < deadline) {
    online = await fetch(origin + "/api/venue/identity", { signal: AbortSignal.timeout(2000) })
      .then((response) => response.ok, () => false);
    if (!online) await pause(200);
  }
  assert.ok(online, "The isolated world did not start.");
  assert.equal((await fetch(origin + "/api/venue/world")).status, 401);
  const manifest = await (await fetch(origin + "/world/art-03/manifest.json")).json();
  evidence.assets = await validateAssets(origin, manifest);
  evidence.sceneSourceSha256 = sha(await readFile(join(app, "src/venue/preview-scene.ts")));
  evidence.shellStylesSha256 = sha(await readFile(join(app, "src/app/venue/world-venue.module.css")));
  for (const channel of ["chrome", "msedge"]) {
    browsers.push(await chromium.launch({
      channel, headless: true, args: ["--enable-unsafe-swiftshader", "--disable-background-networking"],
    }));
  }
  const options = { errors: [], external: new Set() };
  const cases = values.phase === "mobile" ? [sizes.at(-1)] : values["warmed-small"] ? [sizes[0]] : sizes;
  for (const config of cases) {
    const interact = values.phase === "final" && config.buffer[0] === 936;
    const result = await realTrial(browsers, origin, manifest, config, options, interact);
    if (!result) continue;
    evidence.real.push(result);
    console.log(values.phase, "authenticated", config.buffer.join("x"), result.timings.map((pair) => pair.map(({ fps }) => fps)));
    await writeFile(output, JSON.stringify(evidence, null, 2) + "\n");
  }
  assert.deepEqual(options.errors, []);
  assert.deepEqual([...options.external], []);
  assert.equal(evidence.interactionFailure, undefined, evidence.interactionFailure);
  evidence.status = "PASS";
} catch (error) {
  failure = error;
  evidence.failure = error.message;
} finally {
  for (const browser of browsers) await browser.close();
  if (server) await stop(server);
  await writeFile(output, JSON.stringify(evidence, null, 2) + "\n");
  assert.ok((await realpath(scratch)).startsWith(join(tmpParent, "kc-world-interact-")));
  await rm(scratch, { recursive: true, force: true });
}
if (failure) throw failure;
