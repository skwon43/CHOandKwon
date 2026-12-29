import { expect, it } from "vitest";
import { lookSpeed, touchVector } from "../src/venue/touch-motion";

it("keeps the thumb dead zone and limits diagonal steps", () => {
  expect(touchVector(3, 6)).toEqual({ right: 0, ahead: 0 });
  const v = touchVector(90, -90);
  expect(v.right).toBe(v.ahead);
  expect(Math.hypot(v.right, v.ahead)).toBeCloseTo(0.48);
  expect(touchVector(-22, 0).right).toBeLessThan(0);
  expect([NaN, 0, 0.5, 1.5, 9].map(lookSpeed)).toEqual([1, 1, 0.5, 1.5, 1]);
});
