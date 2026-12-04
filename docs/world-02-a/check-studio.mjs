import assert from "node:assert/strict";
import os from "node:os";
import { mkdir, readFile, writeFile } from "node:fs/promises";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { parseArgs } from "node:util";
import { chromium } from "playwright";

const here = dirname(fileURLToPath(import.meta.url));
const { values, positionals } = parseArgs({
  allowPositionals: true,
  options: { "density-captures": { type: "boolean" } },
});
const base = new URL(positionals[0] ?? "http://127.0.0.1:4312");
assert.equal(base.protocol, "http:");
assert.equal(base.hostname, "127.0.0.1");
const source = join(here, "../world-01-b/underground_club.glb");
const plan = JSON.parse(await readFile(join(here, "../world-01-b/club_plan.json"), "utf8"));
const screenshots = join(here, "screenshots");
const flags = ["--disable-background-networking", "--enable-unsafe-swiftshader"];
const viewport = { width: 1440, height: 960 };
const keys = [["KeyA", "KeyD"], ["KeyS", "KeyW"]];
const rounded = (value) => Number(value.toFixed(3));
const distance = (a, b) => Math.hypot(...a.map((value, index) => value - b[index]));

function samplePercentile(values, fraction) {
  const sorted = [...values].sort((a, b) => a - b);
  return rounded(sorted[Math.ceil(sorted.length * fraction) - 1]);
}

function getColliderId(value) {
  return typeof value === "string" ? value : value?.id ?? value?.colliderId;
}

function poseInZone(position, name) {
  const { bounds: [minX, minY, maxX, maxY], level } = plan.zones.find(({ id }) => id === name);
  const [x, y, z] = position;
  assert.ok(x >= minX && x <= maxX && y >= minY && y <= maxY, `${name} boundary at ${position}`);
  assert.ok(Math.abs(z - level) <= 0.09, `${name} expected floor ${level}, actual ${z}`);
  return position;
}

function replacementGlb(input) {
  const jsonBytes = input.readUInt32LE(12);
  const document = JSON.parse(input.subarray(20, 20 + jsonBytes));
  for (const material of document.materials) {
    material.pbrMetallicRoughness ??= {};
    material.pbrMetallicRoughness.baseColorFactor = [0.135, 0.33, 0.45, 1];
  }
  const json = Buffer.from(JSON.stringify(document));
  const paddedSize = (json.length + 3) & ~3;
  const binary = input.subarray(20 + jsonBytes);
  const output = Buffer.alloc(20 + paddedSize + binary.length, 32);
  input.copy(output, 0, 0, 20);
  json.copy(output, 20);
  binary.copy(output, 20 + paddedSize);
  output.writeUInt32LE(output.length, 8);
  output.writeUInt32LE(paddedSize, 12);
  return output;
}

async function observe(page) {
  return page.evaluate(() => window.worldStudioSnapshot());
}

async function select(page, name, option) {
  await page.getByTestId(name).selectOption(String(option));
  await page.getByTestId("studio-canvas").click();
}

async function reset(page) {
  await page.getByTestId("reset").click();
  await page.getByTestId("studio-canvas").click();
  return observe(page);
}

async function capture(page, name) {
  await page.screenshot({ path: join(screenshots, `${name}.png`) });
  return `screenshots/${name}.png`;
}

async function drag(page, horizontal, vertical) {
  const area = await page.getByTestId("studio-canvas").boundingBox();
  assert.ok(area, "The rendered canvas must be visible for pointer input.");
  const x = area.x + area.width / 2;
  const y = area.y + area.height / 2;
  await page.mouse.move(x, y);
  await page.mouse.down();
  try {
    await page.mouse.move(x + horizontal, y + vertical, { steps: 10 });
  } finally {
    await page.mouse.up();
  }
}

async function moveAxis(page, axis, target, tolerance = 0.075) {
  const from = await observe(page);
  const current = from.player.position[axis];
  if (Math.abs(target - current) < tolerance) return from;
  const positive = target > current;
  const key = keys[axis][Number(positive)];
  await page.keyboard.down(key);
  try {
    await page.waitForFunction(
      ({ axis, target, positive, tolerance }) => {
        const coordinate = window.worldStudioSnapshot().player.position[axis];
        return positive ? coordinate >= target - tolerance : coordinate <= target + tolerance;
      },
      { axis, target, positive, tolerance },
      { timeout: Math.max(3500, 1800 + 650 * Math.abs(target - current)) },
    );
  } catch (cause) {
    throw new Error(`WASD ${key} to ${target} stopped at ${JSON.stringify((await observe(page)).player)}`, { cause });
  } finally {
    await page.keyboard.up(key);
  }
  const result = await observe(page);
  assert.ok(Math.abs(result.player.position[axis] - target) < 0.24, `Movement overshot ${target}: ${result.player.position}`);
  return result;
}

