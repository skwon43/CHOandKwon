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
import { browserTestBase, seedActiveShowcase, showcaseAudioSelector } from "../../tests/showcase-browser-fixture.mjs";

const here = dirname(fileURLToPath(import.meta.url));
const root = resolve(here, "../..");
const { values } = parseArgs({ options: {
  dependencies: { type: "string" }, only: { type: "string", default: "all" },
  output: { type: "string" }, quick: { type: "boolean" }, headed: { type: "boolean" }, review: { type: "boolean" },
  "keep-build": { type: "boolean" }, "reuse-build": { type: "string" }, turbopack: { type: "boolean" },
  "entry-only": { type: "boolean" }, "warm-50-only": { type: "boolean" }, "functional-only": { type: "boolean" }, "skip-chat": { type: "boolean" },
  "polish-baseline-ref": { type: "string" },
  "skip-regressions": { type: "boolean" },
  "skip-traversal": { type: "boolean" },
  "pilot-origin": { type: "string" }, "pilot-ref": { type: "string" }, "pilot-manifest": { type: "string" },
  "finish-effects": { type: "boolean" },
  "world-render-core": { type: "boolean" },
  "world-render-full-only": { type: "boolean" },
  "integration-baseline": { type: "string" }, "integration-candidate": { type: "string" },
  "integration-fresh-only": { type: "boolean" }, "integration-warm-only": { type: "boolean" },
  "integration-resume": { type: "boolean" },
  "integration-stability": { type: "boolean" },
  "integration-stability-only": { type: "boolean" },
  "integration-overhead": { type: "boolean" },
} });
assert.ok(["reference", "final", "all", "polish-baseline", "polish-candidate", "polish"].includes(values.only));
const polish = values.only.startsWith("polish");
const pilotOrigin = values["pilot-origin"] ? new URL(values["pilot-origin"]) : null;
const integration = Boolean(values["integration-baseline"] || values["integration-candidate"]);
const focusedStability = Boolean(values["integration-stability-only"]);
const stability = focusedStability || Boolean(values["integration-stability"]);
const browserOverhead = Boolean(values["integration-overhead"]);
assert.ok(!stability || integration);
assert.ok(!(focusedStability && values["integration-stability"]));
assert.ok(!browserOverhead || focusedStability);
function loopbackOrigin(value) {
  const url = new URL(value);
  assert.equal(url.href, `http://127.0.0.1:${url.port}/`);
  assert.ok(url.port);
  return url.origin;
}
const integrationOrigins = integration ? {
  [focusedStability ? "control" : "gate-f"]: loopbackOrigin(values["integration-baseline"]),
  [focusedStability ? "candidate" : "integrated"]: loopbackOrigin(values["integration-candidate"]),
} : null;
if (integration) {
  assert.ok(values.output && !pilotOrigin && !polish && !values["functional-only"]);
  assert.equal(new Set(Object.values(integrationOrigins)).size, 2);
  assert.ok(!(values["integration-fresh-only"] && values["integration-warm-only"]));
  assert.ok(!values["integration-resume"] || values["integration-warm-only"]);
  assert.ok(!stability || !(values["integration-fresh-only"] || values["integration-warm-only"] || values["integration-resume"]));
}
assert.ok(!values["finish-effects"] || (pilotOrigin && !values.quick));
assert.ok(!values["world-render-core"] || (pilotOrigin && !values["finish-effects"]));
assert.ok(!values["world-render-full-only"] || (values["world-render-core"] && !values.quick));
if (pilotOrigin) {
  assert.ok(polish && values.only !== "polish" && values.output);
  assert.equal(pilotOrigin.href, `http://127.0.0.1:${pilotOrigin.port}/`);
  assert.ok(pilotOrigin.port);
  if (values["pilot-ref"]) assert.match(values["pilot-ref"], /^[a-f0-9]{40}$/);
  assert.ok(!(values["pilot-ref"] && values["pilot-manifest"]));
}
assert.ok(!(values["entry-only"] || values["warm-50-only"] || values["functional-only"]) || polish);
assert.ok(!values["functional-only"] || values.only === "polish-candidate");
assert.ok(!(values["entry-only"] && values["warm-50-only"]));
const profile = integration || (polish && !values["warm-50-only"] && !values["functional-only"]);
const review = polish || integration ? await import("../world-polish-01/browser-review.mjs") : null;
const output = resolve(values.output ?? join(here, "venue-integration-" + values.only + ".json"));
const dependencies = resolve(values.dependencies ?? root);
const require = createRequire(join(dependencies, "package.json"));
const { chromium } = require("playwright");
const next = require.resolve("next/dist/bin/next");
const execute = promisify(execFile);
const tmpParent = await realpath(tmpdir());
const scratch = pilotOrigin || integration ? null : values["reuse-build"]
  ? await realpath(values["reuse-build"])
  : await mkdtemp(join(tmpParent, "kc-world-venue-ab-"));
assert.ok(pilotOrigin || integration || scratch.startsWith(join(tmpParent, "kc-world-venue-ab-")));
if (values["keep-build"] || values["reuse-build"]) console.log("Reusable benchmark directory", scratch);
const sha = (bytes) => createHash("sha256").update(bytes).digest("hex");
const baselineCommit = "e955a883f2b1a17b72a15a5c43cf50447e55bf6f";
const art03Commit = "54416fbafa57c8a7d549c2ae56b937e995716313";
const runtimeInputs = ["src", "public", "scripts", "package.json", "package-lock.json", "tsconfig.json", "next.config.ts", "postcss.config.mjs", "docs/world-02-a/studio"];
const polishBaseline = values["polish-baseline-ref"] ?? "4a15f1741b2e26bff897effeeba88e9f4483266d";
assert.match(polishBaseline, /^[a-f0-9]{40}$/);
const variants = integration ? Object.keys(integrationOrigins)
  : values.only === "polish" ? ["polish-baseline", "polish-candidate"]
  : polish ? [values.only] : values.only === "final" ? ["final"]
  : values.only === "reference" ? ["baseline", "art03"] : ["baseline", "art03", "final"];
