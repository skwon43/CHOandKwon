import { expect, it } from "vitest";
import { stageCredit } from "../src/venue/world-stage-bill";

it("follows the song clock across the intro, a late join and the last five seconds", () => {
  expect(stageCredit(0.8, 48, true, false)).toEqual({ amount: 0, close: 0 });
  expect(stageCredit(4, 48, true, false).amount).toBe(1);
  expect(stageCredit(19, 48, true, false).amount).toBe(0);
  expect(stageCredit(36, 48, true, false).amount).toBe(1);
  expect(stageCredit(43, 48, true, false).close).toBe(0);
  expect(stageCredit(44.75, 48, true, false).close).toBeCloseTo(0.5);
  expect(stageCredit(47, 48, true, false)).toEqual({ amount: 1, close: 1 });
  expect(stageCredit(4, 48, true, false).close).toBe(0);
});

it("keeps a steady bill in standby and reduced motion and skips the final fade on loops", () => {
  expect(stageCredit(47, 48, false, false)).toEqual({ amount: 1, close: 0 });
  expect(stageCredit(47, 48, true, true)).toEqual({ amount: 1, close: 0 });
  expect(stageCredit(47, 0, true, false).close).toBe(0);
  expect(stageCredit(8, 9, true, false).close).toBe(0);
});