async function moveTo(page, [x, y], axisOrder = [0, 1]) {
  const target = [x, y];
  for (const axis of axisOrder) await moveAxis(page, axis, target[axis]);
  return observe(page);
}

async function blockedBy(page, key, expected) {
  await page.keyboard.down(key);
  try {
    await page.waitForFunction(
      (id) => {
        const value = window.worldStudioSnapshot().player.lastCollision;
        return value === id || value?.id === id || value?.colliderId === id;
      },
      expected,
      { timeout: 4250 },
    );
    const contact = await observe(page);
    const anchor = contact.player.position;
    await page.waitForFunction(
      (frame) => window.worldStudioSnapshot().render.frame >= frame + 8,
      contact.render.frame,
    );
    const held = await observe(page);
    assert.equal(getColliderId(held.player.lastCollision), expected);
    assert.ok(distance(anchor, held.player.position) < 0.11, `${expected} must keep the player blocked under input.`);
    return { collider: expected, position: held.player.position };
  } finally {
    await page.keyboard.up(key);
  }
}

async function cameraCollision(page) {
  const before = await observe(page);
  const physical = plan.collision_boxes.filter(({ kind }) => kind !== "access").map(({ id }) => id);
  for (let attempt = 0; attempt < 14; attempt += 1) {
    await drag(page, -46, attempt === 0 ? 4 : 0);
    const current = await observe(page);
    const collider = getColliderId(current.camera.lastCollision);
    if (!physical.includes(collider) || current.camera.distance > current.camera.requestedDistance - 0.1) continue;
    assert.ok(distance(before.player.position, current.player.position) < 0.045, "Camera collision must leave the player in place.");
    return {
      collider,
      player: current.player.position,
      camera: current.camera.position,
      requestedDistance: current.camera.requestedDistance,
      actualDistance: current.camera.distance,
    };
  }
  throw new Error(`No independent physical camera contact near the entry portal: ${JSON.stringify((await observe(page)).camera)}`);
}

