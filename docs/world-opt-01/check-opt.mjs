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
  options: { only: { type: "string" }, resume: { type: "boolean" } },
});
assert.ok([undefined, "matrix", "ab", "gpu", "captures", "preview", "smoke"].includes(values.only));
assert.ok(!values.resume || values.only === "matrix");
const base = new URL(positionals[0] ?? "http://127.0.0.1:4313/");
assert.equal(base.origin, `http://127.0.0.1:${base.port}`);
const viewport = { width: 1440, height: 960 };
const fullBuffer = [1164, 889];
const flags = ["--disable-background-networking", "--enable-unsafe-swiftshader"];
const views = ["follow", "REF-01", "REF-03", "AR2-Lounge", "AR2-Bar"];
const densities = [0, 5, 15, 30, 50];
const repetitions = 3;
const sampleIntervals = 60;
const warmFrames = 18;
const keyConditions = [{ view: "follow", crowd: 30 }, { view: "REF-01", crowd: 50 }];
const settings = [
  { mode: "off", quality: "high" },
  { mode: "bake", quality: "high" },
  { mode: "crowd", quality: "high" },
  { mode: "both", quality: "high" },
  { mode: "both", quality: "balanced" },
  { mode: "both", quality: "low" },
];
const photoNames = { follow: "follow", "REF-01": "ref-01", "REF-03": "ref-03", "AR2-Lounge": "lounge", "AR2-Bar": "bar" };
const rounded = (value) => Number(value.toFixed(3));
const norm = (a, b) => Math.hypot(...a.map((value, index) => value - b[index]));
const sha256 = (buffer) => createHash("sha256").update(buffer).digest("hex");
const snapshot = (page) => page.evaluate(() => window.worldStudioSnapshot());
const select = (page, id, value) => page.locator(`#${id}`).selectOption(String(value));
const outputFile = join(here, values.only ? `opt-${values.only}.json` : "optimization-browser-evidence.json");
const previous = values.resume ? JSON.parse(await readFile(outputFile, "utf8")) : undefined;
if (previous) assert.ok(previous.failure && previous.matrix?.trials.length > 0, "Resume requires an incomplete matrix.");

function rotated(array, offset) {
  return array.slice(offset).concat(array.slice(0, offset));
}

function getGlbInfo(bytes) {
  assert.equal(bytes.subarray(0, 4).toString(), "glTF");
  assert.equal(bytes.readUInt32LE(4), 2);
  assert.equal(bytes.readUInt32LE(8), bytes.length);
  const document = JSON.parse(bytes.subarray(20, 20 + bytes.readUInt32LE(12)));
  const storedImageBytes = new Map();
  for (const image of document.images ?? []) {
    if (image.bufferView !== undefined) {
      storedImageBytes.set(image.bufferView, document.bufferViews[image.bufferView].byteLength);
    } else {
      assert.ok(image.uri?.startsWith("data:"));
      storedImageBytes.set(image.uri, Buffer.from(image.uri.slice(image.uri.indexOf(",") + 1), "base64").length);
    }
  }
  return {
    bytes: bytes.length,
    sha256: sha256(bytes),
    images: document.images?.length ?? 0,
    encodedTextureBytes: [...storedImageBytes.values()].reduce((total, byteCount) => total + byteCount, 0),
    meshes: document.meshes.length,
    exportedLights: document.extensions?.KHR_lights_punctual?.lights.length ?? 0,
    markerCount: document.nodes.filter((node) => node.extras?.marker_id).length,
    colliderCount: document.nodes.filter((node) => node.name?.startsWith("Collider_")).length,
    walkCount: document.nodes.filter((node) => node.extras?.walk_surface_id).length,
  };
}

function percentile(series, ratio) {
  if (!series.length) return null;
  const values = [...series].sort((a, b) => a - b);
  return rounded(values[Math.ceil(values.length * ratio) - 1]);
}

