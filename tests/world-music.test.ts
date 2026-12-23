import { expect, it } from "vitest";
import { createMusicEnvelope, quietStage } from "../src/venue/world-music";

it("separates the bass, body and air bands at two common sample rates", () => {
  for (const rate of [44100, 48000]) {
    const hz = rate / 2048;
    for (const [frequency, band] of [
      [70, "bass"],
      [450, "body"],
      [5200, "air"],
    ] as const) {
      const bins = new Uint8Array(1024);
      bins[Math.round(frequency / hz)] = 255;
      const levels = createMusicEnvelope().update(bins, hz, 0.1);
      expect(levels[band]).toBeGreaterThan(0.8);
      for (const other of ["bass", "body", "air"] as const) {
        if (other !== band) expect(levels[other]).toBe(0);
      }
      if (band !== "bass") expect(levels.pulse).toBe(0);
    }
  }
});

it("highlights a bass attack without pulsing continuously on a held note", () => {
  const meter = createMusicEnvelope();
  const bins = new Uint8Array(1024);
  expect(meter.update(bins, 22, 0.04)).toEqual(quietStage);
  bins[3] = 238;
  expect(meter.update(bins, 22, 0.04).pulse).toBeGreaterThan(0.6);
  for (let i = 0; i < 75; i++) meter.update(bins, 22, 0.04);
  expect(meter.levels.pulse).toBeLessThan(0.01);
  expect(meter.levels.bass).toBeGreaterThan(0.85);
  bins.fill(0);
  for (let i = 0; i < 180; i++) meter.update(bins, 22, 0.04);
  expect(meter.levels.strength).toBeLessThan(0.001);
});
