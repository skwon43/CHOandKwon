import { writeFile } from "node:fs/promises";
import { join } from "node:path";

export function installVenueProfiler(options = {}) {
  const proto = WebGL2RenderingContext.prototype;
  const schedule = window.requestAnimationFrame.bind(window);
  const first = [];
  const uploads = new Map();
  let withinFrame = false;
  let current;
  let context;
  let timer;
  let query;
  let firstFrameMs;
  let pending = [];
  let trial;
  let disjoints = 0;
  let trialStartedAt;
  const activity = [];
  const activityTypes = options.rawFrames ? ["longtask", "long-animation-frame"].filter((type) =>
    PerformanceObserver.supportedEntryTypes.includes(type)) : [];
  function describeActivity(entries) {
    if (!trial) return;
    for (const item of entries) activity.push({
      entryType: item.entryType, startTime: item.startTime, duration: item.duration,
      blockingDuration: item.blockingDuration, renderStart: item.renderStart, styleAndLayoutStart: item.styleAndLayoutStart,
      scripts: item.scripts?.map(({ invokerType, sourceURL, sourceFunctionName, startTime, duration, forcedStyleAndLayoutDuration }) => {
        const source = sourceURL && URL.canParse(sourceURL, location.href) && new URL(sourceURL, location.href);
        return { invokerType, startTime, duration, forcedStyleAndLayoutDuration,
          ...(source && source.origin === location.origin && source.pathname.startsWith("/_next/static/")
            ? { sourcePath: source.pathname, sourceFunctionName } : {}) };
      }),
    });
  }
  const observer = activityTypes.length ? new PerformanceObserver((list) => describeActivity(list.getEntries())) : null;
  if (observer) observer.observe({ entryTypes: activityTypes });
  const originalClear = proto.clear;
  proto.clear = function (...args) {
    if (withinFrame && this.canvas.dataset?.testid === "world-play-canvas" && !current) {
      if (!context) {
        context = this;
        timer = context.getExtension("EXT_disjoint_timer_query_webgl2");
      }
      current = { buffer: [this.drawingBufferWidth, this.drawingBufferHeight] };
      if (trial && timer && pending.length < 64) {
        query = context.createQuery();
        if (query) context.beginQuery(timer.TIME_ELAPSED_EXT, query);
      }
    }
    return originalClear.apply(this, args);
  };

  const storage = proto.texStorage2D;
  proto.texStorage2D = function (target, levels, format, width, height) {
    if (this.canvas.dataset?.testid === "world-play-canvas") {
      const cube = target === this.TEXTURE_CUBE_MAP;
      const texture = this.getParameter(cube ? this.TEXTURE_BINDING_CUBE_MAP : this.TEXTURE_BINDING_2D);
      const bytesPerPixel = new Map([
        [this.R8, 1], [this.RG8, 2], [this.RGB8, 3], [this.SRGB8, 3],
        [this.RGBA8, 4], [this.SRGB8_ALPHA8, 4], [this.R16F, 2], [this.RG16F, 4],
        [this.RGBA16F, 8], [this.RGBA32F, 16], [this.R11F_G11F_B10F, 4],
      ]).get(format);
      if (texture) {
        let pixels = 0;
        for (let level = 0; level < levels; level++) {
          pixels += Math.max(1, width >> level) * Math.max(1, height >> level);
        }
        uploads.set(texture, { format, bytes: bytesPerPixel ? pixels * bytesPerPixel * (cube ? 6 : 1) : null });
      }
    }
    return storage.call(this, target, levels, format, width, height);
  };
  const deleteTexture = proto.deleteTexture;
  proto.deleteTexture = function (texture) {
    uploads.delete(texture);
    return deleteTexture.call(this, texture);
  };

  const coldGl = {};
  if (options.traceCold) {
    for (const name of [
      "compileShader", "linkProgram", "getProgramInfoLog", "getShaderInfoLog", "getProgramParameter", "getShaderParameter",
      "getUniformLocation", "getActiveUniform", "getActiveAttrib", "texStorage2D",
      "texImage2D", "texSubImage2D", "compressedTexSubImage2D", "generateMipmap", "bufferData", "drawElements",
    ]) {
      const original = proto[name];
      proto[name] = function (...args) {
        if (!withinFrame || first.length > 2 || this.canvas.dataset?.testid !== "world-play-canvas") {
          return original.apply(this, args);
        }
        const start = performance.now();
        try {
          return original.apply(this, args);
        } finally {
          const elapsed = performance.now() - start;
          const operation = coldGl[name] ??= { calls: 0, totalMs: 0, maxMs: 0 };
          operation.calls += 1;
          operation.totalMs += elapsed;
          operation.maxMs = Math.max(operation.maxMs, elapsed);
        }
      };
    }
  }

  function collectQueries() {
    if (!timer || !pending.length) return;
    if (context.getParameter(timer.GPU_DISJOINT_EXT)) {
      for (const [, item] of pending) context.deleteQuery(item);
      pending = [];
      disjoints++;
      return;
    }
    while (pending.length && context.getQueryParameter(pending[0][1], context.QUERY_RESULT_AVAILABLE)) {
      const [sample, item] = pending.shift();
      sample.gpuMs = context.getQueryParameter(item, context.QUERY_RESULT) / 1e6;
      context.deleteQuery(item);
    }
  }

  window.requestAnimationFrame = (callback) => schedule((stamp) => {
    const start = performance.now();
    withinFrame = true;
    current = undefined;
    try {
      callback(stamp);
    } finally {
      withinFrame = false;
      if (current) {
        current.stamp = stamp;
        current.cpuMs = performance.now() - start;
        if (options.rawFrames) current.callbackStartedAt = start;
        firstFrameMs ??= performance.now();
        if (first.length < 46) first.push(current);
        if (trial) trial.push(current);
        if (query) {
          context.endQuery(timer.TIME_ELAPSED_EXT);
          pending.push([current, query]);
          query = undefined;
        }
        collectQueries();
      }
    }
  });

  const round = (n) => Math.round(n * 1000) / 1000;
  const summary = (values) => {
    if (!values.length) return null;
    const ordered = values.toSorted((a, b) => a - b);
    return { samples: ordered.length, median: round(ordered[Math.ceil(ordered.length * 0.5) - 1]),
      p95: round(ordered[Math.ceil(ordered.length * 0.95) - 1]), max: round(ordered.at(-1)) };
  };
  window.worldProfile = {
    capture() {
      trial = [];
      disjoints = 0;
      if (options.rawFrames) {
        trialStartedAt = performance.now();
        activity.length = 0;
        observer?.takeRecords();
      }
    },
    async finish() {
      const samples = trial ?? [];
      const endedAt = options.rawFrames ? performance.now() : undefined;
      if (observer) describeActivity(observer.takeRecords());
      trial = null;
      for (let i = 0; i < 24 && pending.length; i++) await new Promise(schedule);
      const textures = [...uploads.values()];
      return {
        cpuRenderCallbackMs: summary(samples.map(({ cpuMs }) => cpuMs)),
        gpuSubmissionMs: summary(samples.flatMap(({ gpuMs }) => Number.isFinite(gpuMs) ? [gpuMs] : [])),
        timerQueryAvailable: Boolean(timer), disjoints,
        ...(options.rawFrames ? { frames: samples, activity: activity.slice(), activityTypes, trialStartedAt, endedAt } : {}),
        textureStorage: { estimatedBytes: textures.reduce((sum, { bytes }) => sum + (bytes ?? 0), 0),
          allocations: textures.length, unknownFormats: textures.filter(({ bytes }) => bytes === null).length },
      };
    },
    entry() {
      const resources = performance.getEntriesByType("resource").flatMap((item) => {
        const path = new URL(item.name).pathname;
        const world = path.startsWith("/world/");
        if (!world && !path.startsWith("/_next/static/")) return [];
        return [{ path, world, transferBytes: item.transferSize, bodyBytes: item.encodedBodySize,
          durationMs: round(item.duration), responseEndMs: round(item.responseEnd) }];
      });
      const intervals = first.slice(1).map((frame, index) => round(frame.stamp - first[index].stamp));
      return { navigationToFirstSceneFrameMs: firstFrameMs === undefined ? null : round(firstFrameMs),
        firstBuffer: first[0]?.buffer, firstIntervalsMs: intervals, frameIntervalMs: summary(intervals),
        cpuRenderCallbackMs: summary(first.map(({ cpuMs }) => cpuMs)), resources,
        ...(options.traceCold ? { coldGl } : {}) };
    },
  };
}