function median(series) {
  const values = series.filter(Number.isFinite).sort((a, b) => a - b);
  if (!values.length) return null;
  const middle = (values.length - 1) / 2;
  return rounded((values[Math.floor(middle)] + values[Math.ceil(middle)]) / 2);
}

function distribution(series) {
  return { p50: percentile(series, 0.5), p95: percentile(series, 0.95) };
}

function maxOrNull(series) {
  return series.length ? Math.max(...series) : null;
}

function pairedGpuTotals(passes) {
  if (passes.main?.length) return passes.main;
  const avatarFrames = new Map((passes.avatars ?? []).map(({ frame, ms }) => [frame, ms]));
  return (passes.world ?? []).flatMap(({ frame, ms }) =>
    avatarFrames.has(frame) ? [{ frame, ms: ms + avatarFrames.get(frame) }] : [],
  );
}

async function measure(page, gpuTiming) {
  const signal = await page.evaluate(({ intervalLimit, gpuTiming }) => new Promise((resolve) => {
    const stamp = [];
    const submit = [];
    const update = [];
    const calls = [];
    const triangles = [];
    const byPass = new Map();
    let initialFrame;
    let gpuSupported = null;
    let disjointObserved = false;
    let lastDisjoint;
    function sample(tick) {
      const { render, gpu } = window.worldStudioSnapshot();
      initialFrame ??= render.frame;
      stamp.push(tick);
      if (Number.isFinite(render.cpuMs)) submit.push(render.cpuMs);
      if (Number.isFinite(render.cpuUpdateMs)) update.push(render.cpuUpdateMs);
      if (Number.isFinite(render.calls)) calls.push(render.calls);
      if (Number.isFinite(render.triangles)) triangles.push(render.triangles);
      if (gpuTiming && gpu) {
        gpuSupported = Boolean(gpu.supported);
        const disjointCount = Number(gpu.disjoint ?? 0);
        if (lastDisjoint !== undefined && disjointCount > lastDisjoint) {
          disjointObserved = true;
          byPass.clear();
        }
        lastDisjoint = disjointCount;
        if (gpu.supported) {
          for (const [name, timing] of Object.entries(gpu.passes ?? {})) {
            if (!timing || !Number.isFinite(timing.frame) || !Number.isFinite(timing.ms) || timing.ms <= 0 || timing.frame < initialFrame) continue;
            if (!byPass.has(name)) byPass.set(name, new Map());
            byPass.get(name).set(timing.frame, timing.ms);
          }
        }
      }
      if (stamp.length > intervalLimit || tick - stamp[0] >= 6000) {
        const passes = Object.fromEntries([...byPass].map(([name, readings]) => [
          name, [...readings].map(([frame, ms]) => ({ frame, ms })),
        ]));
        resolve({ stamp, submit, update, calls, triangles, gpuSupported, disjointObserved, passes });
      } else {
        requestAnimationFrame(sample);
      }
    }
    requestAnimationFrame(sample);
  }), { intervalLimit: sampleIntervals, gpuTiming });
  const frameMs = signal.stamp.slice(1).map((stamp, index) => stamp - signal.stamp[index]);
  const elapsed = signal.stamp.at(-1) - signal.stamp[0];
  assert.ok(frameMs.length >= 3 && elapsed > 0 && maxOrNull(signal.calls) > 0);
  const result = {
    frames: frameMs.length, elapsedMs: rounded(elapsed), fps: rounded(1000 * frameMs.length / elapsed),
    frameMs: distribution(frameMs), cpuSubmitMs: distribution(signal.submit), cpuUpdateMs: distribution(signal.update),
    drawCalls: maxOrNull(signal.calls), triangles: maxOrNull(signal.triangles),
    samples: {
      frameMs: frameMs.map(rounded), cpuSubmitMs: signal.submit.map(rounded), cpuUpdateMs: signal.update.map(rounded),
      drawCalls: signal.calls, triangles: signal.triangles,
    },
  };
  if (gpuTiming) {
    const totals = pairedGpuTotals(signal.passes);
    result.gpu = {
      supported: signal.gpuSupported,
      disjointObserved: signal.disjointObserved,
      status: signal.gpuSupported === false ? "unsupported"
        : totals.length ? "sampled" : "no-valid-total-samples",
      total: { sampleCount: totals.length, ...distribution(totals.map(({ ms }) => ms)), samples: totals },
      passes: Object.fromEntries(Object.entries(signal.passes).map(([name, readings]) => [
        name, { sampleCount: readings.length, ...distribution(readings.map(({ ms }) => ms)), samples: readings },
      ])),
    };
  }
  return result;
}

