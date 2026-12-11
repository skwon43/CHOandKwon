import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { writeFile } from "node:fs/promises";
import { join } from "node:path";

const reviewViews = ["REF-04", "REF-06", "Lounge-Cushions", "Lounge-Table"];
const cases = [
  { id: "default", sampling: "default", review: null },
  { id: "linear", sampling: "linear", review: null },
  { id: "nearest", sampling: "nearest", review: null },
  { id: "no-direct", sampling: "default", review: { directLights: false } },
];

export async function captureGateFSampling({ page, canvas, canvasOnly, output, available, evidence }) {
  assert.equal(evidence.quality, "high");
  assert.equal(evidence.environmentScale, 0.8);
  assert.ok(await page.evaluate(() => typeof window.setVenueLightmapSamplingPreview === "function"));
  const exactStage = { preset: "STANDBY", pattern: "Energy Flow", elapsedSeconds: 3.2 };
  const started = await page.evaluate(({ preset, pattern, elapsedSeconds }) => {
    window.setVenueEnvironmentPreview(0.8);
    window.setVenueStagePreview(preset, pattern, elapsedSeconds);
    return window.venueRenderSnapshot().frames;
  }, exactStage);
  await page.waitForTimeout(3200);
  await page.waitForFunction((frame) => window.venueRenderSnapshot().frames > frame + 2, started);
  const results = [];
  try {
    for (const condition of cases) {
      await page.evaluate(async ({ sampling, review }) => {
        await window.setVenueLightmapSamplingPreview(sampling);
        window.setVenueRenderReview(review);
      }, condition);
      const result = { ...condition, screenshots: [] };
      for (const id of reviewViews) {
        const camera = available.find((view) => view.id === id);
        assert.ok(camera, id);
        const initial = await page.evaluate(({ position, target, fov }) => {
          window.setVenueCameraPreview(position, target, fov);
          return window.venueRenderSnapshot().frames;
        }, camera);
        await page.waitForFunction((frame) => window.venueRenderSnapshot().frames > frame + 3, initial);
        const image = `${condition.id}-${id}.png`;
        const bytes = await canvas.screenshot({ ...canvasOnly, path: join(output, image) });
        const state = await page.evaluate(() => window.venueRenderSnapshot());
        for (const [key, expected] of Object.entries(exactStage)) assert.equal(state.stage[key], expected, image);
        assert.deepEqual(state.drawingBuffer, [1536, 864]);
        assert.ok(Math.abs(state.roomEnvironmentIntensity - 0.1792) < 0.00001);
        assert.deepEqual(state.renderReview, condition.review);
        assert.ok(state.lightmap?.atlasMode, image);
        assert.equal(state.lightmap.sampling, condition.sampling, image);
        if (!result.atlas) {
          result.atlas = state.lightmap;
          result.receivers = await page.evaluate(() => {
            const { visibleBakedMeshes, bakedMeshesWithoutUv1, instancedBakedMeshes, materials } = window.venueMaterialSnapshot();
            const recordedAtlas = materials.find(({ textures }) => textures.lightmap)?.textures.lightmap ?? null;
            return { visibleBakedMeshes, bakedMeshesWithoutUv1, instancedBakedMeshes, recordedAtlas };
          });
        }
        assert.deepEqual(state.lightmap, result.atlas, image);
        const sha256 = createHash("sha256").update(bytes).digest("hex");
        result.screenshots.push({ image, camera, sha256 });
        console.log(image);
      }
      results.push(result);
    }
  } finally {
    await page.evaluate(async () => {
      await window.setVenueLightmapSamplingPreview("default");
      window.setVenueRenderReview(null);
      window.setVenueCameraPreview(null);
      window.setVenueStagePreview(null);
    });
  }
  await writeFile(join(output, "sampling-review.json"), JSON.stringify({
    stage: exactStage, environmentScale: evidence.environmentScale, quality: evidence.quality,
    verifiedManifestSha256: evidence.verifiedManifestSha256, loadedBundlesSha256: evidence.loadedBundlesSha256,
    cameraConfigSha256: evidence.cameraConfigSha256, extraCameraConfigSha256: evidence.extraCameraConfigSha256,
    shaderErrors: evidence.shaderErrors, views: reviewViews, cases: results,
  }, null, 2) + "\n");
}
