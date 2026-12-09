import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { writeFile } from "node:fs/promises";
import { join } from "node:path";
import { floorMeasure, floorRegion } from "../world-blender-01/finish-diagnostics.mjs";

const reflectionViews = ["REF-02", "REF-07", "Lounge-Cushions", "Lounge-Table", "Floor-Highlights"];
const atlasViews = ["REF-04", "Lounge-Cushions", "Lounge-Table"];
const reflectionCases = [
  { id: "full", preview: {}, cameras: reflectionViews },
  { id: "no-probes", preview: { probes: false }, cameras: reflectionViews },
  { id: "no-floor", preview: { floor: false }, cameras: reflectionViews },
  { id: "no-led-floor", ledFloor: false, cameras: reflectionViews },
  { id: "no-reflections", preview: { probes: false, floor: false }, ledFloor: false, cameras: reflectionViews },
];

function visualReadout(state) {
  return Object.fromEntries(Object.entries(state).filter(([key]) => /reflection|lightmap|lighting/i.test(key)));
}

export async function captureRenderVariants({ page, canvas, canvasOnly, output, available, evidence }) {
  assert.equal(evidence.quality, "high");
  assert.equal(evidence.environmentScale, 0.8);
  const supported = await page.evaluate(() => ({
    reflection: typeof window.setVenueReflectionPreview === "function",
    hdr: typeof window.setVenueHDRLightmapPreview === "function",
    rawAtlas: typeof window.setVenueLightmapPreview === "function",
  }));
  assert.ok(supported.reflection, "The local candidate must expose independent probe and floor controls.");
  const initialState = await page.evaluate(() => window.venueRenderSnapshot());
  const defaultAtlas = initialState.lightmap?.atlasMode;
  const hdrArtifact = evidence.verifiedAssets.some(({ url }) => url.endsWith(".exr"));
  const hdrCases = supported.hdr && hdrArtifact ? [
    { id: "png-preview", hdr: false, cameras: atlasViews },
    { id: "exr-preview", hdr: true, cameras: atlasViews },
  ] : [];
  const cases = [...reflectionCases, ...hdrCases, ...(supported.rawAtlas ? [
    { id: "raw-lightmap", rawAtlas: true, preview: { probes: false, floor: false },
      ledFloor: false, ...(hdrCases.length && { hdr: defaultAtlas === "HDR" }), cameras: atlasViews },
  ] : [])];
  const liveViews = ["REF-02", "REF-07", "Floor-Highlights"];
  const captures = cases.flatMap((variant) => variant.cameras.map((id) => ({
    variant, id, preset: liveViews.includes(id) ? "LIVE" : "STANDBY",
  }))).sort((a, b) => b.preset.localeCompare(a.preset));
  const results = [];
  let previousPreset;
  try {
    for (const { id, variant, preset } of captures) {
      const camera = available.find((item) => item.id === id);
      assert.ok(camera, "Unknown renderer comparison camera " + id);
      const from = await page.evaluate(async ({ variant, camera, preset }) => {
        window.setVenueEnvironmentPreview(0.8);
        window.setVenueReflectionPreview(variant.preview ?? {});
        window.setVenueFloorReflections(variant.ledFloor ?? true);
        if (variant.hdr !== undefined) await window.setVenueHDRLightmapPreview(variant.hdr);
        window.setVenueLightmapPreview?.(Boolean(variant.rawAtlas));
        window.setVenueCameraPreview(camera.position, camera.target, camera.fov);
        window.setVenueStagePreview(preset, "Energy Flow", 3.2);
        return window.venueRenderSnapshot().frames;
      }, { variant, camera, preset });
      if (previousPreset !== preset) await page.waitForTimeout(2600);
      previousPreset = preset;
      await page.waitForFunction(({ from, preset }) => {
        const state = window.venueRenderSnapshot();
        return state.frames > from + 3 && state.stage?.preset === preset && state.stage.elapsedSeconds === 3.2;
      }, { from, preset }, { timeout: 20_000 });
      const image = variant.id + "-" + id + ".png";
      const data = await canvas.screenshot({ ...canvasOnly, path: join(output, image) });
      const state = await page.evaluate(() => window.venueRenderSnapshot());
      assert.deepEqual(state.drawingBuffer, [evidence.viewport.width, evidence.viewport.height]);
      assert.equal(state.stage.elapsedSeconds, 3.2);
      assert.equal(state.stage.preset, preset);
      assert.equal(state.stage.pattern, "Energy Flow");
      assert.ok(Math.abs(state.roomEnvironmentIntensity - 0.1792) < 0.00001);
      if (variant.preview?.probes === false) assert.equal(state.zoneReflections?.active, false, image);
      if (variant.preview?.floor === false) assert.equal(state.zoneReflections?.floor, false, image);
      if (variant.hdr !== undefined) assert.equal(state.lightmap?.atlasMode, variant.hdr ? "HDR" : "LDR", image);
      if (variant.rawAtlas) assert.equal(state.lightmapOnly, true, image);
      results.push({ image, variant: variant.id, camera, preset, phase: state.stage.elapsedSeconds,
        sha256: createHash("sha256").update(data).digest("hex"), requested: variant,
        viewport: state.drawingBuffer, runtimeDiagnostics: visualReadout(state),
        ...(id === "REF-07" && { floorRegion: await floorMeasure(data) }) });
      console.log(image);
    }
  } finally {
    await page.evaluate(async (atlas) => {
      if (atlas) await window.setVenueHDRLightmapPreview(atlas === "HDR");
      window.setVenueReflectionPreview({});
      window.setVenueFloorReflections(true);
      window.setVenueLightmapPreview?.(false);
      window.setVenueCameraPreview(null);
      window.setVenueStagePreview(null);
    }, hdrCases.length ? defaultAtlas : null);
  }
  await writeFile(join(output, "world-render-variants.json"), JSON.stringify({
    verifiedManifestSha256: evidence.verifiedManifestSha256, environmentScale: evidence.environmentScale,
    gpu: evidence.gpu, supported, hdrArtifact, djFloorRegion: floorRegion,
    defaultDiagnostics: visualReadout(initialState), screenshots: results,
  }, null, 2) + "\n");
}
