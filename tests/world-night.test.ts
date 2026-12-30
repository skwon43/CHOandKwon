import { FogExp2, Points, Scene, SpotLight } from "three";
import { expect, it } from "vitest";
import { artistFocus, createNight, houseCue } from "../src/venue/world-night";

it("opens with one blackout, isolates the stage, then fades in the rig", () => {
  expect(houseCue(0.4, true, false)).toEqual({ blackout: 1, key: 0, rig: 0 });
  expect(houseCue(1.4, true, false)).toEqual({ blackout: 0, key: 1, rig: 0 });
  expect(houseCue(2, true, false).rig).toBeGreaterThan(0);
  expect(houseCue(3.4, true, false)).toEqual(houseCue(82, true, false));
  expect(houseCue(82, true, false)).toMatchObject({ blackout: 0, rig: 1 });
});

it("hands the artist light back to the opening and final credit", () => {
  expect(artistFocus(1, 60, true, 1.6)).toBe(0);
  expect(artistFocus(20, 60, false, -1)).toBe(0);
  expect(artistFocus(20, 60, true, -1)).toBeCloseTo(0.54);
  expect(artistFocus(20, 60, true, 1.6)).toBeCloseTo(1);
  expect(artistFocus(20, 60, false, 3.2)).toBe(0);
  expect(artistFocus(58, 60, true, 1.6)).toBe(0);
});
it("skips blackout for standby and reduced motion", () => {
  for (const t of [0, 0.45, 1, 3]) {
    expect(houseCue(t, false, false).blackout).toBe(0);
    expect(houseCue(t, true, true)).toEqual(houseCue(40, true, true));
    expect(houseCue(t, true, true).blackout).toBe(0);
  }
});

it("respects the quality budget and returns the original fog on disposal", () => {
  const room = new Scene(),
    actors = new Scene();
  const fog = new FogExp2(0x111020, 0.017);
  room.fog = actors.fog = fog;
  const night = createNight(room, actors, [0, 0.75, -10.91]);
  const dust = actors.getObjectByProperty("type", "Points");
  const spot = actors.getObjectByProperty("type", "SpotLight");
  if (!(dust instanceof Points) || !(spot instanceof SpotLight))
    throw Error("Missing atmospheric lights");
  const cue = houseCue(4, true, false);
  night.update(cue, 0.03, "high", false, true);
  expect(spot.intensity).toBeGreaterThan(0);
  expect(dust.visible).toBe(true);
  night.update(cue, 0.03, "balanced", false, true);
  expect(dust.geometry.drawRange.count).toBe(620);
  night.update(cue, 0.03, "low", false, false);
  expect(dust.visible).toBe(false);
  expect(spot.intensity).toBe(0);
  night.update(cue, 0.03, "high", true, true);
  expect(dust.visible).toBe(false);
  night.dispose();
  expect(actors.children).toHaveLength(0);
  expect(actors.fog).toBe(fog);
  expect(room.fog).toBe(fog);
});
