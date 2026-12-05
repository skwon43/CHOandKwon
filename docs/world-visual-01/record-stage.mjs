import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { writeFile } from "node:fs/promises";
import { join } from "node:path";

const cues = [
  { preset: "STANDBY", pattern: "Energy Flow", seconds: 4.0 },
  { preset: "LIVE", pattern: "Energy Flow", seconds: 5.0 },
  { preset: "LIVE", pattern: "Geometric Tunnel", seconds: 4.0 },
  { preset: "PEAK", pattern: "Particle Flow", seconds: 5.5 },
];

export async function recordStage(page, camera, output) {
  const result = await page.evaluate(async ({ camera, cues }) => {
    window.setVenueCameraPreview(camera.position, camera.target, camera.fov);
    const canvas = document.querySelector('[data-testid="world-play-canvas"]');
    if (!(canvas instanceof HTMLCanvasElement)) throw new Error("Venue canvas is unavailable.");
    const stream = canvas.captureStream(30);
    const mimeType = "video/webm;codecs=vp8";
    const recorder = new MediaRecorder(stream, { mimeType, videoBitsPerSecond: 3_800_000 });
    const chunks = [];
    const observed = [];
    recorder.addEventListener("dataavailable", ({ data }) => chunks.push(data));
    const stopped = new Promise((resolve, reject) => {
      recorder.addEventListener("stop", resolve, { once: true });
      recorder.addEventListener("error", reject, { once: true });
    });
    const start = performance.now();
    recorder.start();
    try {
      for (const { preset, pattern, seconds } of cues) {
        const startSeconds = (performance.now() - start) / 1000;
        window.setVenueStagePreview(preset, pattern);
        await new Promise((resolve) => setTimeout(resolve, seconds * 1000));
        const state = window.venueRenderSnapshot();
        observed.push({
          startSeconds,
          preset: state.stage?.preset,
          pattern: state.stage?.pattern,
          drawnFrames: state.frames,
          beams: state.stage?.beams,
          spotlights: state.stage?.spotlights,
        });
      }
    } finally {
      recorder.stop();
      await stopped;
      for (const track of stream.getTracks()) track.stop();
      window.setVenueCameraPreview(null);
      window.setVenueStagePreview(null);
    }
    const elapsedSeconds = (performance.now() - start) / 1000;
    const blob = new Blob(chunks, { type: mimeType });
    const base64 = await new Promise((resolve, reject) => {
      const reader = new FileReader();
      reader.onload = () => resolve(reader.result.split(",", 2)[1]);
      reader.onerror = reject;
      reader.readAsDataURL(blob);
    });
    return { elapsedSeconds, observed, base64, buffer: [canvas.width, canvas.height], mimeType };
  }, { camera, cues });
  assert.deepEqual(
    result.observed.map(({ preset, pattern }) => [preset, pattern]),
    cues.map(({ preset, pattern }) => [preset, pattern]),
    "Capture must show the intended PREVIEW cue from the venue's diagnostics.",
  );
  assert.ok(result.elapsedSeconds >= 18 && result.elapsedSeconds <= 21);
  const video = Buffer.from(result.base64, "base64");
  assert.ok(video.length > 100_000, "The scene recorder returned an unexpectedly small clip.");
  const image = "stage-motion.webm";
  await writeFile(join(output, image), video);
  const { base64: _base64, ...info } = result;
  return {
    ...info, image, camera: camera.id, seconds: Number(info.elapsedSeconds.toFixed(3)),
    bytes: video.length, sha256: createHash("sha256").update(video).digest("hex"),
  };
}