async function waitFrames(page, count) {
  const frame = (await snapshot(page)).render.frame;
  await page.waitForFunction((end) => window.worldStudioSnapshot().render.frame >= end, frame + count, { timeout: 35_000 });
}

async function checkReady(page) {
  try {
    await page.waitForFunction(() => window.worldStudioSnapshot?.().model.ready, null, { timeout: 24_000 });
  } catch (cause) {
    throw new Error(`Studio did not open: ${await page.getByTestId("status").textContent()}`, { cause });
  }
}

async function openModel(page, version) {
  const current = (await snapshot(page)).model;
  if (current.version === version) return;
  await select(page, "model-version", version);
  try {
    await page.waitForFunction(({ version, revision }) => {
      const model = window.worldStudioSnapshot().model;
      return model.version === version && model.ready && model.loadRevision > revision;
    }, { version, revision: current.loadRevision }, { timeout: 24_000 });
  } catch (cause) {
    throw new Error(`Studio could not switch to ${version}: ${await page.getByTestId("status").textContent()}`, { cause });
  }
}

async function setOptimization(page, version, mode = "both", quality = "high") {
  await openModel(page, version);
  if (version === "opt") {
    await select(page, "quality", quality);
    await select(page, "optimization", mode);
    await page.waitForFunction(({ mode, quality }) => {
      const active = window.worldStudioSnapshot().optimization;
      return active?.mode === mode && active.quality === quality;
    }, { mode, quality }, { timeout: 16_000 });
    const { optimization } = await snapshot(page);
    assert.equal(optimization.baked, mode === "both" || mode === "bake");
    assert.equal(optimization.crowd, mode === "both" || mode === "crowd");
  }
}

async function move(page, axis, target, tolerance = 0.055) {
  const start = (await snapshot(page)).player.position[axis];
  if (Math.abs(target - start) < tolerance) return;
  const positive = target > start;
  const key = [["KeyA", "KeyD"], ["KeyS", "KeyW"]][axis][Number(positive)];
  await page.keyboard.down(key);
  try {
    await page.waitForFunction(({ target, axis, positive, tolerance }) => {
      const current = window.worldStudioSnapshot().player.position[axis];
      return positive ? current >= target - tolerance : current <= target + tolerance;
    }, { target, axis, positive, tolerance }, { timeout: 9000 });
  } catch (cause) {
    throw new Error(`${key} could not reach ${target}, stopped at ${JSON.stringify((await snapshot(page)).player)}`, { cause });
  } finally {
    await page.keyboard.up(key);
  }
}

async function focusPlayer(page) {
  await page.getByTestId("reset").click();
  await select(page, "crowd", 0);
  await page.getByTestId("studio-canvas").click();
}

async function alignFollow(page) {
  const target = -11.55;
  const expected = [0, target, 0];
  await move(page, 1, target - 0.27, 0.05);
  for (let attempt = 0; attempt < 16; attempt += 1) {
    const position = (await snapshot(page)).player.position;
    if (norm(position, expected) <= 0.082) return;
    if (position[1] > target + 0.082) await move(page, 1, target - 0.29, 0.05);
    else await page.keyboard.press("KeyW", { delay: 24 });
  }
  throw new Error(`WASD pulses could not align follow camera: ${JSON.stringify((await snapshot(page)).player.position)}`);
}

async function stageShot(page, view) {
  await focusPlayer(page);
  if (view === "follow") {
    await alignFollow(page);
  } else {
    await select(page, "view-mode", "observer");
    await select(page, "observer-camera", view);
  }
  await waitFrames(page, 28);
}

