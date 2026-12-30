import { describe, expect, it } from "vitest";
import { createVocalGate, vocalTiming } from "../src/audio/vocal-activity";

function frame(rate: number, hz: number, gain = 0.1, harmonics = true) {
  const samples = new Float32Array(2 ** Math.ceil(Math.log2(rate * 0.04)));
  for (let i = 0; i < samples.length; i++) {
    const t = (i * 2 * Math.PI * hz) / rate;
    samples[i] =
      gain *
      (Math.sin(t) +
        (harmonics
          ? 0.43 * Math.sin(2 * t) + 0.28 * Math.sin(4 * t) + 0.16 * Math.sin(6 * t)
          : 0));
  }
  return samples;
}

describe("remote vocal activity", () => {
  it("detects quieter vocals only at the higher sensitivity", () => {
    const soft = frame(48000, 195, 0.0039);
    const active = (mode: "soft" | "normal" | "loud") => {
      const gate = createVocalGate(48000);
      gate(soft, 0, mode);
      return gate(soft, 20, mode);
    };
    expect(active("soft")).toBe(true);
    expect(active("normal")).toBe(false);
    expect(active("loud")).toBe(false);
    const gate = createVocalGate(48000);
    gate(soft, 0, "soft");
    expect(gate(soft, 20, "soft")).toBe(true);
    expect(gate(soft, 40, "loud")).toBe(true);
    expect(gate(soft, 420, "loud")).toBe(false);
  });
  it.each([8000, 16000, 44100, 48000, 96000])(
    "accepts voiced harmonics at %i Hz without latching in silence",
    (rate) => {
      for (const pitch of [92, 155, 245, 440, 760]) {
        const gate = createVocalGate(rate);
        const voice = frame(rate, pitch);
        const quiet = new Float32Array(voice.length);
        expect(gate(voice, 0)).toBe(false);
        expect(gate(voice, 20)).toBe(true);
        expect(gate(quiet, 200)).toBe(true);
        expect(gate(voice, 240)).toBe(true);
        expect(gate(quiet, 240 + vocalTiming.holdMs - 1)).toBe(true);
        expect(gate(quiet, 240 + vocalTiming.holdMs)).toBe(false);
      }
    },
  );
  it("rejects silence, an isolated click, weak bleed, hum and test tones", () => {
    const gate = createVocalGate(48000);
    const click = new Float32Array(2048);
    click[1000] = 0.9;
    let now = 0;
    for (const sample of [
      new Float32Array(2048),
      click,
      frame(48000, 190, 0.0008),
      frame(48000, 60, 0.2, false),
      frame(48000, 440, 0.2, false),
    ]) {
      for (let i = 0; i < 15; i++) {
        now += 20;
        expect(gate(sample, now)).toBe(false);
      }
    }
  });
  it("rejects sustained broadband noise and still detects a louder voice", () => {
    const gate = createVocalGate(48000);
    const noise = new Float32Array(2048);
    let seed = 123;
    for (let i = 0; i < 80; i++) {
      for (let j = 0; j < noise.length; j++) {
        seed = (Math.imul(seed, 1664525) + 1013904223) | 0;
        noise[j] = (0.13 * seed) / 2147483648;
      }
      expect(gate(noise, i * 20)).toBe(false);
    }
    const voice = frame(48000, 210);
    expect(gate(voice, 1600)).toBe(false);
    expect(gate(voice, 1620)).toBe(true);
  });
  it("does not duck on isolated repeating bursts", () => {
    const gate = createVocalGate(48000);
    const voice = frame(48000, 180);
    const quiet = new Float32Array(voice.length);
    for (let i = 0; i < 20; i++)
      expect(gate(i % 2 ? voice : quiet, i * 20)).toBe(false);
    expect(gate(voice, 400)).toBe(true);
  });
  it("requires consecutive evidence and expires stale activity after a stalled tab", () => {
    const gate = createVocalGate(44100);
    const voice = frame(44100, 190);
    const silence = new Float32Array(2048);
    expect(gate(voice, 10)).toBe(false);
    expect(gate(silence, 80)).toBe(false);
    expect(gate(voice, 150)).toBe(false);
    expect(gate(voice, 170)).toBe(true);
    expect(gate(voice, 7000)).toBe(false);
    expect(gate(voice, 7020)).toBe(true);
    expect(gate(new Float32Array(0), 8000)).toBe(false);
  });
});
