import { createWorldVenueScene } from "@benchmark-scene";
import { getStudioSpawn, placeStudioCrowd } from "@benchmark-motion";

const { count, plan } = window.worldArtBenchmarkFixture;
const host = document.querySelector("main");
const anchor = getStudioSpawn(plan);
const crowd = placeStudioCrowd(plan, 50).people;
const common = { role: "audience", heading: 0, sequence: 1 };
const guests = count === 0 ? [] : [
  { ...anchor, ...common, id: "self", displayName: "Audience 1", clip: "Idle" },
  ...crowd.slice(0, count - 1).map(({ x, y, floor }, index) => ({
    x, y, floor, ...common, id: `guest-${index}`, displayName: `Audience ${index + 2}`,
    clip: index % 4 === 3 ? "Walk" : "Idle",
  })),
];
if (guests.length !== count) throw new Error("Synthetic avatar count does not match the fixture.");

const requestFrame = window.requestAnimationFrame.bind(window);
let capture;
let firstFrameMs;
let readyMs;
let startupFailed = false;
const startedAt = performance.now();

// Measure only the existing production draw callback. GPU queries run in a separate trial.
window.requestAnimationFrame = (callback) => {
  if (callback.name !== "draw") return requestFrame(callback);
  return requestFrame((timestamp) => {
    if (firstFrameMs === undefined) {
      callback(timestamp);
      firstFrameMs = performance.now() - startedAt;
      return;
    }
    if (capture) capture.draw(callback, timestamp);
    else callback(timestamp);
  });
};

const scene = createWorldVenueScene(host, {
  onReady() { readyMs = performance.now() - startedAt; },
  onUnavailable() { startupFailed = true; },
  onRenderResolution() {},
  onPose() {},
  onGesture() {},
  chatBubbleClassName: "chat",
  chatLabelClassName: "label",
  diagnostics: true,
});
scene.setQuality("balanced");
scene.update({ active: true, selfId: "self", guests });

function sample(kind, frames) {
  if (capture) throw new Error("A frame sample is already active.");
  const canvas = host.querySelector("canvas");
  const gl = canvas.getContext("webgl2");
  const timer = kind === "gpu" ? gl.getExtension("EXT_disjoint_timer_query_webgl2") : null;
  if (kind === "gpu" && !timer) return { supported: false, disjoint: false, gpuMs: [] };

  return new Promise((resolve) => {
    const timestamps = [];
    const cpuCallbackMs = [];
    const pending = [];
    const gpuMs = [];
    let disjoint = false;
    capture = {
      draw(callback, timestamp) {
        timestamps.push(timestamp);
        const query = timer && timestamps.length <= frames ? gl.createQuery() : null;
        if (query) gl.beginQuery(timer.TIME_ELAPSED_EXT, query);
        const before = performance.now();
        try {
          callback(timestamp);
        } finally {
          cpuCallbackMs.push(performance.now() - before);
          if (query) {
            gl.endQuery(timer.TIME_ELAPSED_EXT);
            pending.push(query);
          }
        }
        if (timer) {
          if (gl.getParameter(timer.GPU_DISJOINT_EXT)) disjoint = true;
          while (pending.length && gl.getQueryParameter(pending[0], gl.QUERY_RESULT_AVAILABLE)) {
            const completed = pending.shift();
            const ms = gl.getQueryParameter(completed, gl.QUERY_RESULT) / 1e6;
            if (Number.isFinite(ms) && ms > 0) gpuMs.push(ms);
            gl.deleteQuery(completed);
          }
        }
        const finished = timer
          ? timestamps.length >= frames && (!pending.length || timestamps.length >= frames + 30)
          : timestamps.length > frames;
        if (finished) {
          for (const item of pending) gl.deleteQuery(item);
          capture = undefined;
          resolve({
            supported: Boolean(timer), disjoint, gpuMs: disjoint ? [] : gpuMs,
            frameMs: timestamps.slice(1).map((value, index) => value - timestamps[index]),
            cpuCallbackMs: cpuCallbackMs.slice(1),
          });
        }
      },
    };
  });
}

window.worldArtBenchmark = {
  sample,
  firstFrame: () => ({ firstFrameMs, readyMs, startupFailed }),
  gpu() {
    const gl = host.querySelector("canvas").getContext("webgl2");
    const debug = gl.getExtension("WEBGL_debug_renderer_info");
    return {
      renderer: gl.getParameter(debug?.UNMASKED_RENDERER_WEBGL ?? gl.RENDERER),
      version: gl.getParameter(gl.VERSION),
    };
  },
  resources: () => performance.getEntriesByType("resource").flatMap((entry) => {
    const path = new URL(entry.name).pathname;
    return path.startsWith("/world/") ? [{
      path, responseMs: entry.responseEnd - entry.startTime, bytes: entry.encodedBodySize,
    }] : [];
  }),
};
