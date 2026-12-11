import { describe, expect, test } from "vitest";
import {
  decibelsToGain,
  vocalCaptureConstraints,
  vocalPresets,
} from "../src/showcase/live-vocal-chain";

describe("live vocal controls", () => {
  test("keeps music presets free from speech processing", () => {
    for (const preset of [
      vocalPresets.natural,
      vocalPresets.warm,
      vocalPresets.bright,
    ]) {
      expect(preset.echoCancellation).toBe(false);
      expect(preset.noiseSuppression).toBe(false);
      expect(preset.autoGainControl).toBe(false);
    }
    expect(vocalPresets.speech.echoCancellation).toBe(true);
    expect(vocalPresets.speech.noiseSuppression).toBe(true);
    expect(vocalPresets.speech.autoGainControl).toBe(true);
  });

  test("requests the selected 48 kHz low-latency input", () => {
    expect(vocalCaptureConstraints(vocalPresets.warm, "device-1")).toEqual({
      channelCount: { ideal: 1 },
      sampleRate: { ideal: 48_000 },
      sampleSize: { ideal: 16 },
      echoCancellation: false,
      noiseSuppression: false,
      autoGainControl: false,
      deviceId: { exact: "device-1" },
    });
  });

  test("converts decibels to linear gain", () => {
    expect(decibelsToGain(0)).toBe(1);
    expect(decibelsToGain(6)).toBeCloseTo(1.995, 3);
    expect(decibelsToGain(-6)).toBeCloseTo(0.501, 3);
  });
});
