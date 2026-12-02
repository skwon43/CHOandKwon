import { performance } from "node:perf_hooks";
import type { PlaybackSession } from "./timeline";

export const demoTrack = {
  id: "basement-signal",
  title: "Basement Signal",
  src: "/audio/basement-signal.wav",
  durationSeconds: 48,
};

export function getDemoSession(): PlaybackSession {
  return {
    track: demoTrack,
    startedAtMs: performance.timeOrigin,
    serverTimeMs: performance.timeOrigin + performance.now(),
  };
}