async function basicControls(page) {
  await select(page, "crowd", 0);
  await select(page, "view-mode", "follow");
  const initial = await reset(page);
  const spawn = plan.markers.find(({ id }) => id === "Spawn").position;
  assert.ok(distance(initial.player.position, spawn) < 0.06);
  assert.equal(initial.role, "audience");
  assert.equal(initial.proxies.visible, false);
  const idleClip = initial.player.animation.clip;
  assert.match(idleClip, /idle/i);
  await page.waitForFunction(({ time, clip }) => {
    const animation = window.worldStudioSnapshot().player.animation;
    return animation.clip === clip && Math.abs(animation.time - time) > 0.08;
  }, initial.player.animation);
  const idleBefore = await observe(page);
  const still = await page.getByTestId("studio-canvas").screenshot();
  await page.waitForFunction((frame) => window.worldStudioSnapshot().render.frame >= frame + 8, idleBefore.render.frame);
  const idleAfter = await observe(page);
  assert.ok(!still.equals(await page.getByTestId("studio-canvas").screenshot()), "Idle animation should change the canvas while the player is still.");
  assert.ok(distance(idleBefore.player.position, idleAfter.player.position) < 0.03);

  await page.keyboard.down("KeyW");
  let walk;
  let walkCapture;
  try {
    await page.waitForFunction(() => /walk/i.test(window.worldStudioSnapshot().player.animation.clip));
    await page.waitForFunction((start) => {
      const current = window.worldStudioSnapshot().player;
      return current.position[1] > start + 3.4 && current.animation.time > 0.05;
    }, spawn[1]);
    walk = (await observe(page)).player;
    walkCapture = await capture(page, "studio-walk-animation");
  } finally {
    await page.keyboard.up("KeyW");
  }
  await page.waitForFunction(() => /idle/i.test(window.worldStudioSnapshot().player.animation.clip));
  const follow = await capture(page, "studio-third-person");
  const beforeOrbit = await observe(page);
  await drag(page, 95, 28);
  await page.waitForFunction((yaw) => Math.abs(window.worldStudioSnapshot().camera.yaw - yaw) > 0.1, beforeOrbit.camera.yaw);
  const orbited = await observe(page);
  assert.notEqual(orbited.camera.pitch, beforeOrbit.camera.pitch);
  await page.mouse.wheel(0, -285);
  await page.waitForFunction((requestedDistance) =>
    Math.abs(window.worldStudioSnapshot().camera.requestedDistance - requestedDistance) > 0.15,
  orbited.camera.requestedDistance);
  const zoomed = await observe(page);
  assert.ok(distance(beforeOrbit.player.position, zoomed.player.position) < 0.06);

  await select(page, "view-mode", "free");
  const freeBefore = await observe(page);
  const originalHeight = freeBefore.camera.position[2];
  await page.keyboard.down("KeyE");
  try {
    await page.waitForFunction((height) => window.worldStudioSnapshot().camera.position[2] > height + 0.35, originalHeight);
  } finally {
    await page.keyboard.up("KeyE");
  }
  const freeState = await observe(page);
  assert.equal(freeState.mode, "free");
  assert.ok(distance(freeState.player.position, freeBefore.player.position) < 0.03);
  const free = await capture(page, "studio-free");
  await select(page, "view-mode", "observer");
  const observerState = await observe(page);
  assert.equal(observerState.mode, "observer");
  assert.ok(distance(observerState.camera.position, freeState.camera.position) > 0.2);
  const observer = await capture(page, "studio-observer");

  const toggle = page.getByTestId("proxies");
  assert.equal(await toggle.isChecked(), false);
  const concealed = await page.getByTestId("studio-canvas").screenshot();
  await toggle.check();
  await page.waitForFunction(() => window.worldStudioSnapshot().proxies.visible);
  const shown = await observe(page);
  assert.ok(shown.proxies.count > 0);
  assert.ok(!concealed.equals(await page.getByTestId("studio-canvas").screenshot()), "Enabling proxies must make a visible difference.");
  const proxies = await capture(page, "studio-collision-debug");
  await toggle.uncheck();
  await select(page, "view-mode", "follow");
  const returned = await reset(page);
  assert.equal(returned.mode, "follow");
  assert.ok(distance(returned.player.position, spawn) < 0.06);
  return {
    idle: [idleBefore.player.animation, idleAfter.player.animation],
    walk,
    orbit: { before: beforeOrbit.camera, after: orbited.camera, zoomed: zoomed.camera },
    modes: { follow: initial.camera, free: freeState.camera, observer: observerState.camera },
    proxies: shown.proxies,
    captures: { follow, walk: walkCapture, free, observer, proxies },
  };
}

async function verifyRoutes(page) {
  const visited = {};
  visited.Entry = poseInZone((await reset(page)).player.position, "Entry");
  await moveTo(page, [0, -11.7], [1, 0]);
  await moveTo(page, [-5.1, -12.18]);
  visited.FrontLounge = poseInZone((await observe(page)).player.position, "FrontLounge");
  await moveTo(page, [0, -11.7], [1, 0]);
  visited.Bar = poseInZone((await moveTo(page, [8.6, -13.55])).player.position, "Bar");
  await moveTo(page, [9.25, -13.55]);
  const furniture = await blockedBy(page, "KeyD", "BarStool2");
  await reset(page);
  await moveTo(page, [0, -11.7], [1, 0]);
  visited.Dance = poseInZone((await moveTo(page, [0, -7.95])).player.position, "Dance");
  await moveTo(page, [0, -11.7], [1, 0]);
  const westRamp = (await moveTo(page, [-9, -8])).player;
  assert.ok(westRamp.position[2] > 0.1 && westRamp.position[2] < 0.35);
  visited.LoungeWest = poseInZone((await moveTo(page, [-9, 4.8])).player.position, "LoungeWest");
  const westSteps = (await moveTo(page, [-7.66, 4.8])).player;
  assert.ok(westSteps.position[2] > 0 && westSteps.position[2] < 0.45);
  await moveTo(page, [0, 4.8]);
  const eastSteps = (await moveTo(page, [7.65, 4.8])).player;
  assert.ok(eastSteps.position[2] > 0 && eastSteps.position[2] < 0.45);
  visited.LoungeEast = poseInZone((await moveTo(page, [9, 4.8])).player.position, "LoungeEast");
  const eastRamp = (await moveTo(page, [9, -8])).player;
  assert.ok(eastRamp.position[2] > 0.1 && eastRamp.position[2] < 0.35);

  await reset(page);
  await moveTo(page, [0, -13.15], [1, 0]);
  const wall = await blockedBy(page, "KeyA", "PortalWest");
  const separateCamera = await cameraCollision(page);
  const cameraContact = await capture(page, "studio-camera-contact");
  await reset(page);
  await moveTo(page, [0, 5.6], [1, 0]);
  const audienceStage = await blockedBy(page, "KeyW", "StageAudienceBoundary");
  await moveAxis(page, 1, 5.5);
  await moveAxis(page, 0, 7.12, 0.017);
  const audienceBackstageApproach = await blockedBy(page, "KeyW", "StageAudienceBoundary");

  await select(page, "role", "performer");
  await reset(page);
  await moveTo(page, [5.65, 5.35], [1, 0]);
  visited.Stage = poseInZone((await moveTo(page, [5.65, 9.1])).player.position, "Stage");
  const performerStage = await capture(page, "studio-performer-stage");
  await moveTo(page, [5.65, 5.55], [1, 0]);
  await moveAxis(page, 0, 7.12, 0.017);
  await moveAxis(page, 1, 9.7);
  await moveAxis(page, 0, 7.43, 0.025);
  visited.Backstage = poseInZone((await moveTo(page, [7.43, 13.2])).player.position, "Backstage");
  const performerBackstage = await capture(page, "studio-performer-backstage");
  await select(page, "role", "audience");
  await reset(page);
  return {
    visited, westRamp, eastRamp, westSteps, eastSteps,
    wall, furniture, separateCamera, audienceStage, audienceBackstageApproach,
    captures: { cameraContact, performerStage, performerBackstage },
  };
}

