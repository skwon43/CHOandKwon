import { expect, it } from "vitest";
import { createDanceCombo } from "../src/venue/world-combo";
import { createShowDynamics } from "../src/venue/world-dynamics";
import { createEffectBudget } from "../src/venue/world-effect-budget";

it("queues on beat, bounds pending steps and clears stale choreography", () => {
  const seen: (number | undefined)[] = [];
  const c = createDanceCombo((n) => seen.push(n));
  c.tick("a", 1, 0);
  [2, 2, 4, 5, 7, 8, 9].forEach((n, i) => {
    c.input(n, i * 60);
  });
  expect(c.list).toBe("4 → 5 → 7 → 9");
  c.tick("a", 1.5, 400);
  expect(seen).toEqual([2]);
  c.tick("a", 2, 600);
  c.tick("a", 3.1, 1150);
  expect(seen).toEqual([2, 4, 5]);
  c.input(0, 1180);
  c.tick("a", 4, 1600);
  expect(seen.at(-1)).toBe(0);
  c.input(3, 2000);
  c.input(6, 2300);
  c.tick("b", 0, 2400);
  expect(c.list).toBe("");
  c.input(undefined, 2600);
  expect(seen.at(-1)).toBeUndefined();
});
it("aligns authored drops on late entry, ignores local detections for jumps and honors reduced motion", () => {
  const x = createShowDynamics();
  expect(x.update("a", 9.9, 0, [10], 0, true).dip).toBeGreaterThan(0.65);
  const early = x.update("a", 10.26, 0, [10], 1, true);
  const late = createShowDynamics().update("a", 10.26, 0, [10], 0, true);
  expect(early.jump).toBeCloseTo(0.21);
  expect(early).toEqual(late);
  expect(late.fogAge).toBeCloseTo(0.26);
  expect(late.burst).toBeGreaterThan(0.4);
  expect(x.update("a", 10.3, 100, [10], 1, false)).toEqual({
    heat: 0,
    burst: 0,
    dip: 0,
    jump: 0,
    fogAge: -1,
  });
  x.update("b", 6, 0, undefined, 0, true);
  const local = x.update("b", 6.2, 0, undefined, 0.99, true);
  expect(local.jump).toBe(0);
  expect(local.burst).toBeGreaterThan(0);
});
it("smooths five energy levels, avoids repeating fog and resets between tracks", () => {
  const x = createShowDynamics();
  for (const [i, n] of [0, 20, 40, 60, 80].entries()) {
    for (let j = 0; j < 40; j++) x.update("song", j / 10, n, [], 0, true);
    expect(x.frame.heat).toBeCloseTo(i / 4, 3);
  }
  for (let j = 40; j < 155; j++) x.update("song", j / 10, 100, [], 0, true);
  expect(x.frame.fogAge).toBe(-1);
  expect(x.update("next", 1, 100, [], 0, true).heat).toBe(0);
});
it("requires sustained pressure, recovers gradually and respects fixed settings", () => {
  const fx = createEffectBudget();
  const run = (n: number, ms: number) => {
    for (let i = 0; i < n; i++) fx.frame(ms, true);
    return fx.level;
  };
  expect(run(59, 50)).toBe(0);
  expect(run(1, 1100)).toBe(0);
  expect(run(60, 50)).toBe(1);
  expect(run(60, 50)).toBe(2);
  expect(run(300, 20)).toBe(1);
  expect(run(300, 20)).toBe(0);
  run(60, 50);
  fx.frame(50, false);
  expect(fx.level).toBe(0);
});
