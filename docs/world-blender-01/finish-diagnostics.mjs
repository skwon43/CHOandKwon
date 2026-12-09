import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { writeFile } from "node:fs/promises";
import { join } from "node:path";
import sharp from "sharp";

const phases = [0.8, 3.2, 6.4, 9.6, 12.8, 19.2];
const effectCases = [
  { id: "DJ-NoShafts", beams: false },
  { id: "DJ-NoReflection", reflections: false },
  { id: "DJ-NoPools", pools: false },
  { id: "DJ-NoPhysicalSpots", spots: false },
  { id: "DJ-NoProceduralLED", display: false },
  { id: "DJ-NoReflectionSpotsOrPools", reflections: false, spots: false, pools: false },
];
const loungeCases = [
  { id: "Lounge-Composite" },
  { id: "Lounge-BaseColor", review: { baseColorOnly: true }, isolate: true },
  { id: "Lounge-RawAtlas", lightmapOnly: true, isolate: true },
  { id: "Lounge-BakedMaterial", review: { environment: "off", directLights: false, emissive: false, transparent: false }, isolate: true },
  { id: "Lounge-MinusLightmap", review: { lightmap: false } },
  { id: "Lounge-MinusEnvironment", review: { environment: "off" } },
  { id: "Lounge-EnvironmentDiffuse", review: { environment: "diffuse" } },
  { id: "Lounge-EnvironmentSpecular", review: { environment: "specular" } },
  { id: "Lounge-MinusDirectLight", review: { directLights: false } },
  { id: "Lounge-MinusEmissive", review: { emissive: false } },
  { id: "Lounge-MinusTransparent", review: { transparent: false } },
  { id: "Lounge-MinusToneMapping", review: { toneMapping: false } },
  { id: "Lounge-MinusAvatars", review: { avatars: false } },
];
export const floorRegion = { left: .29, top: .52, width: .42, height: .20, nearWhiteMinRgb: 245 };
const hash = (data) => createHash("sha256").update(data).digest("hex");

export async function floorMeasure(bytes) {
  const frame = sharp(bytes);
  const { width, height } = await frame.metadata();
  const region = {
    left: Math.round(width * floorRegion.left), top: Math.round(height * floorRegion.top),
    width: Math.round(width * floorRegion.width), height: Math.round(height * floorRegion.height),
  };
  const pixels = await frame.extract(region).removeAlpha().toColourspace("srgb").raw().toBuffer();
  const histogram = new Array(256).fill(0);
  let nearWhitePixels = 0;
  for (let i = 0; i < pixels.length; i += 3) {
    const rgb = [pixels[i], pixels[i + 1], pixels[i + 2]];
    if (Math.min(...rgb) >= floorRegion.nearWhiteMinRgb) nearWhitePixels++;
    const luma = Math.round(rgb[0] * .2126 + rgb[1] * .7152 + rgb[2] * .0722);
    histogram[luma]++;
  }
  const count = pixels.length / 3;
  const nth = (percentile) => {
    let sum = 0;
    return histogram.findIndex((value) => {
      sum += value;
      return sum >= count * percentile;
    });
  };
  return { pixels: count, nearWhitePixels, nearWhitePercent: nearWhitePixels * 100 / count,
    sRgbLumaP95: nth(.95), sRgbLumaP99: nth(.99) };
}

