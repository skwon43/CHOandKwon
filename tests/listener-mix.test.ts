import { describe, expect, it } from "vitest";
import {
  keepsVoiceDuringPause,
  listenerBalance,
  liveBalance,
  originalMix,
  playbackLevels,
  trackOnly,
  vocalFocus,
  voiceOnly,
} from "../src/audio/listener-mix";

describe("listener's local playback", () => {
  it("attenuates the backing only on detected vocals and restores it in silence", () => {
    expect(listenerBalance(null, true, false)).toEqual({ track: 35, voice: 100 });
    expect(listenerBalance(null, false, false)).toEqual(originalMix);
    expect(listenerBalance(null, true, true)).toEqual(originalMix);
    expect(playbackLevels(0.5, 1, liveBalance)).toEqual({ track: 0.175, voice: 0.5 });
  });
  it("preserves a listener's faders through mic start and stop", () => {
    for (const live of [true, false]) {
      for (const value of [
        voiceOnly,
        trackOnly,
        vocalFocus,
        { track: 62, voice: 72 },
      ]) {
        expect(listenerBalance(value, live, false)).toEqual(value);
      }
    }
  });
  it("only continues voice on explicit backing pause in the same set", () => {
    expect(keepsVoiceDuringPause("paused", "first", "first", false)).toBe(true);
    expect(keepsVoiceDuringPause("paused", "next", "first", false)).toBe(false);
    expect(keepsVoiceDuringPause("paused", "first", "first", true)).toBe(false);
    expect(keepsVoiceDuringPause("paused", "first", null, false)).toBe(false);
    for (const state of ["blocked", "error", "idle", "waiting"]) {
      expect(keepsVoiceDuringPause(state, "first", "first", false)).toBe(false);
    }
  });
  it("keeps both original levels and distance attenuation without a mic", () => {
    expect(playbackLevels(0.8, 0.5, originalMix)).toEqual({ track: 0.4, voice: 0.4 });
  });
  it("brings vocals forward by reducing only the backing track", () => {
    const levels = playbackLevels(0.8, 0.5, vocalFocus);
    expect(levels.voice).toBe(0.4);
    expect(levels.track).toBeCloseTo(0.072);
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