function completePairedTrials(trials) {
  const groups = new Map();
  for (const trial of trials) {
    const key = `${trial.repeat}:${trial.view}`;
    if (!groups.has(key)) groups.set(key, []);
    groups.get(key).push(trial);
  }
  return [...groups.values()].filter((group) => {
    if (group.length !== densities.length * 2) return false;
    if (new Set(group.map(({ version, density }) => `${version}:${density}`)).size !== densities.length * 2) return false;
    return norm(group[0].camera.position, group.at(-1).camera.position) < (group[0].view === "follow" ? 0.18 : 0.001);
  }).flat();
}

async function setCrowd(page, density) {
  await select(page, "crowd", density);
  await page.waitForFunction((count) => {
    const crowd = window.worldStudioSnapshot().crowd;
    return crowd.requested === count && crowd.count === count;
  }, density, { timeout: 12_000 });
}

async function observeCase(page, fixture, gpuTiming = false) {
  await waitFrames(page, warmFrames);
  const current = await snapshot(page);
  assert.equal(current.model.version, fixture.version);
  assert.equal(current.crowd.count, fixture.density);
  assert.equal(current.crowd.requested, fixture.density);
  assert.ok(current.crowd.inView >= 0 && current.crowd.inView <= fixture.density);
  assert.equal(current.proxies.visible, false);
  assert.equal(current.optimization.liveShadows, false);
  if (fixture.view === "follow") {
    assert.equal(current.mode, "follow");
    assert.ok(norm(current.player.position, [0, -11.55, 0]) < 0.15);
  } else {
    assert.equal(current.mode, "observer");
    assert.equal(current.camera.selected, fixture.view);
  }
  if (fixture.quality === "high") {
    assert.deepEqual(current.environment.drawingBuffer, fullBuffer);
    assert.equal(current.environment.devicePixelRatio, 1);
  }
  return {
    ...fixture, camera: current.camera, player: current.player.position, crowd: current.crowd,
    model: current.model, optimization: current.optimization, drawingBuffer: current.environment.drawingBuffer,
    performance: await measure(page, gpuTiming),
  };
}

function summaries(rows) {
  return {
    repetitions: rows.length,
    medianFps: median(rows.map(({ performance }) => performance.fps)),
    fpsRange: [Math.min(...rows.map(({ performance }) => performance.fps)), Math.max(...rows.map(({ performance }) => performance.fps))],
    medianTrialP95FrameMs: median(rows.map(({ performance }) => performance.frameMs.p95)),
    medianTrialP95CpuSubmitMs: median(rows.map(({ performance }) => performance.cpuSubmitMs.p95)),
    medianTrialP95CpuUpdateMs: median(rows.map(({ performance }) => performance.cpuUpdateMs.p95)),
    medianDrawCalls: median(rows.map(({ performance }) => performance.drawCalls)),
    medianTriangles: median(rows.map(({ performance }) => performance.triangles)),
  };
}

async function runMatrix(page, output) {
  const completed = new Set(output.map((trial) => `${trial.repeat}:${trial.view}`));
  for (let repeat = 0; repeat < repetitions; repeat += 1) {
    for (const view of rotated(views, repeat)) {
      if (completed.has(`${repeat + 1}:${view}`)) continue;
      const viewIndex = views.indexOf(view);
      const order = (viewIndex + repeat) % 2 ? ["opt", "art2"] : ["art2", "opt"];
      const populations = rotated(densities, (2 * repeat + viewIndex) % densities.length);
      const cameraByVersion = {};
      for (const version of order) {
        await setOptimization(page, version);
        await stageShot(page, view);
        cameraByVersion[version] = (await snapshot(page)).camera.position;
        for (const density of populations) {
          await setCrowd(page, density);
          output.push(await observeCase(page, {
            repeat: repeat + 1, view, density, version, mode: version === "opt" ? "both" : "off", quality: "high",
          }));
        }
      }
      assert.ok(norm(cameraByVersion.art2, cameraByVersion.opt) < (view === "follow" ? 0.18 : 0.001));
      console.log(`Paired ${view}, repetition ${repeat + 1}/${repetitions}.`);
    }
  }
  assert.equal(output.length, views.length * densities.length * repetitions * 2);
  return views.flatMap((view) => densities.map((density) => {
    const compare = Object.fromEntries(["art2", "opt"].map((version) => [
      version, summaries(output.filter((row) => row.view === view && row.density === density && row.version === version)),
    ]));
    for (const results of Object.values(compare)) assert.equal(results.repetitions, repetitions);
    return { view, density, ...compare };
  }));
}