async function measure(page) {
  const samples = await page.evaluate(() => new Promise((resolve) => {
    const times = [];
    const cpu = [];
    const calls = [];
    const triangles = [];
    function frame(timestamp) {
      times.push(timestamp);
      const state = window.worldStudioSnapshot().render;
      cpu.push(state.cpuMs);
      calls.push(state.calls);
      triangles.push(state.triangles);
      if (times.length === 121) resolve({ times, cpu, calls, triangles });
      else requestAnimationFrame(frame);
    }
    requestAnimationFrame(frame);
  }));
  const elapsed = samples.times.at(-1) - samples.times[0];
  const intervals = samples.times.slice(1).map((value, index) => value - samples.times[index]);
  return {
    frames: intervals.length,
    elapsedMs: rounded(elapsed),
    fps: rounded(intervals.length * 1000 / elapsed),
    frameMs: { p50: samplePercentile(intervals, 0.5), p95: samplePercentile(intervals, 0.95) },
    cpuSubmitMs: { p50: samplePercentile(samples.cpu, 0.5), p95: samplePercentile(samples.cpu, 0.95) },
    drawCalls: { min: Math.min(...samples.calls), max: Math.max(...samples.calls) },
    triangles: { min: Math.min(...samples.triangles), max: Math.max(...samples.triangles) },
  };
}

async function verifyDensity(page, samplePerformance = true) {
  await reset(page);
  await select(page, "view-mode", "observer");
  await select(page, "observer-camera", "REF-01");
  const results = [];
  for (const count of [5, 15, 30, 50]) {
    await select(page, "crowd", count);
    await page.waitForFunction((target) => window.worldStudioSnapshot().crowd.requested === target, count);
    const before = await observe(page);
    await page.waitForFunction((frame) => window.worldStudioSnapshot().render.frame >= frame + 30, before.render.frame);
    const current = await observe(page);
    assert.equal(current.crowd.count, count);
    assert.ok(current.crowd.animated > 0 && current.crowd.animated <= count);
    assert.ok(current.crowd.minSpacing >= 0.59, `Crowd bodies overlap at density ${count}.`);
    assert.ok(current.crowd.inView > 0 && current.crowd.inView <= count);
    const performance = samplePerformance ? await measure(page) : undefined;
    if (performance) assert.ok(performance.fps > 0 && performance.drawCalls.max > 0);
    results.push({ ...current.crowd, performance, screenshot: await capture(page, `studio-crowd-${count}`) });
  }
  return results;
}

async function addDensityCaptureLinks(density) {
  const path = join(here, "studio-browser-verification.json");
  try {
    const accepted = JSON.parse(await readFile(path, "utf8"));
    for (const current of density) {
      const measured = accepted.density.find(({ requested }) => requested === current.requested);
      assert.equal(current.count, measured.count);
      assert.equal(current.inView, measured.inView);
      measured.screenshot = current.screenshot;
    }
    await writeFile(path, `${JSON.stringify(accepted, null, 2)}\n`);
  } catch (error) {
    if (error.code !== "ENOENT") throw error;
  }
}

async function waitForModel(page, revision) {
  await page.waitForFunction((previous) => {
    const model = window.worldStudioSnapshot()?.model;
    return model?.ready && model.loadRevision > previous;
  }, revision, { timeout: 18_000 });
  return (await observe(page)).model;
}

