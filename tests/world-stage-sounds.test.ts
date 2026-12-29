import { expect, it } from "vitest";
import {
  createEffectEdges,
  effectSamples,
  type StageSound,
} from "../src/venue/world-stage-sounds";

it("uses short, distinct effects with headroom and quiet tails", () => {
  for (const [kind, length] of [
    ["fog", 31680],
    ["confetti", 22080],
  ] as const) {
    const samples = effectSamples(kind);
    expect(samples).toHaveLength(length);
    expect(samples[0]).toBeCloseTo(0, 4);
    const peak = samples.reduce((v, x) => Math.max(v, Math.abs(x)), 0);
    expect(peak).toBeGreaterThan(0.05);
    expect(peak).toBeLessThan(0.95);
    expect(samples.slice(-240).every((x) => Math.abs(x) < 0.004)).toBe(true);
  }
});
it("does not play stale, duplicate or suppressed frames, including after a pause", () => {
  const cue = createEffectEdges();
  const heard: StageSound[] = [];
  const play = (kind: StageSound) => heard.push(kind);
  // The shared clock starts at 2600 ms. A reduced-motion cue still
  // consumes its edge and its debounce window, even with a silent output.
  cue(0, 2.5, 800, 1800, play);
  cue(20, 2.52, 2620, 0, () => {});
  cue(60, 2.56, 2620, 40, play);
  cue(200, 2.7, 2800, 0, play);
  expect(heard).toEqual([]);
  cue(800, 0.01, 3410, -10, play);
  cue(820, 0.03, 3410, 10, play);
  cue(845, 0.055, 3410, 35, play);
  cue(1020, 0.23, 3620, 0, play);
  expect(heard).toEqual(["fog", "confetti"]);
  cue(2450, 1.66, 3620, 1430, play);
  cue(2550, 0.03, 5130, 20, play);
  expect(heard).toEqual(["fog", "confetti", "fog", "confetti"]);
});