async function runAb(page, output) {
  await openModel(page, "opt");
  for (let repeat = 0; repeat < repetitions; repeat += 1) {
    for (const { view, crowd } of rotated(keyConditions, repeat % 2)) {
      await stageShot(page, view);
      await setCrowd(page, crowd);
      const order = rotated(repeat % 2 ? [...settings].reverse() : settings, repeat);
      for (const { mode, quality } of order) {
        await setOptimization(page, "opt", mode, quality);
        output.push(await observeCase(page, { repeat: repeat + 1, view, density: crowd, mode, quality, version: "opt" }));
      }
      console.log(`Factor and quality matrix ${view}/${crowd}, repetition ${repeat + 1}/${repetitions}.`);
    }
  }
  await setOptimization(page, "opt");
  return keyConditions.flatMap(({ view, crowd }) => settings.map(({ mode, quality }) => ({
    view, density: crowd, mode, quality,
    ...summaries(output.filter((row) => row.view === view && row.density === crowd && row.mode === mode && row.quality === quality)),
  })));
}

async function runGpu(page, output) {
  for (const { view, crowd } of [...keyConditions, { view: "follow", crowd: 50 }]) {
    const cases = [{ version: "art2", mode: "off" }, { version: "opt", mode: "bake" }, { version: "opt", mode: "both" }];
    for (const { version, mode } of cases) {
      await setOptimization(page, version, mode);
      await stageShot(page, view);
      await setCrowd(page, crowd);
      output.push(await observeCase(page, {
        view, density: crowd, version, mode, quality: "high",
      }, true));
    }
    console.log(`GPU timing pass ${view}/${crowd}: baseline, bake only, and both.`);
  }
}

async function collision(page, key, expected) {
  await page.keyboard.down(key);
  try {
    await page.waitForFunction((item) => window.worldStudioSnapshot().player.lastCollision === item, expected, { timeout: 4800 });
    const first = (await snapshot(page)).player.position;
    await waitFrames(page, 8);
    const last = (await snapshot(page)).player;
    assert.equal(last.lastCollision, expected);
    assert.ok(norm(first, last.position) < 0.12);
    return { collider: expected, position: last.position };
  } finally {
    await page.keyboard.up(key);
  }
}

async function validateMovement(page) {
  await setOptimization(page, "opt");
  await focusPlayer(page);
  await move(page, 1, -13.15, 0.027);
  const portal = await collision(page, "KeyA", "PortalWest");
  await focusPlayer(page);
  await move(page, 1, -11.7);
  await move(page, 0, 8.6);
  await move(page, 1, -13.54);
  const barStool = await collision(page, "KeyD", "BarStool2");
  await focusPlayer(page);
  await move(page, 1, -11.7);
  await move(page, 0, -9);
  await move(page, 1, -7.95);
  const ramp = (await snapshot(page)).player;
  assert.equal(ramp.surface, "WestRamp");
  assert.ok(ramp.position[2] > 0.15 && ramp.position[2] < 0.31);
  await move(page, 1, -4.55);
  const lounge = (await snapshot(page)).player;
  assert.equal(lounge.surface, "WestDeck");
  assert.ok(Math.abs(lounge.position[2] - 0.45) < 0.02);
  await focusPlayer(page);
  await move(page, 1, 5.4);
  const stage = await collision(page, "KeyW", "StageAudienceBoundary");
  return { portal, barStool, ramp, lounge, stage };
}