async function verifyModel(page) {
  await select(page, "crowd", 0);
  await select(page, "view-mode", "free");
  const input = page.getByTestId("model-file");
  const initial = (await observe(page)).model;
  const initialFrame = await page.getByTestId("studio-canvas").screenshot();
  await page.getByTestId("reload").click();
  const reloaded = await waitForModel(page, initial.loadRevision);
  assert.equal(reloaded.source, initial.source);
  assert.equal(reloaded.meshes, initial.meshes);

  const fileName = "world-02-valid-recolor.glb";
  await input.setInputFiles({ name: fileName, mimeType: "model/gltf-binary", buffer: replacementGlb(await readFile(source)) });
  const replaced = await waitForModel(page, reloaded.loadRevision);
  assert.notEqual(replaced.source, reloaded.source);
  assert.equal(replaced.meshes, initial.meshes);
  assert.ok(!initialFrame.equals(await page.getByTestId("studio-canvas").screenshot()), "A visibly recolored GLB must reach the rendered canvas.");
  const recolor = await capture(page, "studio-local-replacement");

  await input.setInputFiles({ name: "world-02-malformed.glb", mimeType: "model/gltf-binary", buffer: Buffer.from("this is not glTF") });
  await page.locator('[data-testid="status"][data-state="error"]').waitFor({ timeout: 15_000 });
  const failure = await page.getByTestId("status").textContent();
  const retained = (await observe(page)).model;
  assert.equal(retained.source, replaced.source);
  assert.equal(retained.loadRevision, replaced.loadRevision);
  assert.equal(retained.ready, true);
  const error = await capture(page, "studio-load-error");
  await page.getByTestId("restore").click();
  const restored = await waitForModel(page, replaced.loadRevision);
  assert.equal(restored.source, initial.source);
  assert.equal(restored.meshes, initial.meshes);
  return { initial, reloaded, replaced, failure, retained, restored, captures: { recolor, error } };
}

await mkdir(screenshots, { recursive: true });
const browser = await chromium.launch({ channel: "chrome", headless: true, args: flags });
try {
  const context = await browser.newContext({ viewport, deviceScaleFactor: 1, serviceWorkers: "block" });
  const offOrigin = [];
  await context.route("**/*", (route) => {
    if (new URL(route.request().url()).origin === base.origin) return route.continue();
    offOrigin.push(route.request().url());
    return route.abort();
  });
  const page = await context.newPage();
  const errors = [];
  page.on("pageerror", (error) => errors.push(error.message));
  await page.goto(base.href);
  await waitForModel(page, 0);
  let phase = "input and animation";
  try {
    if (values["density-captures"]) {
      phase = "density captures";
      const density = await verifyDensity(page, false);
      await addDensityCaptureLinks(density);
      console.log("Captured all four Studio crowd densities.");
    } else {
      const controls = await basicControls(page);
      phase = "public and performer routes";
      const routes = await verifyRoutes(page);
      phase = "density";
      const density = await verifyDensity(page);
      phase = "model life cycle";
      const model = await verifyModel(page);
      const gpu = await page.getByTestId("studio-canvas").evaluate((canvas) => {
        const gl = canvas.getContext("webgl2");
        const renderer = gl?.getExtension("WEBGL_debug_renderer_info");
        return renderer ? gl.getParameter(renderer.UNMASKED_RENDERER_WEBGL) : null;
      });
      const report = {
        environment: {
          os: `${os.platform()} ${os.release()} ${os.arch()}`,
          cpu: os.cpus()[0].model,
          logicalCpus: os.cpus().length,
          memoryGiB: rounded(os.totalmem() / 1024 ** 3),
          chrome: browser.version(), gpu, viewport, dpr: 1, ...(await observe(page)).environment,
        },
        controls, routes, density, model,
      };
      assert.deepEqual(errors, []);
      assert.deepEqual(offOrigin, []);
      await writeFile(join(here, "studio-browser-verification.json"), `${JSON.stringify(report, null, 2)}\n`);
      console.log(`World Studio checks passed: ${Object.keys(routes.visited).length} visited zones, four densities, three camera modes, file replacement and recovery.`);
    }
    assert.deepEqual(errors, []);
    assert.deepEqual(offOrigin, []);
  } catch (error) {
    console.error(`FAILED in ${phase}: ${error.message}\nLast snapshot: ${JSON.stringify(await observe(page))}\nPage errors: ${JSON.stringify(errors)}`);
    throw error;
  }
} finally {
  await browser.close();
}
