import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { writeFile } from "node:fs/promises";
import { join } from "node:path";

export async function startSeatRecording(page, camera, seatId) {
  const frame = await page.evaluate(({ position, target, fov }) => {
    window.setVenueCameraPreview(position, target, fov);
    return window.venueRenderSnapshot().frames;
  }, camera);
  await page.waitForFunction((frame) => window.venueRenderSnapshot().frames > frame + 2, frame);
  await page.evaluate((seatId) => {
    const canvas = document.querySelector('[data-testid="world-play-canvas"]');
    if (!(canvas instanceof HTMLCanvasElement)) throw new Error("The venue canvas is unavailable.");
    const stream = canvas.captureStream(30);
    const mimeType = "video/webm;codecs=vp8";
    const recorder = new MediaRecorder(stream, { mimeType, videoBitsPerSecond: 3_800_000 });
    const chunks = [];
    const phases = [];
    const startedAt = performance.now();
    let frame;
    function sample() {
      const actor = window.venueRenderSnapshot().player;
      const phase = actor.seat?.seatId === seatId ? actor.seat.phase : phases.length > 1 ? "released" : "ready";
      if (phases.at(-1)?.phase !== phase) phases.push({ phase, seconds: (performance.now() - startedAt) / 1000 });
      frame = requestAnimationFrame(sample);
    }
    recorder.addEventListener("dataavailable", ({ data }) => chunks.push(data));
    window.pauseVenueSeatRecording = (paused) => paused ? recorder.pause() : recorder.resume();
    const stopped = new Promise((resolve, reject) => {
      recorder.addEventListener("stop", resolve, { once: true });
      recorder.addEventListener("error", reject, { once: true });
    });
    window.finishVenueSeatRecording = async () => {
      cancelAnimationFrame(frame);
      recorder.stop();
      await stopped;
      stream.getTracks().forEach((track) => track.stop());
      const bytes = await new Promise((resolve, reject) => {
        const reader = new FileReader();
        reader.onload = () => resolve(reader.result.split(",", 2)[1]);
        reader.onerror = reject;
        reader.readAsDataURL(new Blob(chunks, { type: mimeType }));
      });
      return { phases, seconds: (performance.now() - startedAt) / 1000, bytes, mimeType, buffer: [canvas.width, canvas.height] };
    };
    recorder.start();
    sample();
  }, seatId);
  await page.waitForTimeout(700);
}

export async function finishSeatRecording(page, output, seatId, camera) {
  await page.waitForTimeout(900);
  const result = await page.evaluate(async () => {
    const data = await window.finishVenueSeatRecording();
    delete window.finishVenueSeatRecording;
    delete window.pauseVenueSeatRecording;
    return data;
  });
  assert.deepEqual(result.phases.map(({ phase }) => phase), ["ready", "sitting", "seated", "standing", "released"]);
  const { bytes: base64, ...details } = result;
  const bytes = Buffer.from(base64, "base64");
  assert.ok(bytes.length > 30_000, "The seat recorder captured too few canvas frames.");
  const image = "seated-motion.webm";
  await writeFile(join(output, image), bytes);
  return { ...details, camera: camera.id, seatId, image, bytes: bytes.length, sha256: createHash("sha256").update(bytes).digest("hex") };
}