async function imageData(png) {
  const { data, info } = await sharp(png).toColourspace("srgb").removeAlpha().raw().toBuffer({ resolveWithObject: true });
  let luma = 0;
  for (let i = 0; i < data.length; i += 3) {
    luma += (0.2126 * data[i] + 0.7152 * data[i + 1] + 0.0722 * data[i + 2]) / 255;
  }
  return { data, dimensions: [info.width, info.height], meanLuma: rounded(luma / (info.width * info.height)) };
}

async function captureQualities(page, directory) {
  await setOptimization(page, "opt");
  await stageShot(page, "follow");
  await setCrowd(page, 30);
  const options = [];
  const frames = [];
  const [width, height] = fullBuffer;
  for (const quality of ["high", "balanced", "low"]) {
    await setOptimization(page, "opt", "both", quality);
    await waitFrames(page, 28);
    const current = await snapshot(page);
    assert.equal(current.crowd.count, 30);
    const image = await page.getByTestId("studio-canvas").screenshot();
    const { width: cssWidth, height: cssHeight } = await sharp(image).metadata();
    assert.deepEqual([cssWidth, cssHeight], fullBuffer);
    if (options.length) assert.ok(current.environment.drawingBuffer[0] < options.at(-1).drawingBuffer[0]);
    options.push({ quality, drawingBuffer: current.environment.drawingBuffer,
      dpr: current.environment.devicePixelRatio, camera: current.camera.position, crowd: current.crowd, sha256: sha256(image) });
    frames.push(image);
  }
  const file = "quality-comparison.png";
  const gutter = 12;
  const sheet = await sharp({ create: { width: width * frames.length + gutter * (frames.length - 1), height,
    channels: 3, background: "#161d25" } })
    .composite(frames.map((input, index) => ({ input, left: index * (width + gutter), top: 0 })))
    .png().toBuffer();
  await writeFile(join(directory, file), sheet);
  return { file: `screenshots/${file}`, sha256: sha256(sheet),
    order: options, cssCanvas: fullBuffer, crowd: 30, view: "follow" };
}

async function captureComparisons(page, result, includeCrowds) {
  const directory = join(here, "screenshots");
  await mkdir(directory, { recursive: true });
  const shots = new Map();
  const hero = "optimized-playable.png";
  const fixtures = views.map((view) => ({ view, density: 0, name: photoNames[view] }));
  if (includeCrowds) {
    fixtures.push(...keyConditions.map(({ view, crowd }) => ({ view, density: crowd, name: `${photoNames[view]}-${crowd}` })));
  }
  for (const version of ["art2", "opt"]) {
    await setOptimization(page, version);
    for (const { view, density, name } of fixtures) {
      await stageShot(page, view);
      if (density > 0) {
        await setCrowd(page, density);
        await waitFrames(page, warmFrames);
      }
      const png = await page.getByTestId("studio-canvas").screenshot();
      const image = await imageData(png);
      assert.deepEqual(image.dimensions, fullBuffer);
      assert.ok(png.length > 14_000);
      const { camera, player, mode, crowd } = await snapshot(page);
      assert.equal(crowd.count, density);
      shots.set(`${version}:${name}`, { image, png, camera, actor: player.position, mode, crowd });
      if (version === "opt" && view === "follow" && density === 0) await page.screenshot({ path: join(directory, hero) });
    }
  }
  const [width, height] = fullBuffer;
  for (const { view, density, name } of fixtures) {
    const left = shots.get(`art2:${name}`);
    const right = shots.get(`opt:${name}`);
    assert.equal(left.mode, right.mode);
    assert.ok(norm(left.camera.position, right.camera.position) < (view === "follow" ? 0.18 : 0.001));
    let differences = 0;
    for (let i = 0; i < left.image.data.length; i += 1) differences += Math.abs(left.image.data[i] - right.image.data[i]);
    const filename = `${name}-comparison.png`;
    await sharp({ create: { width: width * 2 + 12, height, channels: 3, background: "#161d25" } })
      .composite([{ input: left.png, left: 0, top: 0 }, { input: right.png, left: width + 12, top: 0 }])
      .png().toFile(join(directory, filename));
    result[density === 0 ? view : name] = {
      file: `screenshots/${filename}`, drawingBuffer: fullBuffer, crowd: density,
      meanAbsoluteSrgbDifference: rounded(differences / (left.image.data.length * 255)),
      baseline: { luma: left.image.meanLuma, camera: left.camera, actor: left.actor, crowd: left.crowd, sha256: sha256(left.png) },
      optimized: { luma: right.image.meanLuma, camera: right.camera, actor: right.actor, crowd: right.crowd, sha256: sha256(right.png) },
    };
  }
  result.playable = `screenshots/${hero}`;
  if (includeCrowds) result.qualities = await captureQualities(page, directory);
}

