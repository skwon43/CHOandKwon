import { expect, it } from "vitest";
import { roomInterval, signalInterval } from "../src/venue/room-timing";

it("backs off idle views below the world lease without slowing an active crowd", () => {
  expect(roomInterval(false, false, 0)).toBe(340);
  expect(roomInterval(false, false, 0, 6)).toBe(650);
  expect(roomInterval(true, false, 0, 6)).toBe(1500);
  expect(roomInterval(false, false, 1, 6)).toBe(400);
  expect(roomInterval(false, true, 0)).toBe(900);
  expect(roomInterval(false, false, 0, 18)).toBe(900);
  expect(roomInterval(false, true, 0, 18)).toBe(1200);
  expect(roomInterval(false, true, 1, 18)).toBe(400);
  expect(roomInterval(true, false, 0)).toBe(1500);
  expect([1, 2, 3, 4, 100].map((n) => roomInterval(false, false, n))).toEqual([
    400, 800, 1600, 3000, 3000,
  ]);
});
it("keeps fast negotiations and limits failed requests", () => {
  expect(signalInterval(true, false, 0)).toBe(500);
  expect(signalInterval(false, true, 0)).toBe(500);
  expect(signalInterval(true, true, 0)).toBe(1500);
  expect(signalInterval(false, true, 100)).toBe(8000);
  expect(signalInterval(false, false, 0, true)).toBe(150);
  expect(signalInterval(true, false, 0, true)).toBe(500);
  expect(signalInterval(false, true, 0, true)).toBe(500);
  expect(signalInterval(false, false, 2, true)).toBe(1000);
});