export async function captureFinishDiagnostics({ page, canvas, canvasOnly, available, evidence, output }) {
  await page.evaluate(() => {
    for (const name of ["setVenueRenderReview", "setVenueLightmapPreview", "setVenueFloorPoolsPreview",
      "setVenueFloorReflections", "setVenueStageEffects", "venueMaterialSnapshot"]) {
      if (typeof window[name] !== "function") throw new Error("Missing finishing diagnostic: " + name);
    }
  });
  assert.equal(evidence.environmentScale, .8);
  const phasesForDj = [
    { id: "DJ-Standby", preset: "STANDBY", phase: 3.2 },
    ...phases.map((phase) => ({ id: "DJ-Live-" + phase.toFixed(1), preset: "LIVE", phase })),
    { id: "DJ-Peak", preset: "PEAK", phase: 3.2 },
    ...effectCases.map((item) => ({ ...item, preset: "LIVE", phase: 3.2 })),
  ];
  const variants = [
    ...phasesForDj.map((item) => ({ ...item, cameraId: "REF-07" })),
    { id: "Hall-Live", cameraId: "REF-02", preset: "LIVE", phase: 3.2 },
    ...loungeCases.map((item) => ({ ...item, cameraId: "Lounge-Table", preset: "STANDBY", phase: 3.2 })),
  ];
  const results = [];
  let previousPreset;
  const pattern = "Energy Flow";
  try {
    for (const row of variants) {
      const camera = available.find(({ id }) => id === row.cameraId);
      assert.ok(camera, "Missing fixed camera: " + row.cameraId);
      const settings = {
        review: row.isolate ? { ...row.review, avatars: false } : row.review ?? null,
        lightmapOnly: row.lightmapOnly ?? false,
        beams: row.beams ?? !row.isolate,
        spots: row.spots ?? !row.isolate,
        pools: row.pools ?? !row.isolate,
        reflections: row.reflections ?? !row.isolate,
        display: row.display ?? !row.isolate,
      };
      const priorFrame = await page.evaluate(({ camera, row, pattern, settings }) => {
        window.setVenueRenderReview(settings.review);
        window.setVenueLightmapPreview(settings.lightmapOnly);
        window.setVenueEnvironmentPreview(.8);
        window.setVenueStageEffects({ beams: settings.beams, spotlights: settings.spots, display: settings.display });
        window.setVenueFloorPoolsPreview(settings.pools);
        window.setVenueFloorReflections(settings.reflections);
        window.setVenueCameraPreview(camera.position, camera.target, camera.fov);
        window.setVenueStagePreview(row.preset, pattern, row.phase);
        return window.venueRenderSnapshot().frames;
      }, { camera, row, pattern, settings });
      if (previousPreset !== row.preset) await page.waitForTimeout(3200);
      previousPreset = row.preset;
      await page.waitForFunction(({ row, priorFrame }) => {
        const frame = window.venueRenderSnapshot();
        return frame.frames > priorFrame + 3 && frame.stage?.preset === row.preset &&
          frame.stage.elapsedSeconds === row.phase;
      }, { row, priorFrame }, { timeout: 18_000 });
      const name = row.id + ".png";
      const bytes = await canvas.screenshot({ ...canvasOnly, path: join(output, name) });
      const view = await page.evaluate(() => window.venueRenderSnapshot());
      assert.deepEqual(view.drawingBuffer, [evidence.viewport.width, evidence.viewport.height], name);
      assert.equal(view.stage.elapsedSeconds, row.phase, name);
      assert.equal(view.stage.pattern, pattern, name);
      assert.equal(view.stage.effects.beams, settings.beams, name);
      assert.equal(view.stage.effects.spotlights, settings.spots, name);
      assert.equal(view.stage.effects.display, settings.display, name);
      assert.equal(view.lightmapOnly, settings.lightmapOnly, name);
      if (!settings.pools) assert.equal(view.stage.pools, 0, name);
      if (!settings.spots) assert.equal(view.stage.spotlights, 0, name);
      if (!settings.beams) assert.equal(view.stage.beams, 0, name);
      if (settings.review) assert.deepEqual(view.renderReview, settings.review, name);
      const capture = {
        image: name, sha256: hash(bytes), camera, viewport: view.drawingBuffer,
        stage: view.stage, settings, roomEnvironmentIntensity: view.roomEnvironmentIntensity,
      };
      if (row.cameraId === "REF-07") capture.floorRegion = await floorMeasure(bytes);
      if (row.id === "Lounge-Composite" || settings.lightmapOnly || row.id === "Lounge-BakedMaterial") {
        capture.materials = await page.evaluate(() => window.venueMaterialSnapshot());
        assert.ok(capture.materials?.materials.length > 0, name);
      }
      results.push(capture);
      console.log(name + " / " + row.preset + " at " + row.phase);
    }
  } finally {
    await page.evaluate(() => {
      window.setVenueRenderReview(null);
      window.setVenueLightmapPreview(false);
      window.setVenueEnvironmentPreview(.8);
      window.setVenueStageEffects(true);
      window.setVenueFloorPoolsPreview(null);
      window.setVenueFloorReflections(true);
      window.setVenueCameraPreview(null);
      window.setVenueStagePreview(null);
    });
  }
  const { screenshots: _screenshots, ...metadata } = evidence;
  await writeFile(join(output, "finish-diagnostics.json"), JSON.stringify({
    ...metadata, floorRegion, phases, screenshots: results,
  }, null, 2) + "\n");
}
