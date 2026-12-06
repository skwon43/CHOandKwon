import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { writeFile } from "node:fs/promises";
import { join } from "node:path";

const djCases = [
  { label: "DJ-Standby", preset: "STANDBY" },
  { label: "DJ-Live", preset: "LIVE" },
  { label: "DJ-Live-NoReflection", preset: "LIVE", reflections: false },
  { label: "DJ-Live-NoStageSpotsOrPools", preset: "LIVE", spots: false, pools: false },
  { label: "DJ-Live-NoReflectionSpotsOrPools", preset: "LIVE", reflections: false, spots: false, pools: false },
];
const separateDjCases = [
  { label: "DJ-Live-NoProjectedPools", preset: "LIVE", pools: false },
  { label: "DJ-Live-NoPhysicalSpots", preset: "LIVE", spots: false, pools: true },
  { label: "DJ-Live-NoShafts", preset: "LIVE", beams: false },
];
const environmentCases = [
  { label: "Env-80", environment: 0.8 },
  { label: "Env-72.5", environment: 0.725 },
  { label: "Env-65", environment: 0.65 },
];
const defaultLightmapViews = ["Lounge-Cushions", "Lounge-Table", "Lounge-Wide"];

export async function captureRefineDiagnostics({
  page, canvas, canvasOnly, output, available, evidence, mode,
}) {
  const capabilities = await page.evaluate(() => ({
    fixedPhase: window.setVenueStagePreview.length >= 3,
    lightmap: typeof window.setVenueLightmapPreview === "function",
    material: typeof window.venueMaterialSnapshot === "function",
    floorPools: typeof window.setVenueFloorPoolsPreview === "function",
    reflections: typeof window.setVenueFloorReflections === "function",
    stageEffects: typeof window.setVenueStageEffects === "function",
  }));
  const cases = [];
  if (mode !== "lightmap") {
    assert.ok(capabilities.reflections && capabilities.stageEffects);
    const rows = capabilities.floorPools ? [...djCases, ...separateDjCases] : djCases;
    cases.push(...rows.map((row) => ({ ...row, cameraId: "REF-07" })));
  }
  if (mode === "full") {
    cases.push(...environmentCases.flatMap((row) => ["Refine-Hall", "Lounge-Wide"].map((cameraId) => ({
      ...row, cameraId, label: row.label + "-" + cameraId,
    }))));
  }
  if (mode !== "dj") {
    assert.ok(capabilities.lightmap && capabilities.material, "This diagnostic runtime must expose the loaded UV1/lightmap state.");
    cases.push(...defaultLightmapViews.map((cameraId) => ({ cameraId, label: "Lightmap-" + cameraId, lightmap: true })));
  }

  const results = [];
  let previousPreset;
  let unscaledEnvironment;
  try {
    for (const row of cases) {
      const camera = available.find(({ id }) => id === row.cameraId);
      assert.ok(camera, "Missing refinement camera " + row.cameraId);
      const stage = { ...evidence.stage, preset: row.preset ?? "STANDBY" };
      const settings = {
        environment: row.environment ?? evidence.environmentScale ?? 1,
        reflections: row.reflections ?? true,
        spots: row.spots ?? true,
        beams: row.beams ?? true,
        pools: row.pools ?? null,
        lightmap: row.lightmap ?? false,
      };

      await page.evaluate(({ camera, stage, settings, fixedPhase }) => {
        window.setVenueEnvironmentPreview?.(settings.environment);
        window.setVenueFloorReflections?.(settings.reflections);
        window.setVenueFloorPoolsPreview?.(settings.pools);
        window.setVenueStageEffects?.({ spotlights: settings.spots, beams: settings.beams, display: true });
        window.setVenueLightmapPreview?.(settings.lightmap);
        window.setVenueCameraPreview(camera.position, camera.target, camera.fov);
        window.setVenueStagePreview(stage.preset, stage.pattern, fixedPhase ? stage.sampleSeconds : undefined);
      }, { camera, stage, settings, fixedPhase: capabilities.fixedPhase });

      const startedFrame = await page.evaluate(() => window.venueRenderSnapshot().frames);
      const settling = previousPreset === stage.preset ? 200 : stage.sampleSeconds * 1000;
      if (capabilities.fixedPhase) await page.waitForTimeout(settling);
      await page.waitForFunction(({ stage, startedFrame }) => {
        const state = window.venueRenderSnapshot();
        return state.frames > startedFrame + 1 && state.stage?.preset === stage.preset
          && state.stage.pattern === stage.pattern && state.stage.elapsedSeconds >= stage.sampleSeconds;
      }, { stage, startedFrame }, { timeout: 15_000 });
      previousPreset = stage.preset;

      const first = await page.evaluate(() => window.venueRenderSnapshot());
      const filename = row.label + ".png";
      const bytes = await canvas.screenshot({ ...canvasOnly, path: join(output, filename) });
      const final = await page.evaluate(() => window.venueRenderSnapshot());
      const materials = capabilities.material ? await page.evaluate(() => window.venueMaterialSnapshot()) : null;
      assert.equal(final.stage.effects.spotlights, settings.spots, filename);
      assert.equal(final.stage.effects.beams, settings.beams, filename);
      if (!settings.beams) assert.equal(final.stage.beams, 0, filename);
      if (!settings.spots) assert.equal(final.stage.spotlights, 0, filename);
      if (capabilities.floorPools && settings.pools === false) assert.equal(final.stage.pools, 0, filename);
      if (capabilities.lightmap) assert.equal(final.lightmapOnly, settings.lightmap, filename);
      if (settings.lightmap) {
        assert.ok(materials?.visibleBakedMeshes > 0 && materials.materials.length, filename);
        assert.equal(materials.bakedMeshesWithoutUv1, 0, filename);
        for (const entry of materials.materials.filter(({ textures }) => textures.lightmap)) {
          assert.equal(entry.uv1, true, entry.owner);
          assert.equal(entry.textures.lightmap.channel, 1, entry.owner);
          assert.equal(entry.textures.lightmap.colorSpace, "srgb", entry.owner);
          assert.equal(entry.textures.lightmap.flipY, false, entry.owner);
        }
      }
      if (Number.isFinite(final.roomEnvironmentIntensity)) {
        unscaledEnvironment ??= final.roomEnvironmentIntensity / settings.environment;
        assert.ok(Math.abs(final.roomEnvironmentIntensity - unscaledEnvironment * settings.environment) < 0.001, filename);
      }
      if (capabilities.fixedPhase) assert.equal(final.stage.elapsedSeconds, stage.sampleSeconds, filename);
      if (evidence.quality === "high") {
        assert.deepEqual(final.drawingBuffer, [evidence.viewport.width, evidence.viewport.height], filename);
      }
      results.push({
        image: filename, sha256: createHash("sha256").update(bytes).digest("hex"), camera, stage, settings,
        buffer: final.drawingBuffer, stageElapsedSeconds: [first.stage.elapsedSeconds, final.stage.elapsedSeconds],
        lighting: { roomEnvironmentIntensity: final.roomEnvironmentIntensity, spots: final.stage.spotlights,
          pools: final.stage.pools, beams: final.stage.beams, lightmapOnly: final.lightmapOnly ?? null },
        ...(materials && settings.lightmap ? { materials } : {}),
      });
      console.log(filename + " " + (capabilities.fixedPhase ? "fixed" : "sampled") + " " + stage.preset);
    }
  } finally {
    await page.evaluate((scale) => {
      window.setVenueEnvironmentPreview?.(scale ?? 1);
      window.setVenueFloorReflections?.(true);
      window.setVenueFloorPoolsPreview?.(null);
      window.setVenueStageEffects?.(true);
      window.setVenueLightmapPreview?.(false);
      window.setVenueCameraPreview(null);
      window.setVenueStagePreview(null);
    }, evidence.environmentScale);
  }
  const { screenshots: _screenshots, ...context } = evidence;
  await writeFile(join(output, "refine-" + mode + ".json"), JSON.stringify({
    ...context, capabilities, screenshots: results,
  }, null, 2) + "\n");
}
