import type { ClockSample } from "../audio/timeline";

export const WORLD_STAGE_PRESETS = ["STANDBY", "LIVE", "PEAK"] as const;
export type WorldStagePreset = (typeof WORLD_STAGE_PRESETS)[number];

export const WORLD_STAGE_PATTERNS = [
  "Energy Flow",
  "Geometric Tunnel",
  "Particle Flow",
  "Spectrum Style",
] as const;
export type WorldStagePattern = (typeof WORLD_STAGE_PATTERNS)[number];
export type WorldStagePreview = {
  preset: WorldStagePreset;
  pattern?: WorldStagePattern;
  startedAtMs: number;
  fixedElapsedSeconds?: number;
};

const patternSeconds = 24;
const patternFadeSeconds = 2.4;
const standbyCycleSeconds = 180;

export function readWorldStageCue(
  nowMs: number,
  serverNowMs: number,
  clock: ClockSample | null,
  preview?: WorldStagePreview,
) {
  const elapsed = clock
    ? (clock.session.serverTimeMs -
        clock.session.startedAtMs +
        nowMs -
        clock.clientMidpointMs) /
      1000
    : -1;
  const duration = clock?.session.track.durationSeconds ?? 0;
  const live =
    duration > 0 &&
    elapsed >= 0 &&
    (clock?.session.loop !== false || elapsed < duration);
  const progress = live ? (elapsed % duration) / duration : 0;
  const preset =
    preview?.preset ?? (live ? (progress >= 0.66 ? "PEAK" : "LIVE") : "STANDBY");
  const elapsedSeconds = preview
    ? (preview.fixedElapsedSeconds ?? Math.max(0, (nowMs - preview.startedAtMs) / 1000))
    : live
      ? elapsed
      : (serverNowMs / 1000) % standbyCycleSeconds;
  const slot = Math.floor(elapsedSeconds / patternSeconds);
  const patterns = WORLD_STAGE_PATTERNS;
  const patternIndex = preview?.pattern
    ? patterns.indexOf(preview.pattern)
    : preset === "STANDBY"
      ? 0
      : slot % patterns.length;
  const previousPatternIndex =
    preview?.pattern || preset === "STANDBY" || slot === 0
      ? patternIndex
      : (slot - 1) % patterns.length;
  const fade = Math.min(1, (elapsedSeconds % patternSeconds) / patternFadeSeconds);
  return {
    preset,
    pattern: patterns[patternIndex],
    patternIndex,
    previousPatternIndex,
    patternMix:
      previousPatternIndex === patternIndex ? 1 : fade * fade * (3 - 2 * fade),
    elapsedSeconds,
  };
}
