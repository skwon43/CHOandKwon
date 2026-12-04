import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { mkdir, readFile, writeFile } from "node:fs/promises";
import os from "node:os";
import { basename, dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { parseArgs } from "node:util";
import { chromium } from "playwright";
import sharp from "sharp";

const here = dirname(fileURLToPath(import.meta.url));
const { positionals, values } = parseArgs({
  allowPositionals: true,
  options: { only: { type: "string" } },
});
assert.ok([undefined, "diagnostics", "versions", "captures", "comparison"].includes(values.only));
const base = new URL(positionals[0] ?? "http://127.0.0.1:4312/");
assert.equal(base.hostname, "127.0.0.1");
assert.equal(base.protocol, "http:");
const viewport = { width: 1440, height: 960 };
const fixedViewport = { width: 1856, height: 960 };
const canvasSize = [1164, 889];
const fixedCanvasSize = [1580, 889];
const webFlags = ["--disable-background-networking", "--enable-unsafe-swiftshader"];
const versions = ["blockout", "art", "art2"];
const densities = [0, 5, 15, 30, 50];
const targetFactors = [
  "no-punctual", "one-shadow", "more-triangles", "merged-meshes", "no-normal-maps",
  "small-textures", "cheap-materials", "freeze-animation", "no-skinning", "lower-resolution",
  "no-haze", "no-environment",
];
const factorReplications = 2;
const evidencePath = join(here, "interior-browser-evidence.json");
const rounded = (value) => Number(value.toFixed(3));
const norm = (a, b) => Math.hypot(...a.map((value, index) => value - b[index]));
const fileHash = (bytes) => createHash("sha256").update(bytes).digest("hex");

function auditFile(bytes) {
  assert.equal(bytes.subarray(0, 4).toString(), "glTF");
  assert.equal(bytes.readUInt32LE(4), 2);
  assert.equal(bytes.readUInt32LE(8), bytes.length);
  const gltf = JSON.parse(bytes.subarray(20, 20 + bytes.readUInt32LE(12)));
  const imageSlots = new Map();
  for (const image of gltf.images ?? []) {
    if (image.bufferView !== undefined) {
      imageSlots.set(image.bufferView, gltf.bufferViews[image.bufferView].byteLength);
    } else {
      assert.ok(image.uri?.startsWith("data:"), `Non-embedded image ${image.name ?? ""}`);
      imageSlots.set(image.uri, Buffer.from(image.uri.slice(image.uri.indexOf(",") + 1), "base64").length);
    }
  }
  const lights = gltf.extensions?.KHR_lights_punctual?.lights ?? [];
  const cameras = Object.fromEntries(gltf.nodes.filter((node) => node.camera !== undefined).map((node) => [
    node.name,
    { translation: node.translation, rotation: node.rotation, projection: gltf.cameras[node.camera] },
  ]));
  return {
    bytes: bytes.length,
    sha256: fileHash(bytes),
    embeddedImages: (gltf.images ?? []).length,
    encodedTextureBytes: [...imageSlots.values()].reduce((sum, size) => sum + size, 0),
    exportedMeshDefinitions: gltf.meshes.length,
    exportedPunctualLights: lights.length,
    markers: gltf.nodes.filter((node) => node.extras?.marker_id).length,
    colliders: gltf.nodes.filter((node) => node.name?.startsWith("Collider_")).length,
    walks: gltf.nodes.filter((node) => node.extras?.walk_surface_id).length,
    furnitureLinks: gltf.nodes.filter((node) => node.extras?.related_collision_id).map((node) => ({
      node: node.name, collider: node.extras.related_collision_id,
    })),
    cameras,
  };
}

function explainSharedContract(report) {
  const models = report.densities?.[0]?.models;
  if (!models) return;
  const baseline = report.assets[models.blockout.builtModel.source];
  assert.ok(baseline);
  for (const variant of ["art", "art2"]) {
    const current = report.assets[models[variant].builtModel.source];
    assert.ok(current);
    for (const key of ["markers", "colliders", "walks"]) assert.equal(current[key], baseline[key], `${variant} ${key} changed.`);
    for (const ref of ["REF-01", "REF-02", "REF-03", "REF-04", "REF-05"]) {
      const before = baseline.cameras[ref];
      const after = current.cameras[ref];
      assert.ok(before && after);
      assert.ok(norm(before.translation, after.translation) < 0.001, `${variant} changed ${ref} position.`);
      const rotationMatch = Math.min(norm(before.rotation, after.rotation), norm(before.rotation, after.rotation.map((value) => -value)));
      assert.ok(rotationMatch < 0.001, `${variant} changed ${ref} rotation.`);
      const { type } = before.projection;
      assert.equal(after.projection.type, type);
      for (const [key, value] of Object.entries(before.projection[type])) {
        assert.ok(Math.abs(value - after.projection[type][key]) < 0.001, `${variant} changed ${ref} ${key}.`);
      }
    }
  }
  report.sharedContract = { markers: baseline.markers, walkSurfaces: baseline.walks, colliders: baseline.colliders, sharedCameras: 5 };
}

function samplePercentile(values, ratio) {
  if (!values.length) return null;
  const sorted = [...values].sort((a, b) => a - b);
  return rounded(sorted[Math.ceil(sorted.length * ratio) - 1]);
}

function signalMetrics(observation) {
  const { stamps, cpuRender, cpuUpdate, calls, triangles } = observation;
  const intervals = stamps.slice(1).map((stamp, index) => stamp - stamps[index]);
  const elapsed = stamps.at(-1) - stamps[0];
  assert.ok(elapsed > 0 && intervals.length >= 3);
  return {
    frames: intervals.length, durationMs: rounded(elapsed), fps: rounded(1000 * intervals.length / elapsed),
    frameMs: { p50: samplePercentile(intervals, 0.50), p95: samplePercentile(intervals, 0.95) },
    cpuSubmitMs: { p50: samplePercentile(cpuRender, 0.50), p95: samplePercentile(cpuRender, 0.95) },
    cpuUpdateMs: { p50: samplePercentile(cpuUpdate, 0.50), p95: samplePercentile(cpuUpdate, 0.95) },
    drawCalls: { min: Math.min(...calls), max: Math.max(...calls) },
    triangles: { min: Math.min(...triangles), max: Math.max(...triangles) },
    samples: {
      frameMs: intervals.map(rounded), cpuSubmitMs: cpuRender.map(rounded), cpuUpdateMs: cpuUpdate.map(rounded),
      drawCalls: calls, triangles,
    },
  };
}

const state = (page) => page.evaluate(() => window.worldStudioSnapshot());
const select = (page, selector, value) => page.getByTestId(selector).selectOption(String(value));

async function loaded(page) {
  try {
    await page.waitForFunction(() => window.worldStudioSnapshot?.().model.ready, null, { timeout: 20_000 });
  } catch (cause) {
    throw new Error(`Studio did not load: ${await page.getByTestId("status").textContent()}`, { cause });
  }
}

async function choose(page, version) {
  const previous = (await state(page)).model;
  if (previous.version === version) return previous;
  await select(page, "model-version", version);
  try {
    await page.waitForFunction(({ version, loadRevision }) => {
      const model = window.worldStudioSnapshot().model;
      return model.version === version && model.ready && model.loadRevision > loadRevision;
    }, { version, loadRevision: previous.loadRevision }, { timeout: 24_000 });
  } catch (cause) {
    throw new Error(`Studio could not load ${version}: ${await page.getByTestId("status").textContent()}`, { cause });
  }
  return (await state(page)).model;
}

async function frames(page, count) {
  const before = (await state(page)).render.frame;
  await page.waitForFunction((end) => window.worldStudioSnapshot().render.frame >= end, before + count, { timeout: 40_000 });
}

async function observe(page, id, crowd = 0) {
  await page.getByTestId("reset").click();
  await select(page, "view-mode", "observer");
  await select(page, "observer-camera", id);
  await select(page, "crowd", 0);
  if (crowd > 0) await select(page, "crowd", crowd);
  const snapshot = await state(page);
  assert.equal(snapshot.camera.selected, id);
  assert.equal(snapshot.crowd.count, crowd);
  assert.equal(snapshot.proxies.visible, false);
}

async function measure(page, proposedIntervals) {
  return signalMetrics(await page.evaluate((intervalLimit) => new Promise((resolve) => {
    const stamps = [];
    const cpuRender = [];
    const cpuUpdate = [];
    const calls = [];
    const triangles = [];
    function sample(stamp) {
      const render = window.worldStudioSnapshot().render;
      stamps.push(stamp);
      cpuRender.push(render.cpuMs);
      if (Number.isFinite(render.cpuUpdateMs)) cpuUpdate.push(render.cpuUpdateMs);
      calls.push(render.calls);
      triangles.push(render.triangles);
      if (stamps.length > intervalLimit || stamp - stamps[0] >= 6000) resolve({ stamps, cpuRender, cpuUpdate, calls, triangles });
      else requestAnimationFrame(sample);
    }
    requestAnimationFrame(sample);
  }), proposedIntervals));
}

async function densityRun(page) {
  const result = [];
  for (const [index, crowd] of densities.entries()) {
    const offset = index % versions.length;
    const order = versions.slice(offset).concat(versions.slice(0, offset));
    const models = {};
    for (const version of order) {
      await choose(page, version);
      await observe(page, "REF-01", crowd);
      await frames(page, 45);
      const current = await state(page);
      assert.deepEqual(current.environment.drawingBuffer, canvasSize);
      assert.equal(current.environment.devicePixelRatio, 1);
      assert.equal(current.crowd.animated, crowd);
      assert.equal(current.crowd.inView, crowd);
      models[version] = { builtModel: current.model, camera: current.camera.position, population: current.crowd, performance: await measure(page, 120) };
    }
    for (const model of Object.values(models)) {
      assert.ok(norm(model.camera, models[order[0]].camera) < 0.001);
    }
    result.push({ crowd, order, models });
    console.log(`Measured REF-01, audience ${crowd}.`);
  }
  return result;
}

function diagnosticFactor(reading) {
  return reading.active ?? reading.factor;
}

async function diagnostic(page, factor) {
  await page.evaluate(async (chosen) => {
    await window.worldStudioDiagnostics.apply(chosen);
  }, factor);
  await frames(page, 32);
  const configuration = await page.evaluate(() => window.worldStudioDiagnostics.read());
  assert.equal(diagnosticFactor(configuration), factor);
  assert.equal(configuration.shadows, factor === "one-shadow");
  assert.equal(configuration.postProcessingPasses, 0);
  const before = await state(page);
  assert.equal(before.model.version, "art");
  assert.equal(before.crowd.count, 50);
  assert.equal(before.camera.selected, "REF-01");
  const size = before.environment.drawingBuffer;
  if (factor === "lower-resolution") {
    assert.ok(size[0] < canvasSize[0] && size[1] < canvasSize[1]);
  } else {
    assert.deepEqual(size, canvasSize);
  }
  const performance = await measure(page, 90);
  if (factor === "freeze-animation") {
    const after = await state(page);
    assert.ok(Math.abs(before.player.animation.time - after.player.animation.time) < 0.01, "Frozen animation mixer still advanced.");
  }
  return { factor, configuration, drawingBuffer: size, performance };
}

function changes(before, candidate, after) {
  const mean = (a, b) => (a + b) / 2;
  const calc = (extract) => rounded(extract(candidate) - mean(extract(before), extract(after)));
  const a = before.cpuUpdateMs.p95;
  const b = candidate.cpuUpdateMs.p95;
  const c = after.cpuUpdateMs.p95;
  return {
    fps: calc((performance) => performance.fps),
    p95FrameMs: calc((performance) => performance.frameMs.p95),
    p95CpuSubmitMs: calc((performance) => performance.cpuSubmitMs.p95),
    p95CpuUpdateMs: a === null || b === null || c === null ? null : rounded(b - mean(a, c)),
    drawCalls: calc((performance) => performance.drawCalls.max),
    triangles: calc((performance) => performance.triangles.max),
  };
}

function checkDiagnosticEffect(factor, baseline, test) {
  const before = baseline.performance;
  const after = test.performance;
  if (factor === "merged-meshes") {
    assert.ok(after.drawCalls.max < before.drawCalls.max, `${factor} must lower actual draw calls.`);
  }
  if (factor === "merged-meshes" || factor === "no-skinning") {
    assert.equal(after.triangles.max, before.triangles.max, `${factor} must preserve rendered triangle workload.`);
  }
  if (factor === "more-triangles") {
    assert.equal(after.drawCalls.max, before.drawCalls.max, "Triangle stress must preserve actual draw count.");
    assert.ok(after.triangles.max > before.triangles.max, "Triangle stress must increase rendered triangles.");
  }
}

async function profileFactors(page) {
  await choose(page, "art");
  await observe(page, "REF-01", 50);
  const firstRead = await page.evaluate(() => window.worldStudioDiagnostics?.read());
  assert.ok(firstRead, "Studio diagnostic hooks are required for ART-01 A/B.");
  const available = firstRead.available ?? firstRead.factors;
  assert.ok(Array.isArray(available), "The diagnostic hook must publish its supported factors.");
  const optional = ["no-environment"];
  const required = targetFactors.filter((factor) => !optional.includes(factor));
  const missing = required.filter((factor) => !available.includes(factor));
  assert.deepEqual(missing, [], "Required diagnostic factors are absent.");
  const activeFactors = targetFactors.filter((factor) => available.includes(factor));
  const baselines = [await diagnostic(page, "baseline")];
  const candidates = [];
  const rounds = [activeFactors, [...activeFactors].reverse()];
  try {
    for (const [repeat, order] of rounds.entries()) {
      for (const factor of order) {
        const pre = baselines.at(-1);
        const test = await diagnostic(page, factor);
        const post = await diagnostic(page, "baseline");
        checkDiagnosticEffect(factor, pre, test);
        baselines.push(post);
        candidates.push({
          repeat: repeat + 1,
          factor,
          before: baselines.length - 2,
          after: baselines.length - 1,
          test,
          changeAgainstNeighborBaselines: changes(pre.performance, test.performance, post.performance),
        });
        console.log(`Measured ${factor}, repetition ${repeat + 1} of ${factorReplications}.`);
      }
    }
  } finally {
    await page.evaluate(() => window.worldStudioDiagnostics.apply("baseline"));
  }
  return {
    version: "art", crowd: 50, camera: "REF-01",
    protocol: "Two repetitions in forward then reverse factor order, each bracketed by independent baseline samples",
    baselines, candidates,
    notRun: optional.filter((factor) => !available.includes(factor)).map((factor) => ({ factor, status: "NOT_AVAILABLE" })),
  };
}

async function focusFollow(page) {
  await page.getByTestId("reset").click();
  await select(page, "crowd", 0);
  await page.getByTestId("studio-canvas").click();
}

async function turnView(page, pixels) {
  const canvas = await page.getByTestId("studio-canvas").boundingBox();
  assert.ok(canvas);
  const x = canvas.x + canvas.width / 2;
  const y = canvas.y + canvas.height / 2;
  await page.mouse.move(x, y);
  await page.mouse.down();
  try {
    await page.mouse.move(x + pixels, y, { steps: 10 });
  } finally {
    await page.mouse.up();
  }
  await frames(page, 25);
}

async function stepTo(page, axis, target, tolerance = 0.065) {
  const current = (await state(page)).player.position[axis];
  if (Math.abs(current - target) < tolerance) return;
  const positive = target > current;
  const key = [["KeyA", "KeyD"], ["KeyS", "KeyW"]][axis][Number(positive)];
  await page.keyboard.down(key);
  try {
    await page.waitForFunction(({ axis, target, positive, tolerance }) => {
      const coordinate = window.worldStudioSnapshot().player.position[axis];
      return positive ? coordinate >= target - tolerance : coordinate <= target + tolerance;
    }, { axis, target, positive, tolerance }, { timeout: 8500 });
  } catch (cause) {
    throw new Error(`${key} toward ${target} stopped at ${JSON.stringify((await state(page)).player)}`, { cause });
  } finally {
    await page.keyboard.up(key);
  }
}

async function collision(page, key, id) {
  await page.keyboard.down(key);
  try {
    await page.waitForFunction((collider) => window.worldStudioSnapshot().player.lastCollision === collider, id, { timeout: 4500 });
    const at = (await state(page)).player.position;
    await frames(page, 8);
    const stopped = (await state(page)).player;
    assert.equal(stopped.lastCollision, id);
    assert.ok(norm(stopped.position, at) < 0.12);
    return { collider: id, position: stopped.position };
  } finally {
    await page.keyboard.up(key);
  }
}

async function take(page, directory, name, expectedSize) {
  const bytes = await page.getByTestId("studio-canvas").screenshot();
  const dims = await sharp(bytes).metadata();
  assert.deepEqual([dims.width, dims.height], expectedSize);
  assert.ok(bytes.length > 13_000);
  const model = await state(page);
  const file = `${name}.png`;
  await writeFile(join(directory, file), bytes);
  return {
    file: `screenshots/${file}`, width: dims.width, height: dims.height, sha256: fileHash(bytes),
    mode: model.mode, camera: model.camera, actor: model.player.position,
  };
}

async function captureArt2(page, fit) {
  const builtModel = await choose(page, "art2");
  assert.ok(builtModel.instanced?.batches > 0 && builtModel.instanced.sourceMeshes > builtModel.instanced.batches);
  const directory = join(here, "screenshots");
  await mkdir(directory, { recursive: true });
  await page.setViewportSize(fixedViewport);
  const shots = {};
  for (const [preset, label] of [
    ["AR2-Lounge", "lounge"], ["AR2-Bar", "bar"], ["AR2-Terraces", "terraces"], ["REF-05", "entry"], ["REF-04", "ref-04"],
  ]) {
    await observe(page, preset);
    // Move the avatar aside for the doorway composition.
    if (preset === "REF-05") {
      await focusFollow(page);
      await stepTo(page, 1, -11.7);
      await stepTo(page, 0, -5.2);
      await select(page, "view-mode", "observer");
      await select(page, "observer-camera", preset);
    }
    await frames(page, 30);
    shots[label] = await take(page, directory, `art2-${label}`, fixedCanvasSize);
    assert.equal(shots[label].camera.selected, preset);
  }
  await page.setViewportSize(viewport);
  if (!fit) return { builtModel, shots };
  await focusFollow(page);
  const entrance = (await state(page)).player.position;
  assert.ok(norm(entrance, [0, -14.75, 0]) < 0.1);
  await stepTo(page, 1, -13.15, 0.03);
  const portal = await collision(page, "KeyA", "PortalWest");
  await focusFollow(page);
  await stepTo(page, 1, -11.7);
  await stepTo(page, 0, -5.1);
  await stepTo(page, 1, -12.2);
  const frontLounge = (await state(page)).player;
  await turnView(page, 350);
  shots["lounge-fit"] = await take(page, directory, "art2-lounge-fit", canvasSize);
  await focusFollow(page);
  await stepTo(page, 1, -11.7);
  await stepTo(page, 0, 8.6);
  await stepTo(page, 1, -13.53);
  const barStool = await collision(page, "KeyD", "BarStool2");
  await turnView(page, -262);
  shots["bar-fit"] = await take(page, directory, "art2-bar-fit", canvasSize);
  await focusFollow(page);
  await stepTo(page, 1, -11.7);
  await stepTo(page, 0, -9);
  await stepTo(page, 1, -8);
  const ramp = (await state(page)).player;
  assert.equal(ramp.surface, "WestRamp");
  await stepTo(page, 1, -4.55);
  const terrace = (await state(page)).player;
  assert.equal(terrace.surface, "WestDeck");
  assert.ok(Math.abs(terrace.position[2] - 0.45) < 0.025);
  await turnView(page, 262);
  shots["terrace-fit"] = await take(page, directory, "art2-terrace-fit", canvasSize);
  await focusFollow(page);
  await stepTo(page, 1, 5.45);
  const audienceStage = await collision(page, "KeyW", "StageAudienceBoundary");
  await select(page, "role", "performer");
  await focusFollow(page);
  await stepTo(page, 1, 5.35);
  await stepTo(page, 0, 5.65);
  await stepTo(page, 1, 9.05);
  const venueStage = (await state(page)).player;
  assert.equal(venueStage.surface, "Stage");
  assert.ok(Math.abs(venueStage.position[2] - 0.75) < 0.027);
  return { builtModel, shots, entrance, portal, frontLounge, barStool, ramp, terrace, audienceStage, venueStage };
}

async function captureRef04Comparison(page, art2Shot) {
  assert.equal(art2Shot.mode, "observer");
  assert.equal(art2Shot.camera.selected, "REF-04");
  assert.equal(fileHash(await readFile(join(here, art2Shot.file))), art2Shot.sha256);
  const directory = join(here, "screenshots");
  const shots = { art2: art2Shot };
  await page.setViewportSize(fixedViewport);
  for (const [variant, filename] of [["blockout", "blockout-ref-04"], ["art", "art1-ref-04"]]) {
    await choose(page, variant);
    await observe(page, "REF-04");
    await frames(page, 30);
    const shot = await take(page, directory, filename, fixedCanvasSize);
    assert.equal(shot.mode, art2Shot.mode);
    assert.equal(shot.camera.selected, art2Shot.camera.selected);
    assert.ok(norm(shot.camera.position, art2Shot.camera.position) < 0.001);
    assert.ok(norm(shot.actor, art2Shot.actor) < 0.001);
    shots[variant] = shot;
  }
  return { viewport: fixedViewport, drawingBuffer: fixedCanvasSize, crowd: 0, shots };
}

const browser = await chromium.launch({ channel: "chrome", headless: true, args: webFlags });
try {
  const context = await browser.newContext({ viewport, deviceScaleFactor: 1, serviceWorkers: "block" });
  const blocked = [];
  await context.route("**/*", (route) => {
    const url = new URL(route.request().url());
    if (url.origin === base.origin && !url.pathname.startsWith("/api")) return route.continue();
    blocked.push(url.href);
    return route.abort();
  });
  const page = await context.newPage();
  const browserErrors = [];
  const downloads = [];
  page.on("pageerror", (error) => browserErrors.push(error.message));
  page.on("response", (response) => {
    const path = new URL(response.url()).pathname;
    if (!response.ok() || !path.endsWith(".glb")) return;
    downloads.push(response.body().then((asset) => ({
      file: basename(path), contentLength: Number(response.headers()["content-length"]),
      ...auditFile(asset),
    })));
  });
  const launch = new URL("/", base);
  if (values.only === undefined || values.only === "diagnostics") launch.searchParams.set("diagnostics", "1");
  if (values.only === "diagnostics") launch.searchParams.set("model", "art");
  await page.goto(launch.href);
  await loaded(page);
  const environment = {
    os: `${os.platform()} ${os.release()} ${os.arch()}`,
    cpu: os.cpus()[0].model, logicalCpus: os.cpus().length,
    memoryGiB: rounded(os.totalmem() / 1024 ** 3), browser: browser.version(), viewport, webFlags,
    ...(await state(page)).environment,
    gpu: await page.getByTestId("studio-canvas").evaluate((canvas) => {
      const gl = canvas.getContext("webgl2");
      const ext = gl.getExtension("WEBGL_debug_renderer_info");
      return ext ? gl.getParameter(ext.UNMASKED_RENDERER_WEBGL) : null;
    }),
  };
  const report = {
    environment,
    method: {
      densityCamera: "REF-01", densityWarmupFrames: 45, diagnosticWarmupFrames: 32,
      densitySampleLimit: 120, diagnosticSampleLimit: 90, maxSecondsPerSample: 6,
      readouts: "requestAnimationFrame cadence, renderer CPU submit, app CPU update, returned draw counts",
    },
  };
  let failure;
  let comparisonReport;
  try {
    if (values.only === undefined || values.only === "versions") {
      report.densities = await densityRun(page);
    }
    if (values.only === undefined || values.only === "diagnostics") {
      report.diagnostics = await profileFactors(page);
    }
    if (values.only === "comparison") {
      comparisonReport = JSON.parse(await readFile(evidencePath, "utf8"));
      assert.equal(comparisonReport.failure, undefined);
      report.ref04Comparison = await captureRef04Comparison(page, comparisonReport.art2.shots["ref-04"]);
    } else if (values.only !== "diagnostics") {
      report.art2 = await captureArt2(page, values.only !== "captures");
    }
    if (values.only === undefined || values.only === "versions") {
      const direct = await context.newPage();
      await direct.goto(new URL("/?model=art2", base).href);
      await loaded(direct);
      report.directLaunch = (await state(direct)).model;
      assert.equal(report.directLaunch.version, "art2");
      assert.equal(await direct.evaluate(() => typeof window.worldStudioDiagnostics), "undefined");
      await direct.close();
    }
    assert.deepEqual(blocked, []);
    assert.deepEqual(browserErrors, []);
  } catch (error) {
    failure = error;
    report.failure = error.message;
  }
  const assets = {};
  for (const asset of await Promise.all(downloads)) {
    assert.equal(asset.bytes, asset.contentLength);
    if (assets[asset.file]) assert.equal(asset.sha256, assets[asset.file].sha256);
    assets[asset.file] = asset;
  }
  report.assets = assets;
  if (!failure) explainSharedContract(report);
  if (values.only === "comparison") {
    if (failure) throw failure;
    for (const asset of Object.values(assets)) assert.equal(asset.sha256, comparisonReport.assets[asset.file].sha256);
    comparisonReport.ref04Comparison = report.ref04Comparison;
    await writeFile(evidencePath, `${JSON.stringify(comparisonReport, null, 2)}\n`);
    console.log("Saved BLOCKOUT and ART01 captures matching accepted ART02 REF-04.");
  } else {
    const output = values.only === "diagnostics" ? join(here, "interior-diagnostics.json")
      : values.only === "captures" ? join(here, "interior-captures.json") : evidencePath;
    await writeFile(output, `${JSON.stringify(report, null, 2)}\n`);
    if (failure) throw failure;
    console.log(`Interior browser evidence saved to ${basename(output)}.`);
  }
} finally {
  await browser.close();
}
