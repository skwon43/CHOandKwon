import type { StudioQuality } from "../../docs/world-02-a/studio/quality";

export type WorldQuality = StudioQuality | "auto";

export const WORLD_RENDER_SCALES = [0.5, 0.65, 0.75, 0.85, 1] as const;
export type WorldRenderScale = (typeof WORLD_RENDER_SCALES)[number];

const presetScale = { high: 1, balanced: 0.65, low: 0.5 } as const;

export function worldRenderScale(
  quality: WorldQuality,
  autoScale: WorldRenderScale = presetScale.balanced,
): WorldRenderScale {
  return quality === "auto" ? autoScale : presetScale[quality];
}

export function worldStageQuality(
  quality: WorldQuality,
  scale: WorldRenderScale,
): StudioQuality {
  if (quality !== "auto") return quality;
  return scale === WORLD_RENDER_SCALES[0] ? "low" : "balanced";
}

export function worldScenePixelRatio(
  quality: WorldQuality,
  nativeDpr: number,
  scale = worldRenderScale(quality),
) {
  const cap = quality === "high" ? 1.5 : 1;
  const deviceRatio = Number.isFinite(nativeDpr) && nativeDpr > 0 ? nativeDpr : 1;
  return Math.min(deviceRatio, cap) * scale;
}

const warmupMs = 1200;
const sampleWindowMs = 1000;
const cooldownMs = 3000;
const maxFrameGapMs = 1000;
const slowP90Ms = 20;
const fastP90Ms = 17.8;
const minimumFps = 57;
const upgradeFps = 59;

export function createAutoWorldResolution(resumeScale?: WorldRenderScale) {
  // Reuse a downshift on re-entry, but let the new scene earn any upgrades.
  const initial =
    resumeScale === presetScale.low ? presetScale.low : presetScale.balanced;
  let level = WORLD_RENDER_SCALES.indexOf(initial);
  let ceiling = WORLD_RENDER_SCALES.length - 1;
  let probingHigherLevel = false;
  let cooldownUntil = 0;
  let previousFrame: number | undefined;
  let warmUntil: number | undefined;
  let windowStart: number | undefined;
  let intervals: number[] = [];
  let slowWindows = 0;
  let fastWindows = 0;

  function reset(nowMs?: number) {
    previousFrame = undefined;
    warmUntil = nowMs === undefined ? undefined : nowMs + warmupMs;
    windowStart = undefined;
    intervals = [];
    slowWindows = 0;
    fastWindows = 0;
  }

  function frame(nowMs: number): WorldRenderScale {
    if (!Number.isFinite(nowMs)) return WORLD_RENDER_SCALES[level];
    if (previousFrame !== undefined && nowMs <= previousFrame) {
      return WORLD_RENDER_SCALES[level];
    }
    if (previousFrame !== undefined && nowMs - previousFrame > maxFrameGapMs) {
      reset(nowMs);
    }
    const interval = previousFrame === undefined ? 0 : nowMs - previousFrame;
    previousFrame = nowMs;
    warmUntil ??= nowMs + warmupMs;
    if (!interval || nowMs < warmUntil) return WORLD_RENDER_SCALES[level];

    windowStart ??= nowMs - interval;
    intervals.push(interval);
    if (nowMs - windowStart < sampleWindowMs) return WORLD_RENDER_SCALES[level];

    intervals.sort((first, second) => first - second);
    const p90 = intervals[Math.ceil(intervals.length * 0.9) - 1];
    const fps = (intervals.length * 1000) / (nowMs - windowStart);
    intervals = [];
    windowStart = nowMs;
    slowWindows = p90 > slowP90Ms || fps < minimumFps ? slowWindows + 1 : 0;
    fastWindows = p90 <= fastP90Ms && fps >= upgradeFps ? fastWindows + 1 : 0;
    if (nowMs < cooldownUntil) return WORLD_RENDER_SCALES[level];

    if (slowWindows >= 2 && level > 0) {
      // A failed upgrade is not retried until AUTO is entered again.
      if (probingHigherLevel) ceiling = level - 1;
      level -= 1;
      probingHigherLevel = false;
    } else if (fastWindows >= 3 && level < ceiling) {
      level += 1;
      probingHigherLevel = true;
    } else {
      return WORLD_RENDER_SCALES[level];
    }

    cooldownUntil = nowMs + cooldownMs;
    slowWindows = 0;
    fastWindows = 0;
    return WORLD_RENDER_SCALES[level];
  }

  return {
    get scale() {
      return WORLD_RENDER_SCALES[level];
    },
    reset,
    frame,
  };
}
