import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { createHash, randomUUID } from "node:crypto";
import { mkdir, readFile, writeFile } from "node:fs/promises";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { parseArgs } from "node:util";
import { chromium } from "playwright";
import { recordStage } from "./record-stage.mjs";
import { finishSeatRecording, startSeatRecording } from "./record-seat.mjs";
import { verifySeatedView } from "./verify-seated-view.mjs";

const directory = dirname(fileURLToPath(import.meta.url));
const root = resolve(directory, "../..");
const manifestPath = "/world/art-03/manifest.json";
const { values } = parseArgs({
  options: {
    origin: { type: "string", default: "http://127.0.0.1:3101" },
    output: { type: "string" },
    quality: { type: "string", default: "high" },
    "expected-commit": { type: "string" },
    "expected-manifest": { type: "string" },
    "asset-ref": { type: "string" },
    channel: { type: "string", default: "chrome" },
    "verify-seat": { type: "boolean" },
    "record-stage": { type: "boolean" },
    "record-seat": { type: "boolean" },
    "camera-pack": { type: "string" },
    "camera-ids": { type: "string" },
    "stage-preset": { type: "string" },
    "paired-stage": { type: "boolean" },
    "freeze-stage-phase": { type: "boolean" },
    "lighting-levels": { type: "boolean" },
    "environment-scale": { type: "string" },
    "freeze-phase": { type: "boolean" },
    "west-sofa": { type: "boolean" },
    "seated-pov": { type: "boolean" },
    "seat-only": { type: "boolean" },
    "strict-rendering": { type: "boolean" },
    "refine-diagnostics": { type: "string" },
    "finish-diagnostics": { type: "boolean" },
    "world-render-variants": { type: "boolean" },
    "gate-f-sampling": { type: "boolean" },
    "diagnostics-only": { type: "boolean" },
  },
});
assert.ok(["low", "balanced", "high", "auto"].includes(values.quality));
assert.ok(!values["expected-commit"] || !values["expected-manifest"]);
assert.ok(!values["refine-diagnostics"] || ["dj", "full", "lightmap"].includes(values["refine-diagnostics"]));
assert.ok(!values["world-render-variants"] || values.quality === "high");
assert.ok(!values["diagnostics-only"] || values["refine-diagnostics"] || values["finish-diagnostics"] || values["world-render-variants"] || values["gate-f-sampling"]);
assert.ok(!values["asset-ref"] || values["diagnostics-only"], "Archived assets are limited to isolated diagnostics.");
const origin = new URL(values.origin);
assert.equal(origin.protocol, "http:");
assert.ok(["localhost", "127.0.0.1", "[::1]"].includes(origin.hostname));
const output = resolve(values.output ?? join(directory, "evidence"));
const configBytes = await readFile(join(directory, "cameras.json"));
const config = JSON.parse(configBytes);
const ids = Array.from({ length: 8 }, (_, index) => "REF-0" + (index + 1));
assert.deepEqual(config.cameras.map(({ id }) => id), ids);
const sha256 = (bytes) => createHash("sha256").update(bytes).digest("hex");
const extra = values["camera-pack"] ? await readFile(resolve(values["camera-pack"])) : null;
const available = [...config.cameras, ...(extra ? JSON.parse(extra).cameras : [])];
assert.equal(new Set(available.map(({ id }) => id)).size, available.length);
const requested = values["camera-ids"]?.split(",") ?? ids;
const cameras = requested.map((id) => {
  assert.match(id, /^[a-z][a-z0-9-]+$/i);
  const camera = available.find((item) => item.id === id);
  assert.ok(camera, "Unknown camera " + id);
  return camera;
});
assert.ok(!values["seat-only"] || values["west-sofa"] || values["verify-seat"]);
assert.ok(!values["seated-pov"] || values["west-sofa"]);
assert.ok(!values["record-seat"] || values["west-sofa"]);
if (values["stage-preset"]) {
  assert.ok(["STANDBY", "LIVE", "PEAK"].includes(values["stage-preset"]));
  config.stage.preset = values["stage-preset"];
}
if (values["paired-stage"]) {
  assert.ok(!values["stage-preset"] || values["stage-preset"] === "STANDBY");
  config.stage.preset = "STANDBY";
}
const stagePresets = values["paired-stage"] ? ["STANDBY", "LIVE"] : [config.stage.preset];
const environmentScale = values["environment-scale"] === undefined ? undefined : Number(values["environment-scale"]);
assert.ok(environmentScale === undefined || [1, 0.8, 0.725, 0.65, 0.5].includes(environmentScale));
const lightingLevels = values["lighting-levels"] ? [["A", 1], ["B", .8], ["C", .65], ["D", .5]] : [[null, null]];

