import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { createHash, randomUUID } from "node:crypto";
import { mkdir, readFile, writeFile } from "node:fs/promises";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { parseArgs } from "node:util";
import { chromium } from "playwright";
import { recordStage } from "./record-stage.mjs";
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
    channel: { type: "string", default: "chrome" },
    "verify-seat": { type: "boolean" },
    "record-stage": { type: "boolean" },
    "camera-pack": { type: "string" },
    "camera-ids": { type: "string" },
    "stage-preset": { type: "string" },
    "lighting-levels": { type: "boolean" },
    "west-sofa": { type: "boolean" },
    "seat-only": { type: "boolean" },
    "strict-rendering": { type: "boolean" },
  },
});
assert.ok(["low", "balanced", "high", "auto"].includes(values.quality));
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
if (values["stage-preset"]) {
  assert.ok(["STANDBY", "LIVE", "PEAK"].includes(values["stage-preset"]));
  config.stage.preset = values["stage-preset"];
}
const lightingLevels = values["lighting-levels"] ? [["A", 1], ["B", .8], ["C", .65], ["D", .5]] : [[null, null]];

async function asset(path) {
  assert.match(path, /^\/world\/(?:art-03\/)?[a-z0-9_-]+\.(glb|png|json)$/i);
  const response = await fetch(new URL(path, origin));
  assert.equal(response.status, 200, path);
  return Buffer.from(await response.arrayBuffer());
}

const expectedManifest = values["expected-commit"]
  ? execFileSync("git", ["show", values["expected-commit"] + ":public" + manifestPath], { cwd: root })
  : await readFile(join(root, "public", manifestPath.slice(1)));
const onlineManifest = await asset(manifestPath);
assert.equal(sha256(onlineManifest), sha256(expectedManifest), "The served ART-03 manifest differs from the desired artifact.");
const manifest = JSON.parse(onlineManifest);
const verifiedAssets = await Promise.all(
  [
    manifest.venue.model, manifest.venue.plan, manifest.venue.lightmap, manifest.venue.lightmapManifest,
    manifest.venue.seatAnchors, manifest.venue.stageControls, manifest.avatar.model,
  ]
    .map(async ({ url, sha256: expected, bytes }) => {
      const data = await asset(url);
      assert.equal(data.length, bytes, url);
      assert.equal(sha256(data), expected, url);
      return { url, bytes, sha256: expected };
    }),
);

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
  const screenshots = [];
  const frames = values["seat-only"] ? [] : lightingLevels.flatMap(([lightingLevel, scale]) =>
    cameras.map((camera) => ({ lightingLevel, scale, camera })));
  for (const { lightingLevel, scale, camera } of frames) {
    await page.evaluate(({ camera, stage, scale }) => {
      if (scale !== null) window.setVenueEnvironmentPreview(scale);
      window.setVenueCameraPreview(camera.position, camera.target, camera.fov);
      window.setVenueStagePreview(stage.preset, stage.pattern);
    }, { camera, stage: config.stage, scale });
    await page.waitForFunction(({ preset, pattern, sampleSeconds }) => {
      const stage = window.venueRenderSnapshot().stage;
      return stage?.preset === preset && stage.pattern === pattern && stage.elapsedSeconds >= sampleSeconds;
    }, config.stage, { timeout: 12_000 });
    const before = await page.evaluate(() => window.venueRenderSnapshot());
    const filename = (lightingLevel ? lightingLevel + "-" : "") + camera.id + ".png";
    const bytes = await canvas.screenshot({ ...canvasOnly, path: join(output, filename) });
    const after = await page.evaluate(() => window.venueRenderSnapshot());
    if (values.quality === "high") {
      assert.deepEqual(after.drawingBuffer, [config.viewport.width, config.viewport.height]);
    }
    screenshots.push({
      ...camera,
      image: filename,
      sha256: sha256(bytes),
      buffer: after.drawingBuffer,
      stageElapsedSeconds: [before.stage.elapsedSeconds, after.stage.elapsedSeconds],
      ...(lightingLevel && { lightingLevel, scale, roomEnvironmentIntensity: after.roomEnvironmentIntensity }),
    });
    console.log(filename + " " + camera.view);
  }
  await page.evaluate(() => {
    if (window.setVenueEnvironmentPreview) window.setVenueEnvironmentPreview(1);
    window.setVenueCameraPreview(null);
    window.setVenueStagePreview(null);
  });
  assert.deepEqual(errors, [], "The real /venue should not report an uncaught page error.");
  if (values["strict-rendering"]) {
    assert.deepEqual(shaderErrors, [], "The real /venue should compile the shaders used by the capture.");
  }
  const gpu = await canvas.evaluate((element) => {
    const gl = element.getContext("webgl2");
    const extension = gl.getExtension("WEBGL_debug_renderer_info");
    return gl.getParameter(extension?.UNMASKED_RENDERER_WEBGL ?? gl.RENDERER);
  });
  const evidence = {
    route: "/venue?worldDiagnostics=1",
    authentication: "One real local Better Auth account",
    expectedCommit: values["expected-commit"] ?? null,
    verifiedManifestSha256: sha256(onlineManifest),
    verifiedAssets,
    cameraConfigSha256: sha256(configBytes),
    ...(extra && { extraCameraConfigSha256: sha256(extra) }),
    viewport: config.viewport,
    quality: values.quality,
    browser: values.channel + " " + browser.version(),
    gpu,
    stage: config.stage,
    shaderErrors,
    screenshots,
  };
  if (!values["seat-only"]) {
    await writeFile(join(output, "capture.json"), JSON.stringify(evidence, null, 2) + "\n");
  }
  if (values["record-stage"]) {
    const stageVideo = await recordStage(page, config.cameras.find(({ id }) => id === "REF-02"), output);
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
    const seat = await verifySeatedView(page, identity.identity.publicId, anchors, {
      seatId: "WestSofa3-01", waypoints: [["y", -1.075], ["x", -5.0], ["x", -6.6], ["x", -7.5], ["x", -8.35], ["x", -9.0]],
      async capture() {
        await page.evaluate(({ position, target, fov, stage }) => {
          window.setVenueCameraPreview(position, target, fov);
          window.setVenueStagePreview(stage.preset, stage.pattern);
        }, { ...camera, stage: config.stage });
        await page.waitForFunction((stage) => window.venueRenderSnapshot().stage?.elapsedSeconds >= stage.sampleSeconds, config.stage);
        const image = camera.id + ".png";
        const bytes = await canvas.screenshot({ ...canvasOnly, path: join(output, image) });
        return { ...camera, image, sha256: sha256(bytes) };
      },
    });
    await writeFile(join(output, "west-sofa-seat.json"), JSON.stringify(seat, null, 2) + "\n");
    console.log(seat.seatId + " native E sit and stand");
  }
} finally {
  await context.close();
  await browser.close();
}