const sizes = [
  { viewport: { width: 1127, height: 724 }, buffer: [732, 470] },
  { viewport: { width: 1440, height: 960 }, buffer: [936, 624] },
];
const counts = [0, 2, 10, 30, 50];
const frameIntervals = values["finish-effects"] || values["world-render-core"] || integration ? 48 : values.quick || values["entry-only"] ? 30 : 90;
const repeats = values.quick || values["entry-only"] ? 1 : 3;
const warmFrames = values["finish-effects"] || values["world-render-core"] || integration ? 24 : values.quick ? 12 : 45;
const browserFlags = ["--enable-unsafe-swiftshader", "--disable-background-networking"];
const evidence = {
  status: "FAIL",
  route: "/venue?worldDiagnostics=1",
  scope: "Production Next.js on loopback, no app-source patch or external service",
  referenceSources: polish ? { polishBaseline } : { baselineCommit, art03Commit },
  method: {
    preset: pilotOrigin ? ["balanced", "high"] : "balanced", dpr: 1, frameIntervals, warmFrames,
    profiled: profile,
    warmFiftyOnly: Boolean(values["warm-50-only"]),
    syntheticRepeats: repeats, realRepeats: values["finish-effects"] || values["world-render-core"] ? 0 : repeats,
    real: values["finish-effects"] || values["world-render-core"] ? null : "Two simultaneous Better Auth clients in separate browsers, local HTTP polling and real local world and chat endpoints",
    synthetic: values["finish-effects"] || values["world-render-core"]
      ? "One authenticated Chrome page through /venue with deterministic positions and clips for 50 B-03s from a browser-intercepted world response"
      : "One authenticated Chrome page through the same /venue UI and renderer, browser-intercepted world and empty chat transport, deterministic 0/2/10/30/50 B-03 positions",
    frames: "Rendered frame timestamps, nearest-rank p95, draw counts from ordinary production diagnostics",
  },
  sizes, results: {},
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

async function prepareBuilds() {
  const builds = new Map();
  if (variants.includes("baseline")) {
    const reference = join(scratch, "reference");
    await archive(baselineCommit, runtimeInputs, reference);
    const art = join(scratch, "art03");
    const history = [
      ["model", "public/world/underground_club_art_03.glb"],
      ["plan", "docs/world-art-03/club-plan-candidate.json"],
      ["lightmapManifest", "docs/world-art-03/house-bake-candidate.json"],
    ];
    await archive(art03Commit, history.map(([, path]) => path), art);
    const manifest = JSON.parse(await readFile(join(reference, "public/world/manifest.json"), "utf8"));
    const artManifest = structuredClone(manifest);
    for (const [key, path] of history) {
      const filename = path.split("/").at(-1);
      const bytes = await readFile(join(art, path));
      await writeFile(join(reference, "public", "world", filename), bytes);
      artManifest.venue[key] = { url: "/world/" + filename, bytes: bytes.length, sha256: sha(bytes) };
    }
    builds.set("reference", { app: reference, manifest, artManifest });
  }
  if (variants.includes("final")) {
    const app = join(scratch, "final");
    await mkdir(app);
    for (const item of runtimeInputs) {
      await cp(join(root, item), join(app, item), { recursive: true });
    }
    const manifest = JSON.parse(await readFile(join(app, "public/world/art-03/manifest.json"), "utf8"));
    assert.equal(manifest.venue.model.url, "/world/underground_club_art_03.glb");
    const native = JSON.parse(await readFile(join(app, "public/world/manifest.json"), "utf8"));
    const baseline = await execute("git", ["show", baselineCommit + ":public/world/manifest.json"], { cwd: root });
    assert.deepEqual(native, JSON.parse(baseline.stdout), "The deployed default must retain its baseline manifest.");
    builds.set("final", { app, manifest, native });
  }

  if (polish) {
    for (const variant of variants) {
      const app = join(scratch, variant);
      if (values["reuse-build"]) await readFile(join(app, ".next", "BUILD_ID"));
      else if (variant === "polish-baseline") await archive(polishBaseline, runtimeInputs, app);
      else {
        await mkdir(app);
        for (const item of runtimeInputs) await cp(join(root, item), join(app, item), { recursive: true });
      }
      const manifest = JSON.parse(await readFile(join(app, "public/world/art-03/manifest.json"), "utf8"));
      const native = JSON.parse(await readFile(join(app, "public/world/manifest.json"), "utf8"));
      builds.set(variant, { app, manifest, native });
    }
  }
  for (const [label, build] of builds) {
    const { app } = build;
    const nodeModules = join(app, "node_modules");
    if (!values["reuse-build"]) {
      if (values.turbopack) await cp(join(dependencies, "node_modules"), nodeModules, { recursive: true, dereference: true });
      else await symlink(join(dependencies, "node_modules"), nodeModules, "junction");
    }
    const buildNext = values.turbopack ? join(nodeModules, "next/dist/bin/next") : next;
    const origin = "http://127.0.0.1:" + await localPort();
    const env = Object.fromEntries(Object.entries(process.env).filter(([key]) =>
      !/^(SUPABASE_|NEXT_PUBLIC_SUPABASE_|VERCEL(?:_|$)|DATABASE_URL$|POSTGRES_URL$|WEBRTC_|KC_|WORLD_|BETTER_AUTH_|npm_|NODE_ENV$)/i.test(key)));
    Object.assign(env, {
      NEXT_TELEMETRY_DISABLED: "1", NODE_ENV: "production", WORLD_LOCAL_PREVIEW: "1",
      BETTER_AUTH_URL: origin, BETTER_AUTH_SECRET: randomBytes(32).toString("hex"),
      KC_DATABASE_FILE: join(scratch, label + "-" + randomUUID() + "-database.tar.gz"),
      KC_TRACK_STORAGE_DIR: join(scratch, label + "-tracks"),
      KC_MEDIA_STORAGE_DIR: join(scratch, label + "-artwork"),
    });
    assert.equal(await launchNode(app, ["scripts/migrate-database.mjs"], env).completed, 0);
    if (!values["reuse-build"]) {
      assert.equal(await launchNode(app, [buildNext, "build", values.turbopack ? "--turbopack" : "--webpack"],
        { ...env, npm_lifecycle_event: "build" }).completed, 0);
    }
    Object.assign(build, { origin, env, buildNext });
  }
  return builds;
}

async function validateAssets(origin, manifest) {
  const references = Object.values(manifest.venue).filter((item) => item?.url);
  if (manifest.renderFinish) references.push(manifest.renderFinish.hdrLightmap, ...Object.values(manifest.renderFinish.reflectionProbes));
  references.push(manifest.avatar.model);
  return Promise.all(references.map(async ({ url, bytes: expectedBytes, sha256 }) => {
    assert.match(url, /^\/world\/(?:[A-Za-z0-9_-]+\/)*[A-Za-z0-9_-]+\.(glb|png|json|exr)$/);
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

async function selectQuality(page, quality, expected) {
  await page.getByTestId("world-panel-settings").click();
  await page.getByTestId("world-quality").selectOption(quality);
  await page.getByTestId("world-dock-close").click();
  await page.waitForFunction((quality) => window.venueRenderSnapshot?.().quality === quality, quality);
  if (expected) assert.deepEqual((await snapshot(page)).drawingBuffer, expected);
}

async function measure(page, count, buffer, quality = "balanced", intervals = frameIntervals) {
  const current = await snapshot(page);
  assert.equal(current.quality, quality);
  if (buffer) assert.deepEqual(current.drawingBuffer, buffer);
  if (profile) await page.evaluate(() => window.worldProfile.capture());
  const points = await page.evaluate(({ count, intervals, trackBuffer }) => new Promise((done, fail) => {
    const samples = [];
    let frame;
    const deadline = trackBuffer ? setTimeout(() => fail(new Error(
      `No completed venue frame sample within 45 seconds (${samples.length} frames collected, page ${document.visibilityState})`)), 45_000) : undefined;
    const sample = (stamp) => {
      const state = window.venueRenderSnapshot();
      if (!state.ready || state.actors.length !== count) {
        clearTimeout(deadline);
        fail(new Error("Venue actor count changed during a frame sample."));
        return;
      }
      if (state.frames !== frame) {
        frame = state.frames;
        samples.push(trackBuffer ? [stamp, state.drawCalls, state.triangles, state.drawingBuffer] : [stamp, state.drawCalls, state.triangles]);
      }
      if (samples.length > intervals) {
        clearTimeout(deadline);
        done(samples);
      }
      else requestAnimationFrame(sample);
    };
    requestAnimationFrame(sample);
  }), { count, intervals, trackBuffer: integration });
  const telemetry = profile ? await page.evaluate(() => window.worldProfile.finish()) : null;
  const readout = await snapshot(page);
  const frameMs = points.slice(1).map(([time], index) => time - points[index][0]);
  const fps = Number((1000 * frameMs.length / (points.at(-1)[0] - points[0][0])).toFixed(3));
  const gpu = await canvas(page).evaluate((element) => {
    const gl = element.getContext("webgl2");
    const extension = gl.getExtension("WEBGL_debug_renderer_info");
    return gl.getParameter(extension?.UNMASKED_RENDERER_WEBGL ?? gl.RENDERER);
  });
  const bufferSamples = integration ? points.reduce((seen, point) => {
    const size = point[3].join("x");
    seen[size] = (seen[size] ?? 0) + 1;
    return seen;
  }, {}) : null;
  if (integration && buffer) assert.deepEqual(Object.keys(bufferSamples), [buffer.join("x")]);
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
    ...(integration ? { bufferSamples, actualBufferFirst: current.drawingBuffer, actualBufferLast: readout.drawingBuffer } : {}),
    ...(stability ? { frameStamps: points.map(([stamp]) => stamp) } : {}),
    ...(profile ? { telemetry } : {}),
  };
}

async function browserContext(browser, origin, viewport, { manifest, synthetic, errors, external, storageState }) {
  const context = await browser.newContext({ viewport, deviceScaleFactor: 1, serviceWorkers: "block", storageState });
  if (profile) await context.addInitScript(review.installVenueProfiler, {
    traceCold: !stability && (integration || values["entry-only"] || values["world-render-core"]), rawFrames: stability,
  });
  if (browserOverhead) {
    const { installBrowserOverhead } = await import("../world-integration-01/profile-browser-overhead.mjs");
    if (typeof installBrowserOverhead === "function") await context.addInitScript(installBrowserOverhead);
  }
  await context.route("**/*", (route) => {
    const target = new URL(route.request().url());
    if (target.origin !== origin && !["blob:", "data:"].includes(target.protocol)) {
      external.add(target.origin);
      return route.abort();
    }
    if (manifest && target.pathname === "/world/manifest.json") {
      return route.fulfill({ json: manifest, headers: { "cache-control": "no-store" } });
    }
    if (synthetic && target.pathname === "/api/venue/world") {
      if (route.request().method() === "GET") return route.fulfill({ json: { realtime: null } });
      const response = { json: { selfId: synthetic.id, active: true, guests: synthetic.guests } };
      return browserOverhead && synthetic.pausePresence
        ? synthetic.pausePresence.then(() => route.fulfill(response)) : route.fulfill(response);
    }
    if (synthetic && target.pathname === "/api/venue/world/chat") {
      const messages = browserOverhead ? synthetic.chatMessages?.() ?? [] : [];
      return route.fulfill({ json: { messages, removedMessages: [], hasMore: false, serverTime: Date.now() } });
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

async function visit(page, origin, manifest, variant) {
  const manifestPath = variant === "final" || polish ? "/world/art-03/manifest.json" : "/world/manifest.json";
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

async function remoteMovement(sender, receiver) {
  const before = (await snapshot(receiver.page)).actors.find(({ id }) => id === sender.id);
  const initialY = (await snapshot(sender.page)).player.y;
  await sender.page.bringToFront();
  await canvas(sender.page).focus();
  await sender.page.keyboard.down("w");
  try {
    await sender.page.waitForFunction((y) =>
      window.venueRenderSnapshot()?.player?.y >= y + 0.75, initialY, { timeout: 6_000 });
  } finally {
    await sender.page.keyboard.up("w");
  }
  const changed = await receiver.page.waitForFunction(({ id, y }) => {
    const actor = window.venueRenderSnapshot().actors.find((entry) => entry.id === id);
    return actor?.clip === "Idle" && actor.y > y + 0.45 && actor.y;
  }, { id: sender.id, y: before.y }, { timeout: 14_000 });
  return Number(((await changed.jsonValue()) - before.y).toFixed(3));
}

async function chatAndBubble(sender, receiver, variant) {
  const text = "Local " + variant + " chat and stage check";
  await Promise.all([sender.page, receiver.page].map(async (page) => {
    if (!(await page.getByTestId("world-chat").isVisible())) await page.getByTestId("world-panel-chat").click();
  }));
  await sender.page.bringToFront();
  const input = sender.page.getByTestId("world-chat-input");
  await input.fill(text);
  await sender.page.waitForFunction(() => document.querySelector('[data-testid="world-chat-send"]')?.disabled === false, undefined, { timeout: 12_000 });
  const [posted] = await Promise.all([
    sender.page.waitForResponse((response) =>
      new URL(response.url()).pathname === "/api/venue/world/chat" && response.request().method() === "POST"),
    values["functional-only"] ? input.evaluate((field) => field.form.requestSubmit()) : input.press("Enter"),
  ]);
  assert.equal(posted.status(), 200);
  const peerRow = receiver.page.locator("[data-world-chat-message]").filter({ hasText: text });
  const peerBubble = receiver.page.locator("[data-world-chat-bubble]").filter({ hasText: text });
  await peerRow.waitFor();
  await peerBubble.waitFor({ timeout: 4_500 });
  assert.equal(await peerRow.getAttribute("data-sender-id"), sender.id);
  assert.equal(await peerBubble.getAttribute("data-sender-id"), sender.id);
  return { postStatus: 200, receivedRow: true, receivedAvatarBubble: true };
}

async function sharedMusic(browser, origin, options, clients, verifyStage = false) {
  process.env.KC_SHOWCASE_TEST_ORIGIN = origin;
  const track = await seedActiveShowcase({ newContext: () =>
    browserContext(browser, origin, sizes[1].viewport, options) }, browserTestBase(origin), verifyStage ? {
    register: (context, origin) => signup(context, origin, "Showcase Test Artist"),
  } : undefined);
  const waitPlaying = (page) => page.waitForFunction(({ source, selector }) => {
    const audio = document.querySelector(selector);
    return audio instanceof HTMLAudioElement && audio.currentSrc === source
      && !audio.paused && !audio.loop && !audio.seeking && audio.readyState >= 3;
  }, { source: track.src, selector: showcaseAudioSelector }, { timeout: 12_000 });
  const [left, right] = clients.map(({ page }) => page);
  await Promise.all([left, right].map((page) => page.getByRole("heading", { name: track.title, exact: true }).waitFor()));
  await left.getByRole("button", { name: "Join listening", exact: true }).click();
  await waitPlaying(left);
  await pause(1800);
  await right.getByRole("button", { name: "Join listening", exact: true }).click();
  const timestamps = async () => Promise.all([left, right].map((page) =>
    page.locator(showcaseAudioSelector).evaluate((audio) => ({
      epochMs: performance.timeOrigin + performance.now(), currentTime: audio.currentTime,
      source: audio.currentSrc, playing: !audio.paused, readyState: audio.readyState,
    }))));
  let aligned;
  for (let attempt = 0; attempt < 10; attempt += 1) {
    await waitPlaying(right);
    const [first, second] = await timestamps();
    const driftMs = Math.abs((first.currentTime - second.currentTime) * 1000 - (first.epochMs - second.epochMs));
    if (first.playing && second.playing && first.source === track.src && second.source === track.src
      && second.currentTime >= 1.2 && driftMs <= 500) {
      aligned = { lateClientPositionSeconds: second.currentTime, driftMs: Number(driftMs.toFixed(3)) };
      break;
    }
    await pause(300);
  }
  assert.ok(aligned, "Both authenticated browsers must play the same recorded audio and align after late entry.");
  let stage;
  if (verifyStage) {
    const readStage = async (page) => page.evaluate(() => ({
      ...window.venueRenderSnapshot().stage, sampledAt: performance.timeOrigin + performance.now(),
    }));
    const [before, peerBefore] = await Promise.all([readStage(left), readStage(right)]);
    assert.equal(before.preset, "LIVE");
    assert.equal(peerBefore.preset, "LIVE");
    const clockDifference = Math.abs((before.elapsedSeconds - peerBefore.elapsedSeconds) * 1000 - (before.sampledAt - peerBefore.sampledAt));
    assert.ok(clockDifference <= 650, "The two clients need a common stage time.");
    await left.getByRole("button", { name: "Mute", exact: true }).click();
    await left.getByRole("button", { name: "Pause listening", exact: true }).click();
    await left.waitForFunction((selector) => document.querySelector(selector)?.paused, showcaseAudioSelector);
    await waitPlaying(right);
    await pause(500);
    const [after, peerAfter] = await Promise.all([readStage(left), readStage(right)]);
    assert.equal(after.preset, "LIVE");
    assert.equal(peerAfter.preset, "LIVE");
    assert.ok(after.elapsedSeconds > before.elapsedSeconds + 0.45);
    assert.ok(peerAfter.elapsedSeconds > peerBefore.elapsedSeconds + 0.45);
    stage = { preset: after.preset, clockDifferenceMs: Number(clockDifference.toFixed(3)), advancesThroughLocalMuteAndPause: true };
  }
  return { sameTrack: true, ...aligned, fixture: "Original generated 220 Hz test WAV", ...(stage ? { stage } : {}) };
}

async function authenticatedTrial(browsers, build, variant, expected, config, sharedOptions) {
  const { buffer, viewport } = config;
  const clients = [];
  try {
    for (const [index, browser] of browsers.entries()) {
      const context = await browserContext(browser, build.origin, viewport, sharedOptions);
      const roomRequests = { get: 0, post: 0 };
      const id = await signup(context, build.origin, "Local Audience " + (index + 1));
      const page = await context.newPage();
      page.setDefaultTimeout(18_000);
      clients.push({ context, page, id, channel: index === 0 ? "Chrome" : "Edge", browser: browser.version(), roomRequests });
      page.on("response", (response) => {
        if (new URL(response.url()).pathname !== "/api/venue/world" || !response.ok()) return;
        const method = response.request().method().toLowerCase();
        if (method in roomRequests) roomRequests[method] += 1;
      });
      await visit(page, build.origin, expected, variant);
      await page.waitForFunction((id) => {
        const state = window.venueRenderSnapshot?.();
        return state?.ready && state.player?.id === id && document.querySelector('[data-world-connection="connected"]');
      }, id, { timeout: 45_000 });
    }
    for (const { page } of clients) {
      await selectQuality(page, "balanced", buffer);
    }
    await Promise.all(clients.map(({ page }) => waitReady(page, 2)));
    const timings = [];
    for (let repeat = 0; !values["functional-only"] && repeat < repeats; repeat += 1) {
      timings.push(await Promise.all(clients.map(({ page }) => measure(page, 2, buffer))));
    }
    const filename = ["venue", variant, buffer.join("x"), "authenticated.png"].join("-");
    const image = values["entry-only"] || values["functional-only"] ? null : await clients[0].page.screenshot({ path: join(dirname(output), filename) });
    const regressions = {};
    if (buffer[0] === 936 && !values["functional-only"] && !values["skip-regressions"]) {
      const [left, right] = clients;
      if (values["functional-only"]) console.log("Authenticated clients ready, verifying live movement and chat.");
      regressions.remoteMovementYMetres = [];
      try {
        regressions.remoteMovementYMetres.push(await remoteMovement(right, left));
      } catch (error) {
        regressions.remoteMovementError = error.message;
      }
      if (variant === "final" || variant === "polish-candidate") {
        try {
          regressions.chat = await chatAndBubble(right, left, variant);
        } catch (error) {
          regressions.chat = { error: error.message };
        } finally {
          await Promise.all(clients.map(async ({ page }) => {
            if (await page.getByTestId("world-chat").isVisible()) await page.getByTestId("world-chat-hide").click();
          }));
        }
      }
      try {
        regressions.remoteMovementYMetres.push(await remoteMovement(left, right));
      } catch (error) {
        regressions.remoteMovementError = error.message;
      }
      if (values["functional-only"]) console.log("Remote movement and chat", regressions);
      if (variant === "final" || variant === "polish-candidate") {
        try {
          regressions.music = await sharedMusic(browsers[0], build.origin, sharedOptions, clients, polish);
        } catch (error) {
          regressions.music = { error: error.message };
        }
      }
    }
    if (values["functional-only"] && !values["skip-chat"]) {
      const [left, right] = clients;
      console.log("Checking chat before changing arena positions.");
      try {
        regressions.chat = await chatAndBubble(right, left, variant);
      } catch (error) {
        regressions.chat = { error: error.message };
      } finally {
        await Promise.all(clients.map(async ({ page }) => {
          if (await page.getByTestId("world-chat-input").isVisible()) {
            await page.getByTestId("world-chat-input").press("Escape");
          }
          if (await page.getByTestId("world-chat").isVisible()) await page.getByTestId("world-chat-hide").click();
        }));
      }
      console.log("Chat result", regressions.chat);
    }
    if (variant === "polish-candidate" && buffer[0] === 936 && !values["skip-regressions"] && !values["skip-traversal"]) {
      try {
        if (values["functional-only"]) console.log("Checking both lounge crossings and a seat.");
        const { verifyTraversal } = await import("../world-polish-01/verify-traversal.mjs");
        regressions.traversal = await verifyTraversal(clients, { screenshots: dirname(output) });
      } catch (error) {
        regressions.traversal = { error: error.message };
      }
    }
    for (const { roomRequests } of clients) {
      assert.ok(roomRequests.get > 0 && roomRequests.post > 0);
    }
    return {
      ...(profile ? { entry: await Promise.all(clients.map(({ page }) => page.evaluate(() => ({ ...window.worldProfile.entry(), shaderWarmupMs: window.venueRenderSnapshot()?.shaderWarmupMs })))) } : {}),
      viewport, buffer, clients: clients.map(({ channel, browser, roomRequests }) => ({ channel, browser, roomRequests })),
      timings, capture: image ? { filename, sha256: sha(image) } : undefined, regressions,
    };
  } finally {
    await Promise.all(clients.map(({ context }) => context.close()));
    // Before the next browser pair, release any local world presence lease.
    await pause(5250);
  }
}

function crowdGuests(localId, count) {
  if (!count) return [];
  const common = { role: "audience", heading: 0, floor: 0, sequence: 1 };
  return [
    { ...common, id: localId, displayName: "Local Benchmark Audience", clip: "Idle", x: 0, y: -14.75 },
    ...Array.from({ length: count - 1 }, (_, index) => ({
      ...common, id: "synthetic-" + index, displayName: "Audience " + (index + 2),
      clip: index % 4 === 3 ? "Walk" : "Idle",
      x: ((index % 7) - 3) * 1.52 + (Math.floor(index / 7) % 2 ? 0.28 : 0),
      y: -9.8 + Math.floor(index / 7) * 1.95,
    })),
  ];
}

async function syntheticTrial(browser, build, variant, expected, config, sharedOptions) {
  const { buffer, viewport } = config;
  const synthetic = { id: null, guests: [] };
  const context = await browserContext(browser, build.origin, viewport, { ...sharedOptions, synthetic });
  try {
    synthetic.id = await signup(context, build.origin, "Local Benchmark Audience");
    const page = await context.newPage();
    await visit(page, build.origin, expected, variant);
    await waitReady(page, 0);
    await selectQuality(page, "balanced", buffer);
    const conditions = [];
    for (let repeat = 0; repeat < repeats; repeat += 1) {
      const order = repeat % 2 ? [...counts].reverse() : counts;
      for (const count of order) {
        synthetic.guests = crowdGuests(synthetic.id, count);
        // Return to zero before measuring zero so the local camera resets to the same spawn.
        await waitReady(page, count);
        if (values["warm-50-only"] && count !== 50) continue;
        const result = await measure(page, count, buffer);
        conditions.push({ count, repeat: repeat + 1, ...result });
        console.log(variant, "synthetic", buffer.join("x"), count, repeat + 1, result.fps);
      }
    }
    const qualityComparisons = [];
    let captures;
    let effects;
    let highReflectionComparison;
    if (profile && buffer[0] === 936) {
      synthetic.guests = crowdGuests(synthetic.id, 30);
      await waitReady(page, 30);
      for (const quality of ["low", "balanced", "high", "auto"]) {
        await selectQuality(page, quality);
        const state = await snapshot(page);
        qualityComparisons.push({ quality, ...await measure(page, 30, state.drawingBuffer, quality) });
      }
      if (variant === "polish-candidate") {
        if (await page.evaluate(() => typeof window.setVenueFloorReflections === "function")) {
          await selectQuality(page, "high");
          await page.evaluate(() => window.setVenueStagePreview("LIVE", "Energy Flow"));
          const highBuffer = (await snapshot(page)).drawingBuffer;
          highReflectionComparison = [];
          for (const enabled of [false, true]) {
            await page.evaluate((value) => window.setVenueFloorReflections(value), enabled);
            await waitReady(page, 30);
            highReflectionComparison.push({ enabled, ...await measure(page, 30, highBuffer, "high") });
          }
        }
        await selectQuality(page, "balanced", buffer);
        await page.evaluate(() => window.setVenueStagePreview("LIVE", "Geometric Tunnel"));
        effects = [];
        for (const [effect, configuration] of [
          ["off", false], ["beams", { beams: true, spotlights: false, display: false }],
          ["spotlights", { beams: false, spotlights: true, display: false }],
          ["display", { beams: false, spotlights: false, display: true }], ["all", true],
        ]) {
          await page.evaluate((configuration) => window.setVenueStageEffects(configuration), configuration);
          await waitReady(page, 30);
          effects.push({ effect, stage: (await snapshot(page)).stage, ...await measure(page, 30, buffer) });
        }
        await page.evaluate(() => window.setVenueStagePreview(null));
      }
      if (values.review) {
        synthetic.guests = crowdGuests(synthetic.id, 2);
        await waitReady(page, 2);
        await selectQuality(page, "balanced", buffer);
        captures = await review.capturePolishReview(page, dirname(output), variant);
      }
    }
    return { viewport, buffer, conditions, ...(profile ? {
      entry: await page.evaluate(() => window.worldProfile.entry()), qualityComparisons, captures, effects,
      highReflectionComparison,
    } : {}) };
  } finally {
    await context.close();
  }
}

async function measurePilot(browserPair) {
  const origin = pilotOrigin.origin;
  const variant = values.only;
  const path = "public/world/art-03/manifest.json";
  const ref = values["pilot-ref"];
  const expectedBytes = ref ? (await execute("git", ["show", `${ref}:${path}`], { cwd: root })).stdout
    : await readFile(values["pilot-manifest"] ?? join(root, path), "utf8");
  const manifest = JSON.parse(expectedBytes);
  assert.deepEqual(await (await fetch(origin + "/world/art-03/manifest.json")).json(), manifest);
  const assets = await validateAssets(origin, manifest);
  const { viewport, buffer } = sizes.at(-1);
  // Reverse a little from the normal spawn to keep both authenticated B-03 rigs in view.
  const camera = { id: "Pilot-Entry", position: [-0.4, 1.14, 15.75], target: [-2.8, 1.42, -4.4], fov: 65 };
  const errors = [];
  const external = new Set();
  const result = { ref, manifest, manifestSha256: sha(expectedBytes), assets, camera, viewport, buffer,
    stage: "STANDBY", environmentScale: 0.8, real: [], synthetic: [] };
  evidence.results[variant] = result;
  const checkpoint = () => writeFile(output, JSON.stringify(evidence, null, 2) + "\n");
  const contexts = [];
  async function open(browser, name, synthetic) {
    const context = await browserContext(browser, origin, viewport, { synthetic, errors, external });
    contexts.push(context);
    const id = await signup(context, origin, name);
    if (synthetic) synthetic.id = id;
    const page = await context.newPage();
    await visit(page, origin, manifest, variant);
    return { page, id, browser: browser.version() };
  }
  async function configure(page, quality) {
    await selectQuality(page, quality);
    await page.evaluate(({ position, target, fov }) => {
      window.setVenueRenderScale(0.65);
      window.setVenueCameraPreview(position, target, fov);
      window.setVenueEnvironmentPreview(0.8);
      window.setVenueStagePreview("STANDBY", "Energy Flow");
    }, camera);
    await page.waitForFunction(({ buffer, quality }) => {
      const state = window.venueRenderSnapshot();
      return state.quality === quality && state.drawingBuffer.every((n, index) => n === buffer[index]);
    }, { buffer, quality });
  }
  if (values["world-render-core"]) {
    try {
      const { page } = await open(browserPair[0], "Local cold render");
      await waitReady(page, 1, 45);
      result.initialEntry = await page.evaluate(() => {
        const state = window.venueRenderSnapshot();
        const navigation = performance.getEntriesByType("navigation")[0];
        return { ...window.worldProfile.entry(), navigation: navigation?.toJSON(),
          quality: state.quality, shaderWarmupMs: state.shaderWarmupMs, startup: state.startup, lightmap: state.lightmap,
          zoneReflections: state.zoneReflections };
      });
      result.textureCompression = await canvas(page).evaluate((element) => {
        const gl = element.getContext("webgl2");
        const formats = ["EXT_texture_compression_bptc", "WEBGL_compressed_texture_s3tc",
          "WEBGL_compressed_texture_astc", "WEBGL_compressed_texture_etc"];
        const supported = new Set(gl.getSupportedExtensions());
        return Object.fromEntries(formats.map((format) => [format, supported.has(format)]));
      });
      await checkpoint();
    } finally {
      await Promise.all(contexts.splice(0).map((context) => context.close()));
    }
    try {
      const synthetic = { id: null, guests: [] };
      const { page } = await open(browserPair[0], "Local controlled render review", synthetic);
      await waitReady(page, 0, 3);
      synthetic.guests = crowdGuests(synthetic.id, 50);
      const cameraPack = await readFile(join(root, "docs/world-visual-01/cameras.json"), "utf8").then(JSON.parse);
      const dj = cameraPack.cameras.find(({ id }) => id === "REF-07");
      const hooks = await page.evaluate(() => ({
        features: typeof window.setVenueReflectionPreview === "function",
        hdr: typeof window.setVenueHDRLightmapPreview === "function",
        defaultAtlas: window.venueRenderSnapshot().lightmap?.atlasMode,
        stageDetail: typeof window.setVenueStageDetailPreview === "function",
      }));
      result.controls = hooks;
      result.core = [];
      for (const quality of ["balanced", "high"]) {
        await configure(page, quality);
        await page.evaluate(({ quality, dj }) => {
          if (quality === "high") window.setVenueCameraPreview(dj.position, dj.target, dj.fov);
          else window.setVenueCameraPreview(null);
          window.setVenueStagePreview(quality === "high" ? "LIVE" : "STANDBY", "Energy Flow", 3.2);
          window.setVenueRenderReview?.({ freezeAnimations: false });
        }, { quality, dj });
        await pause(3200);
        const effects = [{ name: "full" }];
        if (!values["world-render-full-only"] && quality === "balanced" && hooks.stageDetail) {
          effects.push({ name: "stage detail forced", stageDetail: true });
        }
        if (!values["world-render-full-only"] && quality === "high" && hooks.features) {
          effects.push({ name: "zone probes off", preview: { probes: false } }, { name: "floor zone probe off", preview: { floor: false } },
            { name: "LED floor pass off", ledFloor: false });
        }
        if (!values["world-render-full-only"] && quality === "high" && hooks.hdr && assets.some(({ url }) => url.endsWith(".exr"))) {
          effects.push(hooks.defaultAtlas === "HDR" ? { name: "LDR fallback", hdr: false } : { name: "HDR preview", hdr: true });
        }
        for (let repeat = 1; repeat <= repeats; repeat += 1) {
          for (const effect of repeat % 2 ? effects : effects.toReversed()) {
            await page.evaluate(async ({ effect, defaultAtlas }) => {
              window.setVenueReflectionPreview?.(effect.preview ?? {});
              window.setVenueFloorReflections(effect.ledFloor ?? true);
              window.setVenueStageDetailPreview?.(effect.stageDetail ?? false);
              if (defaultAtlas) await window.setVenueHDRLightmapPreview(effect.hdr ?? (defaultAtlas === "HDR"));
            }, { effect, defaultAtlas: hooks.hdr ? hooks.defaultAtlas : null });
            await waitReady(page, 50);
            const state = await snapshot(page);
            assert.equal(state.stage.elapsedSeconds, 3.2);
            if (effect.preview?.probes === false) assert.equal(state.zoneReflections?.active, false);
            if (effect.preview?.floor === false) assert.equal(state.zoneReflections?.floor, false);
            if (effect.hdr !== undefined) assert.equal(state.lightmap?.atlasMode, effect.hdr ? "HDR" : "LDR");
            if (effect.stageDetail) assert.deepEqual(state.stageDetailLod, { visible: true, forced: true });
            const timing = await measure(page, 50, buffer, quality);
            result.core.push({ quality, repeat, effect: effect.name, stage: state.stage,
              lightmap: state.lightmap, zoneReflections: state.zoneReflections, stageDetailLod: state.stageDetailLod, ...timing });
            console.log(variant, "core", quality, effect.name, repeat, timing.fps);
          }
          await checkpoint();
        }
      }
      assert.deepEqual(errors, []);
      assert.deepEqual([...external], []);
      return;
    } finally {
      await Promise.all(contexts.splice(0).map((context) => context.close()));
    }
  }
  if (values["finish-effects"]) {
    try {
      const synthetic = { id: null, guests: [] };
      const { page } = await open(browserPair[0], "Matched stage effects", synthetic);
      await waitReady(page, 0, 3);
      await configure(page, "high");
      const cameraPack = JSON.parse(await readFile(join(root, "docs/world-visual-01/cameras.json"), "utf8"));
      result.camera = cameraPack.cameras.find(({ id }) => id === "REF-07");
      result.stage = "LIVE";
      result.stagePhase = 3.2;
      const hasRenderReview = await page.evaluate(() => typeof window.setVenueRenderReview === "function");
      result.effectAnimation = hasRenderReview ? "Frozen avatar poses" : "Active avatar poses on base build";
      const configurations = [
        { name: "full" }, { name: "shafts off", beams: false },
        { name: "LED procedural off", display: false }, { name: "floor reflection off", reflection: false },
        { name: "projected pools off", pools: false }, { name: "physical spots off", spots: false },
        ...(hasRenderReview ? [
          { name: "lightmap off", review: { lightmap: false } },
          { name: "transparent props off", review: { transparent: false } },
          { name: "tone mapping off", review: { toneMapping: false } },
          { name: "avatars off", review: { avatars: false } },
        ] : []),
      ];
      synthetic.guests = crowdGuests(synthetic.id, 50);
      await waitReady(page, 50);
      await page.evaluate((camera) => {
        window.setVenueCameraPreview(camera.position, camera.target, camera.fov);
        window.setVenueStagePreview("LIVE", "Energy Flow", 3.2);
        window.setVenueRenderReview?.({ freezeAnimations: true });
      }, result.camera);
      await pause(3200);
      result.effects = [];
      for (let repeat = 1; repeat <= repeats; repeat += 1) {
        for (const configuration of repeat % 2 ? configurations : configurations.toReversed()) {
          await page.evaluate(({ configuration, camera }) => {
            window.setVenueCameraPreview(camera.position, camera.target, camera.fov);
            window.setVenueStagePreview("LIVE", "Energy Flow", 3.2);
            window.setVenueStageEffects({ beams: configuration.beams ?? true, display: configuration.display ?? true,
              spotlights: configuration.spots ?? true });
            window.setVenueFloorReflections(configuration.reflection ?? true);
            window.setVenueFloorPoolsPreview(configuration.pools ?? true);
            window.setVenueRenderReview?.({ freezeAnimations: true, ...configuration.review });
          }, { configuration, camera: result.camera });
          await waitReady(page, 50);
          const state = await snapshot(page);
          assert.equal(state.stage.elapsedSeconds, 3.2);
          const timing = await measure(page, 50, buffer, "high");
          result.effects.push({ configuration, repeat, stage: state.stage, renderReview: state.renderReview, ...timing });
          console.log(variant, configuration.name, repeat, timing.fps, "GPU", timing.telemetry.gpuSubmissionMs.median);
        }
        await checkpoint();
      }
      if (hasRenderReview) {
        await page.evaluate(() => {
          window.setVenueStageEffects(true);
          window.setVenueFloorReflections(true);
          window.setVenueFloorPoolsPreview(null);
          window.setVenueRenderReview({ freezeAnimations: false });
        });
        const configuration = { name: "avatar animation active", review: { freezeAnimations: false } };
        for (let repeat = 1; repeat <= repeats; repeat += 1) {
          await waitReady(page, 50);
          const state = await snapshot(page);
          const timing = await measure(page, 50, buffer, "high");
          result.effects.push({ configuration, repeat, stage: state.stage, renderReview: state.renderReview, ...timing });
        }
      }
      await configure(page, "balanced");
      await page.evaluate(() => {
        window.setVenueCameraPreview(null);
        window.setVenueStagePreview("STANDBY", "Energy Flow");
        window.setVenueStageEffects(true);
        window.setVenueFloorReflections(true);
        window.setVenueFloorPoolsPreview(null);
        window.setVenueRenderReview?.(null);
        window.setVenueEnvironmentPreview(1);
      });
      result.historicalPose = [];
      result.historicalConditions = { camera: "Follow camera at spawn", stage: "STANDBY", quality: "balanced",
        environmentScale: 1, warmFrames: 45, frameIntervals: 90 };
      for (let repeat = 1; repeat <= repeats; repeat += 1) {
        await waitReady(page, 50, 45);
        result.historicalPose.push(await measure(page, 50, buffer, "balanced", 90));
      }
      assert.deepEqual(errors, []);
      assert.deepEqual([...external], []);
      return;
    } finally {
      await Promise.all(contexts.splice(0).map((context) => context.close()));
    }
  }
  try {
    const clients = [];
    for (const [index, browser] of browserPair.entries()) {
      clients.push(await open(browser, `Pilot review audience ${index + 1}`));
    }
    await Promise.all(clients.map(({ page }) => waitReady(page, 2, 3)));
    for (const quality of ["balanced", "high"]) {
      for (const { page } of clients) await configure(page, quality);
      await Promise.all(clients.map(({ page }) => waitReady(page, 2)));
      const condition = { quality, samples: [] };
      result.real.push(condition);
      for (let repeat = 1; repeat <= repeats; repeat += 1) {
        condition.samples.push(await Promise.all(clients.map(async ({ page, browser }, index) => ({
          channel: index === 0 ? "Chrome" : "Edge", browser, ...await measure(page, 2, buffer, quality),
        }))));
      }
      console.log(variant, "pilot authenticated", quality, condition.samples.map((row) => row.map(({ fps }) => fps)));
      await checkpoint();
    }
  } finally {
    await Promise.all(contexts.splice(0).map((context) => context.close()));
  }
  try {
    const synthetic = { id: null, guests: [] };
    const { page } = await open(browserPair[0], "Pilot synthetic renderer", synthetic);
    await waitReady(page, 0, 3);
    for (const quality of ["balanced", "high"]) {
      await configure(page, quality);
      for (let repeat = 1; repeat <= repeats; repeat += 1) {
        for (const count of repeat % 2 ? [10, 30, 50] : [50, 30, 10]) {
          synthetic.guests = crowdGuests(synthetic.id, count);
          await waitReady(page, count);
          const timing = await measure(page, count, buffer, quality);
          result.synthetic.push({ quality, count, repeat, ...timing });
          console.log(variant, "pilot synthetic", quality, count, repeat, timing.fps);
        }
        await checkpoint();
      }
    }
  } finally {
    await Promise.all(contexts.splice(0).map((context) => context.close()));
  }
  assert.deepEqual(errors, []);
  assert.deepEqual([...external], []);
}

function annotateStabilityFrames(timing) {
  const renders = new Map(timing.telemetry.frames.map((frame) => [frame.stamp, frame]));
  const overlap = (entry, from, to) => entry.startTime < to && entry.startTime + entry.duration > from;
  const outliers = timing.frames.flatMap((duration, index) => {
    if (duration < 45) return [];
    const from = timing.frameStamps[index], to = timing.frameStamps[index + 1];
    return [{ index, duration, from, to, previousRender: renders.get(from) ?? null, nextRender: renders.get(to) ?? null,
      activity: timing.telemetry.activity.filter((entry) => overlap(entry, from, to)) }];
  });
  const stamps = timing.frameStamps.flatMap((stamp) => renders.has(stamp) ? [renders.get(stamp)] : []);
  return {
    matchedRenderStamps: stamps.length,
    matchedGpuStamps: stamps.filter(({ gpuMs }) => Number.isFinite(gpuMs)).length,
    intervalsOver33_5: timing.frames.filter((value) => value > 33.5).length,
    intervalsAtLeast45: outliers.length,
    outliers,
  };
}

async function measureStability(browser, { manifest, cameras, rooms, checkpoint, requireIrisXe, hasTimerSamples }) {
  const config = sizes.at(-1);
  const fixedCamera = cameras.find(({ id }) => id === "REF-07");
  const entranceCamera = cameras.find(({ id }) => id === "REF-01");
  const scenes = { high: { quality: "high", camera: fixedCamera, preset: "LIVE", intervals: 240 },
    ...(!focusedStability ? { "balanced-follow": { quality: "balanced", camera: null, preset: "STANDBY", intervals: 180 } } : {}),
    ...(!browserOverhead ? { "balanced-ref01": { quality: "balanced", camera: entranceCamera, preset: "STANDBY", intervals: 120 } } : {}) };
  assert.ok(fixedCamera && entranceCamera);
  const blocks = values.quick || browserOverhead ? 1 : 4;
  const [left, right] = variants;
  const orders = Array.from({ length: blocks }, (_, index) => {
    const pair = index % 2 ? [right, left] : [left, right];
    return focusedStability ? pair : [...pair, ...pair.toReversed()];
  });
  evidence.method = {
    name: browserOverhead ? "A1 diagnostic overhead comparison"
      : focusedStability ? "A1 focused fixed-budget candidate comparison" : "A1 fixed-budget stability",
    orders, config, count: 50, scenes,
    qualityOrder: "HIGH then BALANCED in odd blocks, reversed in even blocks",
    renderScale: 0.65, environmentScale: 0.8, stagePhaseSeconds: 3.2, stagePattern: "Energy Flow",
    camera: browserOverhead ? "HIGH canonical REF-07"
      : focusedStability ? "HIGH canonical REF-07; BALANCED canonical REF-01"
      : "HIGH canonical REF-07; BALANCED existing spawn-follow and canonical REF-01",
    warmFrames: 60, stageSettleMs: 3200, drawPath: "Active B-03 motion at fixed layout, room/stage effects left enabled",
    collection: "Fresh context for each treatment; one Chrome page renders at a time. Frame intervals and render CPU/GPU/long tasks use the page clock. Association is temporal, not causal.",
    slowFrame: "45 ms or greater; report nearest rank p95, raw count and duration, and overlap with browser entries",
  };
  evidence.sizes = [config];

  for (const [blockIndex, order] of orders.entries()) for (const [slot, label] of order.entries()) {
    const room = rooms.get(label);
    const synthetic = { id: room.id, guests: [] };
    const context = await browserContext(browser, room.origin, config.viewport, { ...room, synthetic });
    try {
      const page = await context.newPage();
      await visit(page, room.origin, manifest, "final");
      await waitReady(page, 0, 3);
      synthetic.guests = crowdGuests(synthetic.id, 50);
      let previousQuality;
      const conditions = Object.keys(scenes);
      if (blockIndex % 2) conditions.push(conditions.shift());
      for (const condition of conditions) {
        const scene = scenes[condition];
        const { quality } = scene;
        if (quality !== previousQuality) await selectQuality(page, quality);
        await page.evaluate(({ camera, preset }) => {
          window.setVenueRenderScale(0.65);
          if (camera) window.setVenueCameraPreview(camera.position, camera.target, camera.fov);
          else window.setVenueCameraPreview(null);
          window.setVenueStagePreview(preset, "Energy Flow", 3.2);
          window.setVenueEnvironmentPreview(0.8);
          window.setVenueRenderReview(null);
        }, scene);
        if (quality !== previousQuality) await pause(3200);
        previousQuality = quality;
        await waitReady(page, 50, 60);
        const state = await snapshot(page);
        assert.equal(state.stage.preset, scene.preset);
        assert.equal(state.stage.pattern, "Energy Flow");
        assert.equal(state.stage.elapsedSeconds, 3.2);
        assert.equal(state.stage.quality, quality);
        assert.equal(state.lightmap?.atlasMode, "LDR");
        assert.equal(state.stage.reduced, false);
        if (browserOverhead) {
          const { measureBrowserOverhead } = await import("../world-integration-01/profile-browser-overhead.mjs");
          const rows = evidence.results[label].overhead = [];
          await measureBrowserOverhead({ context, page,
            measure: (intervals) => measure(page, 50, config.buffer, "high", intervals),
            warm: () => waitReady(page, 50, 24), synthetic,
            async onTrial(row) {
              rows.push(row);
              await checkpoint();
              console.log("overhead", label, row.condition, row.fps, row.frameP95Ms, "GPU", row.gpuMs.median);
            },
          });
          continue;
        }
        const measured = await measure(page, 50, config.buffer, quality, scene.intervals);
        requireIrisXe(measured.gpu);
        hasTimerSamples(measured);
        const diagnostics = annotateStabilityFrames(measured);
        const row = { block: blockIndex + 1, slot: slot + 1, pair: Math.floor(slot / 2) + 1, quality, condition,
          requestedCamera: scene.camera?.id ?? "spawn-follow", stage: state.stage, lightmap: state.lightmap,
          ...measured, diagnostics };
        (evidence.results[label].stability ??= []).push(row);
        await checkpoint();
        console.log("stability", row.block, row.slot, label, condition, row.fps, row.frameP95Ms,
          diagnostics.intervalsAtLeast45, "GPU", row.telemetry.gpuSubmissionMs.median);
      }
    } finally {
      await context.close();
    }
  }

  if (browserOverhead) return;
  const target = (row) => ({ quality: row.quality, buffer: row.drawingBuffer, camera: row.requestedCamera,
    follow: row.requestedCamera === "spawn-follow" ? row.camera : undefined, stage: row.stage,
    actorTiers: row.actorTiers, draws: row.drawCalls, triangles: row.triangles, gpu: row.gpu });
  const median = (series) => nearestRank(series, 0.5);
  function summarize(rows) {
    const frames = rows.flatMap((row) => row.frames);
    return { samples: rows.length, intervals: frames.length, trialP95Ms: rows.map((row) => row.frameP95Ms),
      medianFps: median(rows.map((row) => row.fps)), medianTrialP95Ms: median(rows.map((row) => row.frameP95Ms)),
      pooledP95Ms: nearestRank(frames, 0.95), intervalsAtLeast45: frames.filter((ms) => ms >= 45).length,
      medianCpuMs: median(rows.map((row) => row.telemetry.cpuRenderCallbackMs.median)),
      medianGpuMs: median(rows.map((row) => row.telemetry.gpuSubmissionMs.median)),
      disjoints: rows.reduce((sum, row) => sum + row.telemetry.disjoints, 0) };
  }
  evidence.stabilityComparison = Object.keys(scenes).map((condition) => {
    const baselineRows = evidence.results[left].stability.filter((row) => row.condition === condition);
    const candidateRows = evidence.results[right].stability.filter((row) => row.condition === condition);
    const paired = baselineRows.map((baseline) => {
      const candidate = candidateRows.find((row) => row.block === baseline.block && row.pair === baseline.pair);
      assert.deepEqual(target(candidate), target(baseline), `A1 comparison differs in ${condition} block ${baseline.block} pair ${baseline.pair}`);
      return { block: baseline.block, pair: baseline.pair, deltaP95Ms: candidate.frameP95Ms - baseline.frameP95Ms,
        deltaFps: candidate.fps - baseline.fps, deltaGpuMs: candidate.telemetry.gpuSubmissionMs.median - baseline.telemetry.gpuSubmissionMs.median };
    });
    return { condition, [focusedStability ? "control" : "gateF"]: summarize(baselineRows),
      [focusedStability ? "candidate" : "integrated"]: summarize(candidateRows), paired };
  });
}

async function measureIntegration(browser) {
  const qualities = ["low", "balanced", "high", "auto"];
  const populations = [0, 10, 30, 50];
  const manifestUrl = "/world/art-03/manifest.json";
  const manifestBytes = await readFile(join(root, "public", manifestUrl.slice(1)));
  const manifest = JSON.parse(manifestBytes);
  assert.equal(manifest.avatar.id, "B-03");
  const cameras = (await readFile(join(root, "docs/world-visual-01/cameras.json"), "utf8").then(JSON.parse)).cameras;
  const scenes = Object.fromEntries(qualities.map((quality) => [quality, {
    camera: cameras.find(({ id }) => id === (quality === "high" ? "REF-07" : "REF-01")),
    preset: quality === "high" ? "LIVE" : "STANDBY", pattern: "Energy Flow", seconds: 3.2,
  }]));
  assert.ok(Object.values(scenes).every(({ camera }) => camera));
  evidence.referenceSources = focusedStability ? { control: integrationOrigins.control, candidate: integrationOrigins.candidate }
    : { gateF: "911cd17cb8443ab049b5d78d9fdb01ef02f8bd42" };
  evidence.method = { preset: qualities, dpr: 1, repeats, frameIntervals, warmFrames, scenes,
    crowd: { counts: populations, asset: "B-03", deterministicLayoutSha256: sha(JSON.stringify(populations.map((count) => crowdGuests("local", count)))) },
    fixedScale: 0.65, nativeAuto: "Unforced supplemental 50-person run, with actual drawing buffers", environmentScale: 0.8,
    warm: "Authentic local session with intercepted synthetic world/chat, one render context at a time, alternating sides",
    cold: "New Chrome processes and browser profiles, unchanged OS driver cache, native AUTO and one unmocked authenticated actor",
    highSplit: "Fixed poses, avatars on versus hidden, keeping world and stage effects. The delta is incremental whole-render cost, not a separate GPU timer for the avatar pass.",
    gpu: "EXT_disjoint_timer_query_webgl2; disjoint results excluded by the shared profiler" };
  const previous = values["integration-resume"] ? JSON.parse(await readFile(output, "utf8")) : null;
  if (previous) {
    assert.equal(previous.status, "FAIL");
    assert.deepEqual(previous.sizes, evidence.sizes);
    assert.deepEqual(previous.method, evidence.method);
    evidence.resumedPairs = [...(previous.resumedPairs ?? [])];
  }
  const rooms = new Map();
  const checkpoint = () => writeFile(output, JSON.stringify(evidence, null, 2) + "\n");
  for (const [label, origin] of Object.entries(integrationOrigins)) {
    const response = await fetch(origin + manifestUrl);
    assert.equal(response.status, 200, `${label} ART-03 manifest did not load`);
    const actual = Buffer.from(await response.arrayBuffer());
    assert.equal(sha(actual), sha(manifestBytes), `${label} asset manifest differs from the integration input`);
    const assets = await validateAssets(origin, manifest);
    const errors = [];
    const external = new Set();
    const auth = await browserContext(browser, origin, sizes[0].viewport, { errors, external });
    try {
      const id = await signup(auth, origin, "Local Benchmark Audience");
      rooms.set(label, { origin, id, storageState: await auth.storageState(), errors, external });
    } finally {
      await auth.close();
    }
    if (previous) {
      const prior = previous.results[label];
      assert.equal(prior.origin, origin);
      assert.equal(prior.manifestSha256, sha(actual));
      assert.deepEqual(prior.assets, assets);
      evidence.results[label] = prior;
    } else {
      evidence.results[label] = { origin, manifestSha256: sha(actual), assets, real: [], synthetic: [], nativeAuto: [], cold: [], highSplit: [] };
    }
  }
  const requireIrisXe = (description) => assert.match(description, /ANGLE.*Iris.*Xe.*D3D11/i, "Expected Intel Iris Xe through ANGLE D3D11");
  const hasTimerSamples = ({ telemetry }) => {
    assert.ok(telemetry.timerQueryAvailable && telemetry.gpuSubmissionMs?.samples > 0, "No usable GPU timing samples");
    assert.ok(telemetry.cpuRenderCallbackMs?.samples > 0, "No CPU render callback samples");
  };
  function assertNoBrowserErrors() {
    for (const room of rooms.values()) {
      assert.deepEqual(room.errors, []);
      assert.deepEqual([...room.external], []);
    }
  }
  if (stability) {
    await measureStability(browser, { manifest, cameras, rooms, checkpoint, requireIrisXe, hasTimerSamples });
    assertNoBrowserErrors();
    return;
  }
  const bothOrders = (repeat) => repeat % 2 ? variants : variants.toReversed();

  async function coldEntry(label, config, repeat) {
    const fresh = await chromium.launch({ channel: "chrome", headless: !values.headed, args: browserFlags });
    const room = rooms.get(label);
    try {
      const context = await browserContext(fresh, room.origin, config.viewport, room);
      const page = await context.newPage();
      await visit(page, room.origin, manifest, "final");
      await waitReady(page, 1, 45);
      const row = await canvas(page).evaluate((element) => {
        const state = window.venueRenderSnapshot();
        const gl = element.getContext("webgl2");
        const adapter = gl.getExtension("WEBGL_debug_renderer_info");
        return { ...window.worldProfile.entry(), gpu: gl.getParameter(adapter?.UNMASKED_RENDERER_WEBGL ?? gl.RENDERER),
          quality: state.quality, stage: state.stage, shaderWarmupMs: state.shaderWarmupMs, startup: state.startup,
          atlas: state.lightmap, resolution: state.renderResolution, glError: gl.getError() };
      });
      requireIrisXe(row.gpu);
      assert.deepEqual(row.firstBuffer, config.buffer);
      assert.equal(row.quality, "auto");
      assert.equal(row.stage.preset, "STANDBY");
      assert.equal(row.glError, 0);
      assert.ok(row.navigationToFirstSceneFrameMs > 0 && row.firstIntervalsMs.length === 45);
      evidence.results[label].cold.push({ config, repeat, chrome: fresh.version(), ...row });
      await checkpoint();
      console.log(label, "cold", config.buffer.join("x"), repeat, row.navigationToFirstSceneFrameMs, row.firstIntervalsMs[0]);
    } finally {
      await fresh.close();
    }
  }

  async function warmTrial(label, config, repeat) {
    const room = rooms.get(label);
    const target = evidence.results[label];
    const synthetic = { id: room.id, guests: [] };
    const context = await browserContext(browser, room.origin, config.viewport, { ...room, synthetic });
    try {
      const page = await context.newPage();
      await visit(page, room.origin, manifest, "final");
      await waitReady(page, 0, 3);
      async function setup(quality, scale) {
        await selectQuality(page, quality);
        await page.evaluate(({ scene, scale }) => {
          const { camera, preset, pattern, seconds } = scene;
          window.setVenueRenderScale(scale);
          window.setVenueCameraPreview(camera.position, camera.target, camera.fov);
          window.setVenueStagePreview(preset, pattern, seconds);
          window.setVenueEnvironmentPreview(0.8);
          window.setVenueRenderReview(null);
        }, { scene: scenes[quality], scale });
        await pause(3200);
      }
      async function timed(count, quality, buffer, intervals) {
        const state = await snapshot(page);
        const { preset, pattern, seconds, camera } = scenes[quality];
        assert.equal(state.stage.preset, preset);
        assert.equal(state.stage.pattern, pattern);
        assert.equal(state.stage.elapsedSeconds, seconds);
        assert.equal(state.lightmap?.atlasMode, "LDR");
        const timing = await measure(page, count, buffer, quality, intervals);
        requireIrisXe(timing.gpu);
        hasTimerSamples(timing);
        return { ...timing, repeat, quality, count, requestedCamera: camera.id, stage: { preset, pattern, seconds },
          nominalBuffer: config.buffer, atlas: state.lightmap, reduced: state.stage.reduced };
      }
      target.chrome = browser.version();
      for (const quality of repeat % 2 ? qualities : qualities.toReversed()) {
        await setup(quality, 0.65);
        for (const count of repeat % 2 ? populations : populations.toReversed()) {
          synthetic.guests = crowdGuests(synthetic.id, count);
          await waitReady(page, count);
          const row = await timed(count, quality, config.buffer);
          target.synthetic.push(row);
          console.log(label, config.buffer.join("x"), quality, count, repeat, row.fps, "GPU", row.telemetry.gpuSubmissionMs.median);
        }
        await checkpoint();
      }
      await setup("high", 0.65);
      synthetic.guests = [];
      await waitReady(page, 0, 2);
      await page.evaluate(() => window.setVenueRenderReview({ freezeAnimations: true }));
      synthetic.guests = crowdGuests(synthetic.id, 50);
      await waitReady(page, 50);
      for (const avatars of repeat % 2 ? [true, false] : [false, true]) {
        await page.evaluate((avatars) => window.setVenueRenderReview({ freezeAnimations: true, avatars }), avatars);
        await waitReady(page, 50);
        target.highSplit.push({ avatars, ...await timed(50, "high", config.buffer) });
      }
      if (repeat === 1) {
        await setup("auto", null);
        await waitReady(page, 50);
        target.nativeAuto.push(await timed(50, "auto", null, 360));
      }
      await checkpoint();
    } finally {
      await context.close();
    }
  }

  for (const config of sizes) {
    for (let repeat = 1; repeat <= repeats; repeat++) {
      if (previous) {
        const matches = (row) => row.nominalBuffer[0] === config.buffer[0] && row.repeat === repeat;
        const expected = { synthetic: qualities.length * populations.length, highSplit: 2, nativeAuto: repeat === 1 ? 1 : 0 };
        const complete = variants.every((label) => Object.entries(expected).every(([key, size]) =>
          evidence.results[label][key].filter(matches).length === size));
        if (complete) continue;
        const discarded = {};
        for (const label of variants) {
          const stats = evidence.results[label];
          discarded[label] = Object.fromEntries(Object.keys(expected).map((key) => [key, stats[key].filter(matches).length]));
          for (const key of Object.keys(expected)) stats[key] = stats[key].filter((row) => !matches(row));
        }
        evidence.resumedPairs.push({ buffer: config.buffer, repeat, reason: previous.failure, discarded });
        await checkpoint();
      }
      for (const label of bothOrders(repeat)) {
        if (!values["integration-warm-only"]) await coldEntry(label, config, repeat);
        if (!values["integration-fresh-only"]) await warmTrial(label, config, repeat);
      }
    }
  }
  const [baseline, candidate] = variants.map((label) => evidence.results[label]);
  const comparable = ({ repeat, quality, count, drawingBuffer, requestedCamera, stage, actorTiers, reduced, gpu, avatars }) =>
    ({ repeat, quality, count, drawingBuffer, requestedCamera, stage, actorTiers, reduced, gpu, avatars });
  for (const range of ["synthetic", "highSplit"]) {
    assert.deepEqual(candidate[range].map(comparable), baseline[range].map(comparable), `Mismatched A/B fixture: ${range}`);
  }
  assert.deepEqual(candidate.cold.map(({ gpu, firstBuffer }) => [gpu, firstBuffer]), baseline.cold.map(({ gpu, firstBuffer }) => [gpu, firstBuffer]));
  const median = (series) => nearestRank(series, .5);
  function performance(rows) {
    return { runs: rows.length, fps: median(rows.map(({ fps }) => fps)),
      p95FrameMs: median(rows.map(({ frameP95Ms }) => frameP95Ms)), drawCalls: median(rows.map(({ drawCalls }) => drawCalls)),
      triangles: median(rows.map(({ triangles }) => triangles)),
      p50CpuMs: median(rows.map(({ telemetry }) => telemetry.cpuRenderCallbackMs.median)),
      p50GpuMs: median(rows.map(({ telemetry }) => telemetry.gpuSubmissionMs.median)),
      textureEstimatedBytes: median(rows.map(({ telemetry }) => telemetry.textureStorage.estimatedBytes)) };
  }
  evidence.pairs = [];
  for (const { buffer } of sizes) for (const quality of qualities) for (const count of populations) {
    const matches = (row) => row.nominalBuffer[0] === buffer[0] && row.quality === quality && row.count === count;
    const before = baseline.synthetic.filter(matches);
    if (!before.length) continue;
    evidence.pairs.push({ buffer, quality, count, gateF: performance(before), integrated: performance(candidate.synthetic.filter(matches)) });
  }
  function highCost(rows) {
    const shown = rows.filter(({ avatars }) => avatars);
    const hidden = rows.filter(({ avatars }) => !avatars);
    const baselineCost = performance(hidden);
    const visibleCost = performance(shown);
    const deltas = shown.map((withAvatar) => {
      const withoutAvatar = hidden.find(({ repeat }) => repeat === withAvatar.repeat);
      return { gpuMs: withAvatar.telemetry.gpuSubmissionMs.median - withoutAvatar.telemetry.gpuSubmissionMs.median,
        cpuMs: withAvatar.telemetry.cpuRenderCallbackMs.median - withoutAvatar.telemetry.cpuRenderCallbackMs.median,
        drawCalls: withAvatar.drawCalls - withoutAvatar.drawCalls, triangles: withAvatar.triangles - withoutAvatar.triangles };
    });
    return { shown: visibleCost, hidden: baselineCost,
      medianIncremental: Object.fromEntries(Object.keys(deltas[0]).map((key) => [key, median(deltas.map((row) => row[key]))])) };
  }
  function coldCost(rows) {
    return { runs: rows.length, navigationToFirstSceneMs: median(rows.map((row) => row.navigationToFirstSceneFrameMs)),
      firstRenderedIntervalMs: median(rows.map((row) => row.firstIntervalsMs[0])),
      initialFrameP95Ms: median(rows.map((row) => row.frameIntervalMs.p95)),
      shaderWarmupMs: median(rows.map((row) => row.shaderWarmupMs)),
      worldTransferBytes: median(rows.map((row) => row.resources.filter(({ world }) => world).reduce((sum, asset) => sum + asset.transferBytes, 0))) };
  }
  evidence.highCost = baseline.highSplit.length ? sizes.map(({ buffer }) => ({ buffer,
    gateF: highCost(baseline.highSplit.filter((row) => row.nominalBuffer[0] === buffer[0])),
    integrated: highCost(candidate.highSplit.filter((row) => row.nominalBuffer[0] === buffer[0])) })) : [];
  evidence.coldCost = baseline.cold.length ? sizes.map(({ buffer }) => ({ buffer,
    gateF: coldCost(baseline.cold.filter((row) => row.config.buffer[0] === buffer[0])),
    integrated: coldCost(candidate.cold.filter((row) => row.config.buffer[0] === buffer[0])) })) : [];
  assertNoBrowserErrors();
}

let failure;
let server;
const browsers = [];
try {
  if (integration) await mkdir(dirname(output), { recursive: true });
  const builds = pilotOrigin || integration ? [] : await prepareBuilds();
  async function launchBrowsers() {
    for (const channel of values["warm-50-only"] || values["world-render-core"] || integration ? ["chrome"] : ["chrome", "msedge"]) {
      browsers.push(await chromium.launch({ channel, headless: !values.headed, args: browserFlags }));
    }
  }
  await launchBrowsers();
  if (pilotOrigin) await measurePilot(browsers);
  if (integration) await measureIntegration(browsers[0]);
  for (const [label, build] of builds) {
    server = launchNode(build.app, [build.buildNext, "start", "--hostname", "127.0.0.1", "--port", new URL(build.origin).port], build.env);
    const deadline = Date.now() + 30_000;
    const identityUrl = build.origin + "/api/venue/identity";
    let online = false;
    while (!online && server.child.exitCode === null && Date.now() < deadline) {
      online = await fetch(identityUrl, { signal: AbortSignal.timeout(2000) }).then((response) => response.ok, () => false);
      if (!online) await pause(200);
    }
    assert.ok(online, "The isolated production Next.js app did not start.");
    assert.equal((await fetch(build.origin + "/api/venue/world")).status, 401);
    for (const variant of variants.filter((item) => polish ? item === label : (item === "final") === (label === "final"))) {
      const manifest = variant === "art03" ? build.artManifest : build.manifest;
      const errors = [];
      const external = new Set();
      const options = { manifest: variant === "art03" ? manifest : undefined, errors, external };
      const directManifest = await (await fetch(build.origin + "/world/manifest.json")).json();
      assert.deepEqual(directManifest, build.native ?? build.manifest);
      if (variant === "final" || polish) {
        const artManifest = await (await fetch(build.origin + "/world/art-03/manifest.json")).json();
        assert.deepEqual(artManifest, manifest);
      }
      const assets = await validateAssets(build.origin, manifest);
      const sceneSource = await readFile(join(build.app, "src/venue/preview-scene.ts"));
      const result = evidence.results[variant] = { manifest, assets, sceneSourceSha256: sha(sceneSource), real: [], synthetic: [] };
      for (const config of values["entry-only"] ? sizes.slice(0, 1) : values["warm-50-only"] || values["functional-only"] ? sizes.slice(1) : sizes) {
        if (values["warm-50-only"]) {
          result.synthetic.push(await syntheticTrial(browsers[0], build, variant, manifest, config, options));
          continue;
        }
        // Finish crowd timing before the audio regression creates a live showcase.
        const syntheticFirst = !values["functional-only"] && (variant === "final" || polish) && config.buffer[0] === 936;
        if (syntheticFirst) {
          result.synthetic.push(await syntheticTrial(browsers[0], build, variant, manifest, config, options));
        }
        const authenticated = await authenticatedTrial(browsers, build, variant, manifest, config, options);
        result.real.push(authenticated);
        console.log(variant, "authenticated", config.buffer.join("x"),
          authenticated.timings.map((rows) => rows.map(({ fps }) => fps)));
        if (!syntheticFirst && !values["entry-only"] && !values["functional-only"]) {
          result.synthetic.push(await syntheticTrial(browsers[0], build, variant, manifest, config, options));
        }
        await writeFile(output, JSON.stringify(evidence, null, 2) + "\n");
      }
      assert.deepEqual(errors, []);
      assert.deepEqual([...external], []);
    }
    await stop(server);
    server = undefined;
    if ((values["entry-only"] || values["warm-50-only"]) && label !== Array.from(builds.keys()).at(-1)) {
      await Promise.all(browsers.splice(0).map((browser) => browser.close()));
      await launchBrowsers();
    }
  }

  function fixtureCameras(result) {
    return [
      ...result.real.flatMap(({ timings }) => timings.flat().map(({ camera }) => camera)),
      ...result.synthetic.flatMap(({ conditions }) => conditions.map(({ camera }) => camera)),
    ];
  }
  const first = evidence.results[variants[0]];
  for (const variant of polish || integration ? [] : variants.slice(1)) {
    assert.deepEqual(fixtureCameras(evidence.results[variant]), fixtureCameras(first), "A/B camera fixtures must match.");
  }
  const finalRegressions = (evidence.results["polish-candidate"] ?? evidence.results.final)?.real.at(-1)?.regressions;
  if (finalRegressions) {
    assert.equal(finalRegressions.remoteMovementError, undefined, finalRegressions.remoteMovementError);
    assert.equal(finalRegressions.chat?.error, undefined, finalRegressions.chat?.error);
    assert.equal(finalRegressions.music?.error, undefined, finalRegressions.music?.error);
    assert.equal(finalRegressions.traversal?.error, undefined, finalRegressions.traversal?.error);
  }
  evidence.status = "PASS";
} catch (error) {
  failure = error;
  evidence.failure = error.message;
} finally {
  for (const browser of browsers) await browser.close();
  if (server) await stop(server);
  await writeFile(output, JSON.stringify(evidence, null, 2) + "\n");
  if (scratch) {
    assert.ok((await realpath(scratch)).startsWith(join(tmpParent, "kc-world-venue-ab-")));
    if (!values["keep-build"] && !values["reuse-build"]) await rm(scratch, { recursive: true, force: true });
  }
}
if (failure) throw failure;
