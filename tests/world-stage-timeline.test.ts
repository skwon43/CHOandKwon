import { describe, expect, it } from "vitest";
import { type PlaybackSession, sampleClock } from "../src/audio/timeline";
import { worldStageQuality } from "../src/venue/world-render-quality";
import { readStageEffectSelection } from "../src/venue/world-stage-lighting";
import { readWorldStageCue } from "../src/venue/world-stage-timeline";

const session: PlaybackSession = {
  track: {
    id: "test",
    title: "Original fixture",
    src: "/fixture.wav",
    durationSeconds: 100,
  },
  startedAtMs: 10_000,
  serverTimeMs: 20_000,
  loop: false,
};

describe("the shared stage timeline", () => {
  it("uses the sampled server run with equivalent cues for clients that join at different times", () => {
    const early = sampleClock(session, 100, 300);
    const late = sampleClock({ ...session, serverTimeMs: 80_000 }, 140, 260);
    expect(readWorldStageCue(60_400, 80_200, early)).toEqual(
      readWorldStageCue(400, 80_200, late),
    );
    expect(readWorldStageCue(400, 80_200, late).preset).toBe("PEAK");
  });

  it("returns to standby after an authoritative non-looping performance ends", () => {
    const clock = sampleClock(session, 100, 300);
    expect(readWorldStageCue(200, 20_000, null).preset).toBe("STANDBY");
    expect(readWorldStageCue(200, 20_000, clock).preset).toBe("LIVE");
    expect(readWorldStageCue(90_199, 109_999, clock).preset).toBe("PEAK");
    expect(readWorldStageCue(90_200, 110_000, clock).preset).toBe("STANDBY");
  });

  it("cross-fades procedural patterns at a shared cue without pausing their clock", () => {
    const clock = sampleClock(session, 100, 300);
    expect(readWorldStageCue(14_200, 34_000, clock)).toMatchObject({
      pattern: "Geometric Tunnel",
      previousPatternIndex: 0,
      patternMix: 0,
    });
    expect(readWorldStageCue(15_400, 35_200, clock).patternMix).toBeCloseTo(0.5);
    expect(readWorldStageCue(17_200, 37_000, clock).patternMix).toBe(1);
  });

  it("keeps a diagnostics-only preset independent from an active run", () => {
    const clock = sampleClock(session, 100, 300);
    const preview = {
      preset: "STANDBY",
      pattern: "Spectrum Style",
      startedAtMs: 100,
    } as const;
    expect(readWorldStageCue(200, 20_000, clock, preview)).toMatchObject({
      preset: "STANDBY",
      pattern: "Spectrum Style",
      elapsedSeconds: 0.1,
    });
    expect(readWorldStageCue(200, 20_000, clock).preset).toBe("LIVE");
  });

  it("allows AUTO to lower effects while keeping explicit quality independent of auto resolution", () => {
    expect(worldStageQuality("auto", 0.5)).toBe("low");
    for (const scale of [0.65, 0.75, 0.85, 1] as const) {
      expect(worldStageQuality("auto", scale)).toBe("balanced");
    }
    expect(worldStageQuality("high", 0.5)).toBe("high");
    expect(worldStageQuality("low", 1)).toBe("low");
  });

  it("lets diagnostics measure stage effect groups separately", () => {
    expect(readStageEffectSelection(false)).toEqual({
      beams: false,
      spotlights: false,
      display: false,
    });
    expect(
      readStageEffectSelection({ beams: false, display: "off", invalid: true }),
    ).toEqual({
      beams: false,
    });
    expect(readStageEffectSelection(null)).toBeNull();
  });
});
