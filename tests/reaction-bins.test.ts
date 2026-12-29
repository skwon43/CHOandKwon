import { expect, it } from "vitest";
import { highlight, reactionBin } from "../src/showcase/reaction-bins";

it("uses server set boundaries and hides unavailable or partial data", () => {
  const bin = (t: number) => reactionBin(new Date(1000), new Date(9000), new Date(t));
  expect([999, 1000, 1999, 2000, 8999, 9000].map(bin)).toEqual([
    undefined,
    0,
    0,
    1,
    7,
    undefined,
  ]);
  const bins = [0, 1, 3, 0, 3, 2, 0, 0];
  expect(highlight(bins, 9)).toEqual({ peak: 3, index: 2 });
  expect(highlight(bins, 10)).toBeNull();
  expect(highlight([], 0)).toBeNull();
  expect(highlight(null, 1)).toBeNull();
});
