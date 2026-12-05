import assert from "node:assert/strict";
import { execFile, spawn } from "node:child_process";
import { createHash, randomBytes, randomUUID } from "node:crypto";
import { mkdir, mkdtemp, readFile, readdir, realpath, rm, symlink, writeFile } from "node:fs/promises";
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
  phase: { type: "string" }, prebuilt: { type: "boolean" }, "idle-only": { type: "boolean" },
  dependencies: { type: "string" }, port: { type: "string" },
  "retain-baseline": { type: "boolean" }, "baseline-app": { type: "string" },
} });
assert.ok(["baseline", "candidate"].includes(values.phase));
assert.ok(!values.prebuilt || values.phase === "candidate");
assert.ok(values.phase !== "candidate" || values.prebuilt, "Use a confirmed production candidate build.");
assert.ok(values.phase === "baseline" || (!values["retain-baseline"] && !values["baseline-app"]));
const dependencies = resolve(values.dependencies ?? root);
const require = createRequire(join(dependencies, "package.json"));
const { chromium, request: apiRequest } = require("playwright");
const next = require.resolve("next/dist/bin/next");
const execute = promisify(execFile);
const temp = await realpath(tmpdir());
const scratch = await mkdtemp(join(temp, "kc-world-social-ab-"));
const reusedBaseline = values["baseline-app"] ? await realpath(values["baseline-app"]) : null;
if (reusedBaseline) assert.ok(reusedBaseline.startsWith(join(temp, "kc-world-social-ab-")) && reusedBaseline.endsWith("app"));
const app = values.prebuilt ? root : reusedBaseline ?? join(scratch, "app");
const baseline = "1678c1f7ebb398d90cfe728eea3b09a07907c8e5";
const runtimeInputs = ["src", "public", "scripts", "package.json", "package-lock.json", "tsconfig.json", "next.config.ts", "postcss.config.mjs", "docs/world-02-a/studio"];
const viewport = { width: 1440, height: 960 };
const drawingBuffer = [936, 624];
const sampleMs = 22_000;
const cadenceMs = [2_000, 6_500, 11_000, 15_500];
const warmMs = 8_000;
const sha256 = (bytes) => createHash("sha256").update(bytes).digest("hex");
const evidence = {
  status: "FAIL", phase: values.phase, baseline,
  viewport, drawingBuffer, sampleMs, cadenceMs, warmMs, route: "/venue?worldDiagnostics=1",
  scope: "Three actual Better Auth accounts; one Chrome 3D BALANCED renderer and two authenticated API presence peers; one isolated production Next/PGlite server",
  peerSyncMs: 1000,
  activities: {
    idle: "No movement, open public chat panel, no sends, no active showcase.",
    active: "Four real authenticated public chat API sends by one peer and rendered delivery in measured Chrome.",
    counting: "Measured Chrome page request starts by path, method and status. Test peers’ API transport is counted separately, and authentication, warmup and asset requests are excluded from timing windows.",
  },
  windows: {},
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

function launchNode(args, env) {
  const child = spawn(process.execPath, args, { cwd: app, env, windowsHide: true, stdio: ["ignore", "pipe", "pipe"] });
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
  if (values.prebuilt || reusedBaseline) {
    const files = await readdir(app);
    assert.ok(files.every((file) => !file.startsWith(".env") || file === ".env.example"),
      "A prebuilt benchmark checkout must contain no runtime dotenv files.");
    evidence.buildId = (await readFile(join(app, ".next", "BUILD_ID"), "utf8")).trim();
  } else {
    const archive = join(scratch, "baseline.tar");
    await mkdir(app);
    await execute("git", ["archive", "--format=tar", "--output=" + archive, baseline, ...runtimeInputs], {
      cwd: root, windowsHide: true,
    });
    await execute("tar", ["-xf", archive, "-C", app], { cwd: scratch, windowsHide: true });
    await symlink(join(dependencies, "node_modules"), join(app, "node_modules"), "junction");
  }
  const port = values.port === undefined ? await localPort() : Number(values.port);
  assert.ok(Number.isInteger(port) && port > 0 && port < 65536);
  const origin = "http://127.0.0.1:" + port;
  const env = Object.fromEntries(Object.entries(process.env).filter(([key]) =>
    !/^(SUPABASE_|NEXT_PUBLIC_SUPABASE_|VERCEL(?:_|$)|DATABASE_URL$|POSTGRES_URL$|WEBRTC_|KC_|WORLD_|BETTER_AUTH_|npm_|NODE_ENV$)/i.test(key)));
  Object.assign(env, {
    NEXT_TELEMETRY_DISABLED: "1", NODE_ENV: "production", WORLD_LOCAL_PREVIEW: "1",
    BETTER_AUTH_URL: origin, BETTER_AUTH_SECRET: randomBytes(32).toString("hex"),
    KC_DATABASE_FILE: join(scratch, "database.tar.gz"),
    KC_TRACK_STORAGE_DIR: join(scratch, "tracks"),
    KC_MEDIA_STORAGE_DIR: join(scratch, "artwork"),
  });
  assert.equal(await launchNode(["scripts/migrate-database.mjs"], env).completed, 0);
  if (!values.prebuilt && !reusedBaseline) {
    assert.equal(await launchNode([next, "build", "--webpack"], { ...env, npm_lifecycle_event: "build" }).completed, 0);
    evidence.buildId = (await readFile(join(app, ".next", "BUILD_ID"), "utf8")).trim();
  }
  for (const path of ["src/venue/preview-scene.ts", "src/app/venue/world-venue-experience.tsx"]) {
    const content = await readFile(join(app, path));
    if (reusedBaseline) {
      const git = await execute("git", ["show", baseline + ":" + path], { cwd: root, encoding: "buffer" });
      assert.equal(sha256(content), sha256(git.stdout), "Reused baseline source hash differs.");
    }
    (evidence.sources ??= {})[path] = sha256(content);
  }
  return { origin, env };
}

function apiRoute(path) {
  if (path === "/api/venue/world" || path === "/api/venue/presence" || path === "/api/venue/identity") return "presence";
  if (path === "/api/venue/world/chat") return "chat";
  if (path.startsWith("/api/venue/world/social")) return "social";
  return path.startsWith("/api/") ? "other" : null;
}

async function connect(browser, origin, label, errors, external, requests, observing) {
  const context = await browser.newContext({
    viewport, deviceScaleFactor: 1, serviceWorkers: "block",
    reducedMotion: label === "3D" ? "no-preference" : "reduce",
  });
  await context.route("**/*", (route) => {
    const target = new URL(route.request().url());
    if (target.origin === origin || ["data:", "blob:"].includes(target.protocol)) return route.continue();
    external.add(target.origin);
    return route.abort();
  });
  await context.routeWebSocket(/.*/, (socket) => {
    const target = new URL(socket.url());
    if (target.host === new URL(origin).host) return socket.connectToServer();
    external.add(target.origin);
    socket.close();
  });

  const name = "Local Social " + label;
  const signup = await context.request.post(origin + "/api/auth/sign-up/email", {
    headers: { Origin: origin },
    timeout: 90_000,
    data: { name, email: "social-ab-" + randomUUID() + "@example.test", password: "LocalSocial!" + randomUUID() },
  });
  assert.equal(signup.status(), 200);
  const identityResponse = await context.request.get(origin + "/api/venue/identity", { timeout: 60_000 });
  assert.equal(identityResponse.status(), 200);
  const identity = await identityResponse.json();
  assert.equal(identity.mode, "local");
  assert.deepEqual(identity.iceServers, []);
  assert.equal(identity.identity.displayName, name);

  const page = await context.newPage();
  page.setDefaultTimeout(45_000);
  page.setDefaultNavigationTimeout(60_000);
  const byRequest = new Map();
  page.on("pageerror", (error) => errors.push(error.message));
  page.on("request", (request) => {
    const active = observing();
    const url = new URL(request.url());
    const family = apiRoute(url.pathname);
    if (!active || url.origin !== origin || !family) return;
    const record = {
      client: label, family, path: url.pathname, method: request.method(),
      kind: url.pathname === "/api/venue/world/social" && url.searchParams.has("summary") ? "summary" : undefined,
      atMs: Math.round(performance.now() - active.started), status: null,
    };
    byRequest.set(request, record);
    requests[active.name].push(record);
  });
  page.on("response", (response) => {
    const record = byRequest.get(response.request());
    if (record) record.status = response.status();
  });
  page.on("requestfailed", (request) => {
    const record = byRequest.get(request);
    if (record) record.status = "failed";
  });

  const response = await page.goto(origin + evidence.route);
  assert.equal(response?.status(), 200);
  assert.equal(new URL(page.url()).pathname, "/venue");
  await page.locator('[data-world-connection="connected"]').waitFor({ timeout: 35_000 });
  await page.locator('[data-venue-mode="' + (label === "3D" ? "3d" : "lite") + '"]').waitFor();
  if (label !== "3D") assert.equal(await page.locator("canvas").count(), 0);
  if (!(await page.getByTestId("world-chat").isVisible())) await page.getByTestId("world-panel-chat").click();
  await page.getByTestId("world-chat-input").waitFor();
  return { label, page, id: identity.identity.publicId };
}

async function openPeer(origin, label, observing, peerTraffic, errors) {
  const client = await apiRequest.newContext({ baseURL: origin, timeout: 90_000, extraHTTPHeaders: { Origin: origin } });
  const name = "Local Social " + label;
  const signup = await client.post("/api/auth/sign-up/email", {
    data: { name, email: "social-api-" + randomUUID() + "@example.test", password: "LocalSocial!" + randomUUID() },
  });
  assert.equal(signup.status(), 200);
  const identityResponse = await client.get("/api/venue/identity");
  assert.equal(identityResponse.status(), 200);
  const identity = await identityResponse.json();
  assert.equal(identity.mode, "local");
  assert.equal(identity.identity.displayName, name);
  const connectionId = randomUUID();
  async function post(path, data, headers) {
    const active = observing();
    const point = active ? {
      client: label, path, method: "POST", type: data.type ?? "chat-message",
      atMs: Math.round(performance.now() - active.started), status: null,
    } : null;
    if (point) peerTraffic[active.name].push(point);
    const response = await client.post(path, { data, headers });
    if (point) point.status = response.status();
    assert.equal(response.status(), 200);
    return response.json();
  }
  let pending = Promise.resolve();
  let busy = false;
  let timer;
  return {
    id: identity.identity.publicId, label,
    async enter() {
      const joined = await post("/api/venue/world", { type: "join", connectionId });
      assert.equal(joined.selfId, identity.identity.publicId);
      assert.equal(joined.active, true);
      timer = setInterval(() => {
        if (busy) return;
        busy = true;
        pending = post("/api/venue/world", { type: "sync", connectionId })
          .then((world) => { assert.equal(world.active, true); })
          .catch((error) => errors.push(label + ": " + error.message))
          .finally(() => { busy = false; });
      }, evidence.peerSyncMs);
    },
    async send(text) {
      return post("/api/venue/world/chat", { clientId: randomUUID(), text }, { "x-world-connection-id": connectionId });
    },
    async close() {
      clearInterval(timer);
      await pending;
      await client.dispose();
    },
  };
}

async function rendering(page) {
  return page.evaluate(({ duration, buffer }) => new Promise((done, fail) => {
    const start = performance.now();
    const samples = [];
    let previousFrame;
    function step(stamp) {
      const state = window.venueRenderSnapshot?.();
      const actors = state?.actors.map(({ x, y, floor }) => [x, y, floor].map((value) => Number(value.toFixed(3))))
        .sort((a, b) => a[0] - b[0]);
      const atSpawns = JSON.stringify(actors) === "[[-0.72,-14.75,0],[0,-14.75,0],[0.72,-14.75,0]]";
      if (!state?.ready || !atSpawns || state?.player?.x !== 0 || state.camera?.position?.[0] !== 0
        || state.quality !== "balanced" || state.drawingBuffer.some((value, index) => value !== buffer[index])) {
        fail(new Error("Renderer conditions changed: " + JSON.stringify({
          ready: state?.ready, quality: state?.quality, actors, playerX: state?.player?.x, cameraX: state?.camera?.position?.[0],
          drawingBuffer: state?.drawingBuffer, visibility: document.visibilityState,
        })));
        return;
      }
      if (state.frames !== previousFrame) {
        previousFrame = state.frames;
        samples.push([stamp, state.drawCalls, state.triangles]);
      }
      if (performance.now() - start >= duration) {
        done({ samples, camera: state.camera, drawingBuffer: state.drawingBuffer, actors: state.actors.length, actorPositions: actors });
      } else requestAnimationFrame(step);
    }
    requestAnimationFrame(step);
  }), { duration: sampleMs, buffer: drawingBuffer });
}

async function sendPublic(sender, receiver, text) {
  const ack = await sender.send(text);
  assert.equal(ack.message?.senderId, sender.id);
  const row = receiver.page.locator("[data-world-chat-message]").filter({ hasText: text });
  await row.waitFor();
  assert.equal(await row.getAttribute("data-sender-id"), sender.id);
}

function percentile(values, ratio) {
  const sorted = [...values].sort((a, b) => a - b);
  return Number(sorted[Math.ceil(sorted.length * ratio) - 1].toFixed(3));
}

function describeRender({ samples, ...state }) {
  assert.ok(samples.length > 20);
  const frames = samples.slice(1).map(([stamp], index) => stamp - samples[index][0]);
  return {
    ...state, fps: Number((1000 * frames.length / (samples.at(-1)[0] - samples[0][0])).toFixed(3)),
    frameP95Ms: percentile(frames, 0.95),
    drawCalls: percentile(samples.map(([, count]) => count), 0.5),
    triangles: percentile(samples.map(([, , count]) => count), 0.5),
    frameIntervalsMs: frames.map((value) => Number(value.toFixed(3))),
  };
}

let failure;
let server;
let browser;
const peers = [];
try {
  const { origin, env } = await prepare();
  server = launchNode([next, "start", "--hostname", "127.0.0.1", "--port", new URL(origin).port], env);
  const deadline = Date.now() + 30_000;
  let online = false;
  while (!online && server.child.exitCode === null && Date.now() < deadline) {
    online = await fetch(origin + "/api/venue/identity", { signal: AbortSignal.timeout(2000) })
      .then((response) => response.ok, () => false);
    if (!online) await pause(200);
  }
  assert.ok(online);
  assert.equal((await fetch(origin + "/api/venue/world")).status, 401);
  const manifest = await (await fetch(origin + "/world/manifest.json")).json();
  evidence.venueModel = manifest.venue.model;
  const errors = [];
  const external = new Set();
  const requests = { idle: [], active: [] };
  let activeWindow;
  const peerTraffic = { idle: [], active: [] };
  browser = await chromium.launch({
    channel: "chrome", headless: true, args: [
      "--enable-unsafe-swiftshader", "--disable-background-networking", "--disable-renderer-backgrounding",
      "--disable-background-timer-throttling", "--disable-backgrounding-occluded-windows",
    ],
  });
  evidence.browser = browser.version();
  for (const label of ["API A", "API B"]) {
    peers.push(await openPeer(origin, label, () => activeWindow, peerTraffic, errors));
  }
  // Cold account creation happens before anyone starts a finite room lease.
  const primary = await connect(browser, origin, "3D", errors, external, requests, () => activeWindow);
  for (const peer of peers) await peer.enter();
  assert.equal(new Set([primary.id, ...peers.map(({ id }) => id)]).size, 3);
  const [peer] = peers;
  await primary.page.bringToFront();
  await primary.page.getByTestId("world-panel-settings").click();
  await primary.page.getByTestId("world-quality").selectOption("balanced");
  await primary.page.getByTestId("world-dock-close").click();
  await primary.page.waitForFunction(() => {
    const state = window.venueRenderSnapshot?.();
    return state?.ready && state.quality === "balanced" && state.actors.length === 3
      && state.player?.x === 0 && state.camera?.position?.[0] === 0;
  }, null, { timeout: 35_000 });
  evidence.gpu = await primary.page.getByTestId("world-play-canvas").evaluate((canvas) => {
    const gl = canvas.getContext("webgl2");
    const extension = gl.getExtension("WEBGL_debug_renderer_info");
    return gl.getParameter(extension?.UNMASKED_RENDERER_WEBGL ?? gl.RENDERER);
  });
  await pause(warmMs);

  for (const name of values["idle-only"] ? ["idle"] : ["idle", "active"]) {
    const visibility = [{ label: primary.label, state: await primary.page.evaluate(() => document.visibilityState) }];
    console.log(values.phase, name, "timing window starting", JSON.stringify(visibility));
    activeWindow = { name, started: performance.now() };
    const render = rendering(primary.page);
    const delivered = [];
    const traffic = async () => {
      if (name === "idle") return;
      for (const [index, delay] of cadenceMs.entries()) {
        await pause(Math.max(0, delay - (performance.now() - activeWindow.started)));
        const sent = performance.now();
        await sendPublic(peer, primary, "Local benchmark message " + (index + 1));
        delivered.push({ sentAtMs: Math.round(sent - activeWindow.started), deliveryMs: Math.round(performance.now() - sent) });
      }
    };
    const [result] = await Promise.all([render, traffic()]);
    const elapsedMs = Math.round(performance.now() - activeWindow.started);
    activeWindow = undefined;
    await pause(350);
    const rows = requests[name];
    const counts = {};
    for (const { client, family, method, status } of rows) {
      const key = [client, family, method, status ?? "pending"].join("/");
      counts[key] = (counts[key] ?? 0) + 1;
    }
    evidence.windows[name] = { elapsedMs, visibility, delivered, rendering: describeRender(result), counts, requests: rows, peerTransport: peerTraffic[name] };
    console.log(values.phase, name, elapsedMs, "ms, requests", rows.length, "FPS", evidence.windows[name].rendering.fps);
  }
  if (evidence.windows.active) {
    assert.deepEqual(evidence.windows.idle.rendering.camera, evidence.windows.active.rendering.camera);
    assert.equal(evidence.windows.active.delivered.length, cadenceMs.length);
  }
  assert.deepEqual(errors, []);
  assert.deepEqual([...external], []);
  const name = "social-" + values.phase + "-venue.png";
  const image = await primary.page.screenshot({ path: join(here, name) });
  evidence.capture = { name, sha256: sha256(image) };
  evidence.status = "PASS";
} catch (error) {
  failure = error;
  evidence.failure = error.message;
} finally {
  await Promise.all(peers.map((peer) => peer.close()));
  await browser?.close();
  if (server) await stop(server);
  await writeFile(join(here, "performance-" + values.phase + ".json"), JSON.stringify(evidence, null, 2) + "\n");
  assert.ok((await realpath(scratch)).startsWith(join(temp, "kc-world-social-ab-")));
  if (values["retain-baseline"] && !reusedBaseline) console.log("Retained isolated baseline build:", app);
  else await rm(scratch, { recursive: true, force: true });
}
if (failure) throw failure;