function matchPublishedAssets(report) {
  if (!report.matrix?.trials.length) return;
  const baselineModel = report.matrix.trials.find((row) => row.version === "art2").model;
  const optModel = report.matrix.trials.find((row) => row.version === "opt").model;
  const baseline = report.assets[baselineModel.source];
  const optimized = report.assets[optModel.source];
  assert.ok(baseline && optimized);
  assert.notEqual(baseline.sha256, optimized.sha256, "The optimized model must load its own GLB.");
  for (const count of ["markerCount", "colliderCount", "walkCount"]) assert.equal(baseline[count], optimized[count], `${count} changed.`);
  report.sharedGeometryContract = {
    markerCount: baseline.markerCount, colliderCount: baseline.colliderCount, walkCount: baseline.walkCount,
  };
  const companionFiles = Object.values(report.assets).filter(({ file }) =>
    file === "house-lightmap.png" || file === "house-bake.json",
  );
  report.assetFootprint = {
    baselineRoomBytes: baseline.bytes,
    optimizedRoomBytes: optimized.bytes,
    optimizedAtlasAndManifestBytes: companionFiles.reduce((total, asset) => total + asset.bytes, 0),
    optimizedAtlasBytes: report.assets["house-lightmap.png"]?.bytes ?? null,
    sharedAvatarBytes: report.assets["avatar.glb"]?.bytes ?? null,
  };
}

