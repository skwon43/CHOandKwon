import { expect, it } from "vitest";
import { createClubLook } from "../src/venue/world-club";

it("selects the same room look for late arrivals and preserves uniform references", () => {
  const a = createClubLook(),
    b = createClubLook();
  const initial = a.base;
  a.update(16, false);
  expect(a.name).toBe("Acid");
  a.update(32, false);
  expect(a.name).toBe("Halogen");
  a.update(48, false);
  expect(a.name).toBe("Redline");
  a.update(63, false);
  b.update(15, false);
  expect(a.base).toBe(initial);
  expect(a.base.equals(b.base)).toBe(true);
  expect(a.shape.toArray()).toEqual([0.5, 0.5, 0]);
});

it("freezes automatic transitions for reduced motion and permits isolated previews", () => {
  const look = createClubLook();
  look.update(35, true);
  expect(look.name).toBe("Redline");
  look.select("Ultraviolet");
  look.update(35, false);
  expect(look.name).toBe("Ultraviolet");
  expect(look.shape.length()).toBe(0);
  look.select("Auto");
  look.update(35, false);
  expect(look.name).toBe("Halogen");
});