const archivedAssets = new Map();
const restoredCrlfAssets = [];
function revisionFile(ref, path) {
  return execFileSync("git", ["show", ref + ":public" + path], { cwd: root, maxBuffer: 32 * 1024 * 1024 });
}

async function servedAsset(path) {
  const response = await fetch(new URL(path, origin));
  assert.equal(response.status, 200, path);
  return Buffer.from(await response.arrayBuffer());
}

async function asset(path, expected) {
  assert.match(path, /^\/world\/(?:art-03\/)?[a-z0-9_-]+\.(glb|png|json|exr)$/i);
  if (!values["asset-ref"]) return servedAsset(path);
  if (!archivedAssets.has(path)) {
    const content = revisionFile(values["asset-ref"], path);
    let payload = content;
    // Older Windows manifests can pin checkout JSON bytes while Git stores LF.
    if (expected && path.endsWith(".json") && sha256(content) !== expected.sha256) {
      const windows = Buffer.from(content.toString("utf8").replace(/\r?\n/g, "\r\n"));
      if (windows.length === expected.bytes && sha256(windows) === expected.sha256) {
        payload = windows;
        restoredCrlfAssets.push(path);
      }
    }
    archivedAssets.set(path, payload);
  }
  return archivedAssets.get(path);
}

const expectedRevision = values["expected-commit"] ?? values["asset-ref"];
const expectedManifest = expectedRevision
  ? revisionFile(expectedRevision, manifestPath)
  : await readFile(values["expected-manifest"] ?? join(root, "public", manifestPath.slice(1)));
const onlineManifest = await asset(manifestPath);
assert.equal(sha256(onlineManifest), sha256(expectedManifest), "The served ART-03 manifest differs from the desired artifact.");
const manifest = JSON.parse(onlineManifest);
const liveManifestBytes = values["asset-ref"] ? await servedAsset(manifestPath) : onlineManifest;
if (values["asset-ref"]) {
  const live = JSON.parse(liveManifestBytes);
  for (const key of ["plan", "seatAnchors", "stageControls"]) {
    assert.deepEqual(live.venue[key], manifest.venue[key], "Archived and server geometry disagree: " + key);
  }
  assert.deepEqual(live.avatar, manifest.avatar, "Archived and server avatars disagree.");
}
const verifiedAssets = await Promise.all(
  [
    manifest.venue.model, manifest.venue.plan, manifest.venue.lightmap, manifest.venue.lightmapManifest,
    manifest.venue.seatAnchors, manifest.venue.stageControls, manifest.avatar.model,
    manifest.renderFinish?.hdrLightmap, ...Object.values(manifest.renderFinish?.reflectionProbes ?? {}),
  ]
    .filter(Boolean)
    .map(async ({ url, sha256: expected, bytes }) => {
      const data = await asset(url, { sha256: expected, bytes });
      assert.equal(data.length, bytes, url);
      assert.equal(sha256(data), expected, url);
      return { url, bytes, sha256: expected };
    }),
);
if (values["world-render-variants"]) {
  const bake = JSON.parse(await asset(manifest.venue.lightmapManifest.url, manifest.venue.lightmapManifest));
  const paths = [bake.hdrAtlas && (bake.hdrAtlas.startsWith("/") ? bake.hdrAtlas : "/world/" + bake.hdrAtlas),
    ...Object.values(bake.probes ?? {})].filter(Boolean);
  for (const url of new Set(paths)) {
    if (verifiedAssets.some((item) => item.url === url)) continue;
    const data = await asset(url);
    verifiedAssets.push({ url, bytes: data.length, sha256: sha256(data), hashPinnedInRelease: false });
  }
}

