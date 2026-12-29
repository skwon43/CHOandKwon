import { describe, expect, it } from "vitest";
import {
  originalMix,
  playbackLevels,
  trackOnly,
  vocalFocus,
} from "../src/audio/listener-mix";

describe("listener's local playback", () => {
  it("keeps both original levels and distance attenuation on reset", () => {
    expect(playbackLevels(0.8, 0.5, originalMix)).toEqual({ track: 0.4, voice: 0.4 });
  });
  it("brings vocals forward by reducing only the backing track", () => {
    const levels = playbackLevels(0.8, 0.5, vocalFocus);
    expect(levels.voice).toBe(0.4);
    expect(levels.track).toBeCloseTo(0.18);
  });
  it("mutes the microphone locally with the recorded track intact", () => {
    expect(playbackLevels(0.6, 1, trackOnly)).toEqual({ track: 0.6, voice: 0 });
  });
  it("keeps a silent master silent for every mix", () => {
    for (const mix of [originalMix, vocalFocus, trackOnly, { track: 0, voice: 52 }]) {
      expect(playbackLevels(0, 1, mix)).toEqual({ track: 0, voice: 0 });
    }
  });
});