const shots = [
  ["overview", [0, 2.65, 15.9], [0, 1.65, -8]],
  ["entrance", [-1.6, 1.75, 15.7], [0, 1.65, 4]],
  ["hall", [4.6, 2.1, 3.2], [-1.3, 1.35, -7]],
  ["stage", [0.3, 1.65, -4.5], [0, 2.14, -10.8]],
  ["lounge", [-8.97, 1.83, 4.05], [-10.35, 1.13, -4.2]],
  ["bar", [7.1, 1.85, 14.8], [11, 1.55, 12.7]],
];

export async function capturePolishReview(page, folder, variant) {
  const names = [];
  const shot = async (label) => {
    const name = `${variant}-${label}.png`;
    await page.getByTestId("world-play-canvas").screenshot({
      path: join(folder, name),
      style: "body *:not(:has(canvas)):not(canvas) { visibility: hidden !important; }",
    });
    names.push(name);
  };
  const cameraAvailable = await page.evaluate(() => typeof window.setVenueCameraPreview === "function");
  if (!cameraAvailable) {
    await shot("default-view");
    return names;
  }
  for (const [name, position, target] of shots) {
    await page.evaluate(({ position, target }) => window.setVenueCameraPreview(position, target), { position, target });
    await page.waitForTimeout(400);
    await shot(name);
  }
  if (variant === "polish-candidate") {
    const position = [0.35, 2.05, -0.6];
    const target = [0, 2.15, -10.6];
    await page.evaluate(({ position, target }) => window.setVenueCameraPreview(position, target), { position, target });
    for (const preset of ["STANDBY", "LIVE", "PEAK"]) {
      await page.evaluate((preset) => window.setVenueStagePreview(preset), preset);
      await page.waitForTimeout(3500);
      await shot(preset.toLowerCase());
    }
    const video = await page.evaluate(async () => {
      const canvas = document.querySelector('[data-testid="world-play-canvas"]');
      const mimeType = "video/webm;codecs=vp8";
      const stream = canvas.captureStream(30);
      const recorder = new MediaRecorder(stream, { mimeType, videoBitsPerSecond: 2_500_000 });
      const chunks = [];
      recorder.ondataavailable = ({ data }) => chunks.push(data);
      const result = new Promise((resolve) => recorder.onstop = resolve);
      recorder.start();
      for (const [preset, pattern] of [
        ["STANDBY", "Energy Flow"], ["LIVE", "Geometric Tunnel"],
        ["LIVE", "Particle Flow"], ["PEAK", "Spectrum Style"],
      ]) {
        window.setVenueStagePreview(preset, pattern);
        await new Promise((resolve) => setTimeout(resolve, 4500));
      }
      recorder.stop();
      await result;
      for (const track of stream.getTracks()) track.stop();
      return new Promise((resolve, reject) => {
        const reader = new FileReader();
        reader.onload = () => resolve(reader.result.split(",", 2)[1]);
        reader.onerror = reject;
        reader.readAsDataURL(new Blob(chunks, { type: mimeType }));
      });
    });
    const name = `${variant}-stage-motion.webm`;
    await writeFile(join(folder, name), Buffer.from(video, "base64"));
    names.push(name);
    await page.getByTestId("world-panel-settings").click();
    const stageMotion = page.getByTestId("world-stage-motion");
    await stageMotion.check();
    await page.waitForFunction(() => {
      const stage = window.venueRenderSnapshot()?.stage;
      return stage?.reduced && stage.beams === 0;
    });
    await page.getByTestId("world-dock-close").click();
    await shot("reduced-motion");
    await page.getByTestId("world-panel-settings").click();
    await stageMotion.uncheck();
    await page.getByTestId("world-dock-close").click();
    await page.evaluate(() => window.setVenueStagePreview(null));
  }
  await page.evaluate(() => window.setVenueCameraPreview(null));
  return names;
}