await mkdir(output, { recursive: true });
const browser = await chromium.launch({
  channel: values.channel, headless: true,
  args: ["--enable-unsafe-swiftshader", "--disable-background-networking"],
});
const context = await browser.newContext({
  viewport: config.viewport,
  deviceScaleFactor: 1,
  locale: "en-US",
  reducedMotion: "no-preference",
  serviceWorkers: "block",
});
try {
  await context.route("**/*", (route) => {
    const target = new URL(route.request().url());
    if (target.origin === origin.origin && archivedAssets.has(target.pathname)) {
      const types = { ".json": "application/json", ".glb": "model/gltf-binary", ".png": "image/png", ".exr": "image/x-exr" };
      const type = types[target.pathname.slice(target.pathname.lastIndexOf("."))];
      return route.fulfill({ body: archivedAssets.get(target.pathname), contentType: type });
    }
    return target.origin === origin.origin || ["data:", "blob:"].includes(target.protocol)
      ? route.continue()
      : route.abort();
  });
  const name = "Local camera review";
  const signup = await context.request.post(new URL("/api/auth/sign-up/email", origin).href, {
    headers: { Origin: origin.origin },
    data: { name, email: "camera-review-" + randomUUID() + "@example.test", password: "LocalCamera!" + randomUUID() },
    timeout: 90_000,
  });
  assert.equal(signup.status(), 200, "Local Better Auth registration failed.");
  const identityResponse = await context.request.get(new URL("/api/venue/identity", origin).href);
  assert.equal(identityResponse.status(), 200);
  const identity = await identityResponse.json();
  assert.equal(identity.mode, "local");
  assert.equal(identity.identity.displayName, name);

  const page = await context.newPage();
  const errors = [];
  const shaderErrors = [];
  page.on("pageerror", ({ message }) => errors.push(message));
  page.on("console", (message) => {
    if (message.type() === "error" && /Shader Error|Fragment shader is not compiled/i.test(message.text())) {
      shaderErrors.push(message.text());
    }
  });
  const response = await page.goto(new URL("/venue?worldDiagnostics=1", origin).href, { timeout: 90_000 });
  assert.equal(response.status(), 200);
  await page.waitForFunction((id) => {
    const state = window.venueRenderSnapshot?.();
    return state?.ready && state.player?.id === id
      && document.querySelector('[data-world-connection="connected"]')
      && typeof window.setVenueCameraPreview === "function"
      && typeof window.setVenueStagePreview === "function";
  }, identity.identity.publicId, { timeout: 90_000 }).catch(async (error) => {
    const status = await page.evaluate(() => {
      const state = window.venueRenderSnapshot?.();
      return { ready: state?.ready, loadError: state?.loadError, player: Boolean(state?.player),
        connection: document.querySelector("[data-world-connection]")?.getAttribute("data-world-connection") };
    });
    throw new Error("Venue failed to become ready: " + JSON.stringify({ status, errors }), { cause: error });
  });
  await page.getByTestId("world-panel-settings").click();
  await page.getByTestId("world-quality").selectOption(values.quality);
  await page.getByTestId("world-dock-close").click();
  await page.waitForFunction((quality) => window.venueRenderSnapshot().quality === quality, values.quality);

  const canvas = page.getByTestId("world-play-canvas");
  const canvasOnly = { scale: "css", style: "body *:not(:has(canvas)):not(canvas) { visibility: hidden !important; }" };
  const fixedStage = Boolean(values["freeze-stage-phase"] || values["freeze-phase"] || values["paired-stage"]);
  if (fixedStage) assert.ok(await page.evaluate(() => window.setVenueStagePreview.length >= 3));
  const screenshots = [];
  const frames = values["seat-only"] || values["diagnostics-only"] ? [] : stagePresets.flatMap((preset) =>
    lightingLevels.flatMap(([lightingLevel, scale]) => cameras.map((camera) => ({ preset, lightingLevel, scale, camera }))));
  let previousPreset;
  for (const { preset, lightingLevel, scale, camera } of frames) {
    const stage = { ...config.stage, preset };
    const shotEnvironment = scale ?? environmentScale;
    const startedFrame = await page.evaluate(({ camera, stage, scale, freezePhase }) => {
      if (scale !== undefined) window.setVenueEnvironmentPreview(scale);
      window.setVenueCameraPreview(camera.position, camera.target, camera.fov);
      window.setVenueStagePreview(stage.preset, stage.pattern, freezePhase ? stage.sampleSeconds : undefined);
      return window.venueRenderSnapshot().frames;
    }, { camera, stage, scale: shotEnvironment, freezePhase: fixedStage });
    if (fixedStage && previousPreset !== preset) {
      await page.waitForTimeout(3200);
      previousPreset = preset;
    }
    await page.waitForFunction(({ preset, pattern, sampleSeconds, startedFrame }) => {
      const state = window.venueRenderSnapshot();
      const stage = state.stage;
      return state.frames > startedFrame + 1 && stage?.preset === preset
        && stage.pattern === pattern && stage.elapsedSeconds >= sampleSeconds;
    }, { ...stage, startedFrame }, { timeout: 12_000 });
    const before = await page.evaluate(() => window.venueRenderSnapshot());
    const filename = (values["paired-stage"] ? preset + "-" : "") + (lightingLevel ? lightingLevel + "-" : "") + camera.id + ".png";
    const bytes = await canvas.screenshot({ ...canvasOnly, path: join(output, filename) });
    const after = await page.evaluate(() => window.venueRenderSnapshot());
    assert.equal(after.stage.preset, preset);
    assert.equal(after.stage.pattern, stage.pattern);
    if (fixedStage) assert.deepEqual([before.stage.elapsedSeconds, after.stage.elapsedSeconds],
      [config.stage.sampleSeconds, config.stage.sampleSeconds]);
    if (values.quality === "high") {
      assert.deepEqual(after.drawingBuffer, [config.viewport.width, config.viewport.height]);
    }
    screenshots.push({
      ...camera,
      image: filename,
      sha256: sha256(bytes),
      buffer: after.drawingBuffer,
      stageElapsedSeconds: [before.stage.elapsedSeconds, after.stage.elapsedSeconds],
      ...(values["paired-stage"] && { stagePreset: after.stage.preset }),
      ...(after.zoneReflections && { zoneReflections: after.zoneReflections }),
      ...(after.lightmap?.atlasMode && { atlasMode: after.lightmap.atlasMode }),
      ...(after.stageDetailLod && { stageDetailLod: after.stageDetailLod }),
      ...(lightingLevel && { lightingLevel, scale }),
      ...(shotEnvironment !== undefined && {
        environmentScale: shotEnvironment, roomEnvironmentIntensity: after.roomEnvironmentIntensity,
      }),
    });
    console.log(filename + " " + camera.view);
  }
  await page.evaluate((scale) => {
    if (window.setVenueEnvironmentPreview) window.setVenueEnvironmentPreview(scale ?? 1);
    window.setVenueCameraPreview(null);
    window.setVenueStagePreview(null);
  }, environmentScale);
  assert.deepEqual(errors, [], "The real /venue should not report an uncaught page error.");
  if (values["strict-rendering"]) {
    assert.deepEqual(shaderErrors, [], "The real /venue should compile the shaders used by the capture.");
  }
  const gpu = await canvas.evaluate((element) => {
    const gl = element.getContext("webgl2");
    const extension = gl.getExtension("WEBGL_debug_renderer_info");
    return gl.getParameter(extension?.UNMASKED_RENDERER_WEBGL ?? gl.RENDERER);
  });
  const loadedBundles = await page.evaluate(() => [...new Set(performance.getEntriesByType("resource")
    .map(({ name }) => new URL(name))
    .filter(({ origin, pathname }) => origin === location.origin && /^\/_next\/static\/.*\.js$/.test(pathname))
    .map(({ pathname }) => pathname))].sort());
  const evidence = {
    route: "/venue?worldDiagnostics=1",
    authentication: "One real local Better Auth account",
    expectedCommit: expectedRevision ?? null,
    ...(values["asset-ref"] && {
      artifactMode: "Archived exact assets replayed under a compatible loopback diagnostic renderer",
      rendererServedManifestSha256: sha256(liveManifestBytes),
      archiveCommit: execFileSync("git", ["rev-parse", values["asset-ref"]], { cwd: root }).toString().trim(),
      ...(restoredCrlfAssets.length && { restoredCrlfAssets }),
    }),
    verifiedManifestSha256: sha256(onlineManifest),
    verifiedAssets,
    cameraConfigSha256: sha256(configBytes),
    ...(extra && { extraCameraConfigSha256: sha256(extra) }),
    viewport: config.viewport,
    quality: values.quality,
    ...(environmentScale !== undefined && { environmentScale }),
    browser: values.channel + " " + browser.version(),
    gpu,
    loadedBundles,
    loadedBundlesSha256: sha256(loadedBundles.join("\n")),
    stage: config.stage,
    ...(values["paired-stage"] && { stagePresets }),
    frozenStagePhase: fixedStage,
    shaderErrors,
    screenshots,
  };
  if (!values["seat-only"] && !values["diagnostics-only"]) {
    await writeFile(join(output, "capture.json"), JSON.stringify(evidence, null, 2) + "\n");
  }
  if (values["refine-diagnostics"]) {
    const { captureRefineDiagnostics } = await import("../world-blender-01/refine-diagnostics.mjs");
    await captureRefineDiagnostics({ page, canvas, canvasOnly, output, available, evidence, mode: values["refine-diagnostics"] });
    assert.deepEqual(errors, [], "The diagnostic route should not report uncaught errors.");
    if (values["strict-rendering"]) assert.deepEqual(shaderErrors, [], "The diagnostic shaders must compile.");
  }
  if (values["finish-diagnostics"]) {
    const { captureFinishDiagnostics } = await import("../world-blender-01/finish-diagnostics.mjs");
    await captureFinishDiagnostics({ page, canvas, canvasOnly, output, available, evidence });
    assert.deepEqual(errors, [], "The finishing diagnostic route should not report uncaught errors.");
    if (values["strict-rendering"]) assert.deepEqual(shaderErrors, [], "The finishing diagnostic shaders must compile.");
  }
  if (values["world-render-variants"]) {
    const { captureRenderVariants } = await import("../world-render-01/capture-render-variants.mjs");
    await captureRenderVariants({ page, canvas, canvasOnly, output, available, evidence });
    assert.deepEqual(errors, [], "The renderer variants should not report uncaught page errors.");
    if (values["strict-rendering"]) assert.deepEqual(shaderErrors, [], "The renderer variants must compile.");
  }
  if (values["gate-f-sampling"]) {
    const { captureGateFSampling } = await import("../world-render-01/capture-gate-f-sampling.mjs");
    await captureGateFSampling({ page, canvas, canvasOnly, output, available, evidence });
    assert.deepEqual(errors, [], "The sampling review should not report uncaught page errors.");
    if (values["strict-rendering"]) assert.deepEqual(shaderErrors, [], "The sampling review shaders must compile.");
  }
  if (values["record-stage"]) {
    if (environmentScale !== undefined) {
      await page.evaluate((scale) => window.setVenueEnvironmentPreview(scale), environmentScale);
    }
    const stageVideo = await recordStage(page, config.cameras.find(({ id }) => id === "REF-02"), output);
    if (environmentScale !== undefined) {
      stageVideo.environmentScale = environmentScale;
      stageVideo.roomEnvironmentIntensity = await page.evaluate(() => window.venueRenderSnapshot().roomEnvironmentIntensity);
    }
    await writeFile(join(output, "stage-motion.json"), JSON.stringify(stageVideo, null, 2) + "\n");
    console.log(stageVideo.image + " " + stageVideo.seconds + " seconds");
  }
  if (values["verify-seat"]) {
    const anchors = JSON.parse(await asset(manifest.venue.seatAnchors.url));
    const seat = await verifySeatedView(page, identity.identity.publicId, anchors);
    await writeFile(join(output, "seat-native.json"), JSON.stringify(seat, null, 2) + "\n");
    console.log(seat.seatId + " native E sit and stand");
  }
  if (values["west-sofa"]) {
    const anchors = JSON.parse(await asset(manifest.venue.seatAnchors.url));
    const camera = available.find(({ id }) => id === "Lounge-Seated");
    assert.ok(camera, "Pass the pilot camera pack for the WestSofa3 seat capture.");
    const seatId = "WestSofa3-01";
    let video;
    const seat = await verifySeatedView(page, identity.identity.publicId, anchors, {
      seatId, waypoints: [["y", -1.075], ["x", -5.0], ["x", -6.6], ["x", -7.5], ["x", -8.35], ["x", -9.0]],
      async beforeSit() {
        if (!values["record-seat"]) return;
        await page.evaluate(({ stage, scale, fixed }) => {
          if (scale !== undefined) window.setVenueEnvironmentPreview(scale);
          window.setVenueStagePreview(stage.preset, stage.pattern, fixed ? stage.sampleSeconds : undefined);
        }, { stage: config.stage, scale: environmentScale, fixed: fixedStage });
        await startSeatRecording(page, camera, seatId);
      },
      async capture() {
        const scheduledFrame = await page.evaluate(({ position, target, fov, stage, environmentScale, fixedStage }) => {
          if (environmentScale !== undefined) window.setVenueEnvironmentPreview(environmentScale);
          window.setVenueCameraPreview(position, target, fov);
          window.setVenueStagePreview(stage.preset, stage.pattern, fixedStage ? stage.sampleSeconds : undefined);
          return window.venueRenderSnapshot().frames;
        }, { ...camera, stage: config.stage, environmentScale, fixedStage });
        if (fixedStage) await page.waitForFunction((frame) => window.venueRenderSnapshot().frames > frame + 1, scheduledFrame);
        await page.waitForFunction((stage) => window.venueRenderSnapshot().stage?.elapsedSeconds >= stage.sampleSeconds, config.stage);
        const image = camera.id + ".png";
        const bytes = await canvas.screenshot({ ...canvasOnly, path: join(output, image) });
        const state = await page.evaluate(() => window.venueRenderSnapshot());
        if (fixedStage) assert.equal(state.stage.elapsedSeconds, config.stage.sampleSeconds);
        const lighting = environmentScale === undefined ? {} : {
          environmentScale, roomEnvironmentIntensity: state.roomEnvironmentIntensity,
        };
        const capture = { ...camera, image, sha256: sha256(bytes), stageElapsedSeconds: state.stage.elapsedSeconds, ...lighting };
        if (values["record-seat"]) await page.waitForTimeout(1100);
        if (values["seated-pov"]) {
          const original = config.cameras.find(({ id }) => id === "REF-06");
          const pov = { ...original, id: "Lounge-Seated-POV" };
          const seatedFrame = await page.evaluate(({ position, target, fov }) => {
            window.pauseVenueSeatRecording?.(true);
            window.setVenueCameraPreview(position, target, fov);
            return window.venueRenderSnapshot().frames;
          }, pov);
          await page.waitForFunction((frame) => {
            const render = window.venueRenderSnapshot();
            return render.frames > frame + 1 && render.player.seat?.seatId === "WestSofa3-01"
              && render.player.seat?.phase === "seated";
          }, seatedFrame);
          const image = pov.id + ".png";
          const data = await canvas.screenshot({ ...canvasOnly, path: join(output, image) });
          const phase = await page.evaluate(() => window.venueRenderSnapshot().stage.elapsedSeconds);
          if (fixedStage) assert.equal(phase, config.stage.sampleSeconds);
          capture.seatedPov = { ...pov, image, sha256: sha256(data), stageElapsedSeconds: phase, ...lighting };
          if (values["record-seat"]) {
            const restoredFrame = await page.evaluate(({ position, target, fov }) => {
              window.setVenueCameraPreview(position, target, fov);
              return window.venueRenderSnapshot().frames;
            }, camera);
            await page.waitForFunction((frame) => window.venueRenderSnapshot().frames > frame + 1, restoredFrame);
            await page.evaluate(() => window.pauseVenueSeatRecording(false));
          }
        }
        return capture;
      },
      async afterStand() {
        if (values["record-seat"]) video = await finishSeatRecording(page, output, seatId, camera);
      },
    });
    if (video) {
      await writeFile(join(output, "seated-motion.json"), JSON.stringify({ ...video, serverPhases: seat.serverPhases }, null, 2) + "\n");
      console.log(video.image + " " + video.seconds.toFixed(3) + " seconds");
    }
    await writeFile(join(output, "west-sofa-seat.json"), JSON.stringify(seat, null, 2) + "\n");
    console.log(seat.seatId + " native E sit and stand");
  }
} finally {
  await context.close();
  await browser.close();
}
