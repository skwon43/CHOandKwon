import { describe, expect, it } from "vitest";
import { nearbySeatPrompt, renderWorldSeat } from "../src/venue/world-seat-render";
import {
  seatActorHeading,
  WORLD_SEAT_SIT_MS,
  WORLD_SEAT_STAND_MS,
  type WorldSeatAnchor,
  worldSeatPoint,
} from "../src/venue/world-seats";

const anchor: WorldSeatAnchor = {
  seatId: "RaisedSofa-02",
  seatType: "sofa",
  collisionId: "RaisedSofa",
  position: [4.3, 0.9, -3],
  rotation: Math.PI / 2,
  approachPosition: [3.62, 0.45, -3],
  exitPosition: [3.65, 0.45, -2.9],
  animationType: "seated-sofa",
  seatHeight: 0.45,
  supportHeight: 0.45,
};

describe("visible venue seat state", () => {
  it("shows the closest reachable seat and its occupancy on the correct floor", () => {
    const pose = worldSeatPoint(anchor.approachPosition);
    const other = {
      ...anchor,
      seatId: "RaisedSofa-01",
      position: [4.3, 0.9, -3.25],
      approachPosition: [3.62, 0.45, -3.25],
    } satisfies WorldSeatAnchor;
    expect(nearbySeatPrompt([other, anchor], pose, new Set())).toMatchObject({
      seatId: anchor.seatId,
      state: "available",
    });
    expect(
      nearbySeatPrompt([other, anchor], pose, new Set([anchor.seatId])),
    ).toMatchObject({
      seatId: anchor.seatId,
      state: "occupied",
    });
    expect(nearbySeatPrompt([anchor], { ...pose, floor: 0 }, new Set())).toBeNull();
  });

  it("starts from the actual approach pose and returns to the authored exit", () => {
    const guest = { x: 3.75, y: 3.1, floor: 0.45, heading: 1 };
    const sit = { phase: "sitting", seatId: anchor.seatId, startedAt: 10_000 } as const;
    const initial = renderWorldSeat(anchor, sit, guest, sit.startedAt - 5);
    expect(initial).toMatchObject({
      progress: 0,
      x: guest.x,
      y: guest.floor,
      z: -guest.y,
      heading: guest.heading,
    });
    expect(initial.standingOrigin).toEqual([guest.x, guest.floor, -guest.y]);
    const settled = renderWorldSeat(
      anchor,
      sit,
      guest,
      sit.startedAt + WORLD_SEAT_SIT_MS,
    );
    expect([settled.x, settled.y, settled.z]).toEqual(anchor.position);
    expect(settled.heading).toBeCloseTo(seatActorHeading(anchor));

    const stand = { ...sit, phase: "standing" } as const;
    const released = renderWorldSeat(
      anchor,
      stand,
      guest,
      stand.startedAt + WORLD_SEAT_STAND_MS,
    );
    expect([released.x, released.y, released.z]).toEqual(anchor.exitPosition);
    expect(released.cameraLowering).toBe(0);
    expect(renderWorldSeat(anchor, sit, guest, sit.startedAt, true).progress).toBe(1);
  });
});
