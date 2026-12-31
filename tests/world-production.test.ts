import { expect, it } from "vitest";
import { vocalCeiling } from "../src/showcase/live-vocal-chain";
import { scanMusic } from "../src/venue/world-audio-map";
import { frameGate, safeRatio } from "../src/venue/world-gpu";
import { emptyWorldRoom, updateWorldRoom, worldMessage } from "../src/venue/world-room";
import { advanceProgram, changeDesk, type Program } from "../src/venue/world-show";
import { speakerImage } from "../src/venue/world-space";

it("limits high-DPI back buffers and 120 Hz animation callbacks", () => {
  expect(safeRatio(3840, 2160, 2)).toBeCloseTo(2 / 3);
  expect(safeRatio(8000, 200, 1) * 8000).toBeLessThanOrEqual(4096);
  const fast = frameGate();
  expect(
    Array.from({ length: 144 }, (_, i) => fast((1000 * i) / 144)).filter(Boolean),
  ).toHaveLength(60);
  const gate = frameGate();
  expect(
    Array.from({ length: 120 }, (_, i) => gate((1000 * i) / 120)).filter(Boolean),
  ).toHaveLength(60);
});
it("leaves time for a voice handshake then immediately restores the normal cadence", () => {
  const gate = frameGate();
  const phases = [false, true, false].map(
    (priority, second) =>
      Array.from({ length: 120 }, (_, i) =>
        gate(second * 1000 + (i * 1000) / 120, priority),
      ).filter(Boolean).length,
  );
  expect(phases).toEqual([60, 30, 60]);
});
it("detects a synthetic 120 BPM groove and avoids inventing beats in silence", () => {
  const samples = new Float32Array(160000);
  expect(scanMusic(samples, 10000).bpm).toBe(0);
  for (let i = 0; i < samples.length; i++) {
    const t = i % 5000;
    if (t < 1100)
      samples[i] = Math.sin(t * 0.044) * Math.exp(-t / 500) * (i < 80000 ? 0.12 : 1);
  }
  const result = scanMusic(samples, 10000);
  expect(result.bpm).toBe(120);
  expect(result.drops).toContain(8);
  expect(Math.abs(result.offset)).toBeLessThan(0.1);
});
it("handles quiet vocals, softens peaks and pans early reflections symmetrically", () => {
  expect(vocalCeiling(0.5)).toBe(0.5);
  expect(vocalCeiling(1)).toBeLessThan(0.97);
  expect(vocalCeiling(-1)).toBe(-vocalCeiling(1));
  expect(speakerImage(-3, 2, 0).pan).toBe(-speakerImage(3, 2, 0).pan);
  expect(speakerImage(0, 99, 0).depth).toBe(1);
});
const plan: Program = {
  bpm: 120,
  offset: 0,
  drops: [8],
  cues: [
    { at: 2, action: "Laser" },
    { at: 6, action: "Acid" },
  ],
};
it("keeps stage gestures independent from timed lights", () => {
  const desk = { ...changeDesk(undefined, "a", "Auto", 1000), program: plan };
  const hype = changeDesk(desk, "a", "Hype", 2950);
  const next = advanceProgram(hype, 1000, 3020);
  expect(next).toMatchObject({
    lasers: false,
    changedAt: 3000,
    gesture: { kind: "Hype", at: 2950 },
  });
  expect(changeDesk(next, "a", "Wave", 3100).gesture?.kind).toBe("Hype");
});
it("advances missed cues exactly once with original timestamps", () => {
  const desk = { ...changeDesk(undefined, "a", "Auto", 1000), program: plan };
  const late = advanceProgram(desk, 1000, 9500);
  expect(late).toMatchObject({
    cursor: 2,
    scene: "Acid",
    lasers: false,
    changedAt: 7000,
  });
  expect(advanceProgram(late, 1000, 9800)).toBe(late);
});
it("rejects invalid, duplicated, unauthorized and beyond-show cues", () => {
  const connectionId = "47a62adc-f240-40f5-8e6e-217100534500";
  const input = {
    type: "sync" as const,
    connectionId,
    program: { performanceId: "a", plan },
  };
  for (const patch of [
    { bpm: 182 },
    { offset: 3 },
    { cues: [plan.cues[0], plan.cues[0]] },
  ])
    expect(
      worldMessage.safeParse({
        ...input,
        program: { performanceId: "a", plan: { ...plan, ...patch } },
      }).success,
    ).toBe(false);
  const options = {
    state: emptyWorldRoom(),
    identity: { publicId: "act", displayName: "Act" },
    role: "performer" as const,
    mode: "local" as const,
    eventId: "0",
    now: 3500,
    performanceId: "a",
    showStart: 1000,
    showEnd: 10000,
  };
  updateWorldRoom({ ...options, message: { type: "join", connectionId } });
  expect(
    updateWorldRoom({ ...options, message: input, role: "audience" }).rejected,
  ).toBe("invalid-program");
  expect(updateWorldRoom({ ...options, message: input, showEnd: 7000 }).rejected).toBe(
    "invalid-program",
  );
  expect(updateWorldRoom({ ...options, message: input, showEnd: 9000 }).rejected).toBe(
    "invalid-program",
  );
  expect(updateWorldRoom({ ...options, message: input }).snapshot.desk?.cursor).toBe(1);
});