const browser = await chromium.launch({ channel: "chrome", headless: true, args: flags });
const assets = { ...(previous?.assets ?? {}) };
try {
  async function openSession(gpuTiming) {
    const context = await browser.newContext({ viewport, deviceScaleFactor: 1, serviceWorkers: "block" });
    const blocked = [];
    await context.route("**/*", (route) => {
      const url = new URL(route.request().url());
      if (url.origin === base.origin && !url.pathname.startsWith("/api")) return route.continue();
      blocked.push(url.href);
      return route.abort();
    });
    const page = await context.newPage();
    const errors = [];
    const downloads = [];
    page.on("pageerror", (error) => errors.push(error.message));
    page.on("response", (response) => {
      const path = new URL(response.url()).pathname;
      const file = basename(path);
      if (!response.ok() || (!path.endsWith(".glb") && !["house-lightmap.png", "house-bake.json"].includes(file))) return;
      downloads.push(response.body().then((bytes) => ({
        file, contentLength: Number(response.headers()["content-length"]),
        ...(path.endsWith(".glb") ? getGlbInfo(bytes) : { bytes: bytes.length, sha256: sha256(bytes) }),
      })));
    });
    const url = new URL("/?model=art2", base);
    if (gpuTiming) url.searchParams.set("gpuTiming", "1");
    await page.goto(url.href);
    await checkReady(page);
    return { context, page, errors, blocked, downloads };
  }

  async function closeSession(session, passed = true) {
    for (const asset of await Promise.all(session.downloads)) {
      assert.equal(asset.contentLength, asset.bytes);
      if (assets[asset.file]) assert.equal(assets[asset.file].sha256, asset.sha256);
      assets[asset.file] = asset;
    }
    if (passed) {
      assert.deepEqual(session.errors, []);
      assert.deepEqual(session.blocked, []);
    }
    await session.context.close();
  }

  const report = {
    method: {
      repetitions, sampleIntervals, densityWarmFrames: warmFrames, maxSecondsPerTrial: 6,
      matrix: "Rotate view/density order and alternate model blocks, with high quality and the same viewport.",
      gpu: "Separate browser context with timer queries on. Samples de-duplicate the reported pass/frame IDs.",
    },
    assets,
  };
  let failure;
  const isGpuOnly = values.only === "gpu";
  const session = await openSession(isGpuOnly);
  try {
    const page = session.page;
    report.environment = {
      os: `${os.platform()} ${os.release()} ${os.arch()}`, cpu: os.cpus()[0].model,
      logicalCpus: os.cpus().length, memoryGiB: rounded(os.totalmem() / 1024 ** 3),
      browser: browser.version(), viewport, flags, ...(await snapshot(page)).environment,
      gpuRenderer: await page.getByTestId("studio-canvas").evaluate((canvas) => {
        const gl = canvas.getContext("webgl2");
        const ext = gl.getExtension("WEBGL_debug_renderer_info");
        return ext ? gl.getParameter(ext.UNMASKED_RENDERER_WEBGL) : null;
      }),
    };
    if (!values.only || values.only === "matrix") {
      const trials = previous ? completePairedTrials(previous.matrix.trials) : [];
      if (previous) {
        assert.deepEqual(report.environment, previous.environment, "Benchmark environment changed; start a new complete matrix.");
        report.matrixResume = {
          sessions: (previous.matrixResume?.sessions ?? 1) + 1,
          reusedCompletelyPairedTrials: trials.length,
          discardedUnpairedTrials: previous.matrix.trials.length - trials.length,
          previousFailure: previous.failure,
        };
        console.log(`Resuming ${trials.length} accepted trials with matching benchmark environment.`);
      }
      report.matrix = { trials };
      report.matrix.summary = await runMatrix(page, report.matrix.trials);
    }
    if (!values.only || values.only === "ab") {
      report.ab = { trials: [] };
      report.ab.summary = await runAb(page, report.ab.trials);
    }
    if (!values.only || values.only === "captures" || values.only === "preview") {
      report.captures = {};
      await captureComparisons(page, report.captures, values.only !== "preview");
      if (values.only !== "preview") report.movement = await validateMovement(page);
      await page.goto(new URL("/?model=opt", base).href);
      await checkReady(page);
      const direct = await snapshot(page);
      report.direct = { ...direct.model, optimization: direct.optimization };
      assert.equal(report.direct.version, "opt");
      assert.equal(direct.optimization.quality, "high");
      assert.equal(direct.optimization.baked, true);
      assert.equal(direct.optimization.crowd, true);
    }
    if (values.only === "smoke") {
      await setOptimization(page, "opt");
      await stageShot(page, "follow");
      const current = await snapshot(page);
      report.smoke = { model: current.model, optimization: current.optimization, pose: current.player.position };
    }
    if (isGpuOnly) {
      report.gpu = { trials: [] };
      await runGpu(page, report.gpu.trials);
    }
  } catch (error) {
    failure = error;
    report.failure = error.message;
  }
  await closeSession(session, !failure);
  if (!values.only && !failure) {
    const gpu = await openSession(true);
    try {
      report.gpu = { trials: [] };
      await runGpu(gpu.page, report.gpu.trials);
    } catch (error) {
      failure = error;
      report.failure = error.message;
    }
    await closeSession(gpu, !failure);
  }
  if (!failure) matchPublishedAssets(report);
  await writeFile(outputFile, `${JSON.stringify(report, null, 2)}\n`);
  if (failure) throw failure;
  console.log(`Saved ${basename(outputFile)}.`);
} finally {
  await browser.close();
}
