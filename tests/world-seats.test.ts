import { describe, expect, it } from "vitest";
import seatManifest from "../public/world/art-03/seat-anchors.json";
import {
  emptyWorldRoom,
  updateWorldRoom,
  type WorldMessage,
  worldMessage,
} from "../src/venue/world-room";
import {
  seatActorHeading,
  WORLD_SEAT_SIT_MS,
  WORLD_SEAT_STAND_MS,
  type WorldSeatAnchor,
  worldSeatPoint,
} from "../src/venue/world-seats";

const first = {
  publicId: "44444444-4444-4444-8444-444444444444",
  displayName: "Artist",
};
const second = {
  publicId: "55555555-5555-4555-8555-555555555555",
  displayName: "Guest",
};
const firstTab = "11111111-1111-4111-8111-111111111111";
const secondTab = "22222222-2222-4222-8222-222222222222";
const replacementTab = "33333333-3333-4333-8333-333333333333";

const anchors = seatManifest.seats as unknown as readonly WorldSeatAnchor[];
function anchorForFixture(id: string) {
  const anchor = anchors.find(({ seatId }) => seatId === id);
  if (!anchor) throw new Error(`Missing seat fixture ${id}`);
  return anchor;
}
const sofa = anchorForFixture("WestSofa1-01");
const adjacent = anchorForFixture("WestSofa1-02");
const stool = anchorForFixture("BarStool1-01");

function fixture(
  mode: "local" | "preview" | "production" = "local",
  env: Readonly<Record<string, string>> = {},
) {
  const state = emptyWorldRoom();
  function update(identity: typeof first, message: WorldMessage, now: number) {
    return updateWorldRoom({
      state,
      identity,
      role: "audience",
      message,
      mode,
      now,
      eventId: "interaction",
      env,
    });
  }
  function put(identity: typeof first, point: ReturnType<typeof worldSeatPoint>) {
    const guest = state.members[identity.publicId];
    guest.pose = { ...point, surface: "Main" };
    Object.assign(guest.guest, point);
  }
  function sit(
    identity: typeof first,
    connectionId: string,
    { seatId }: WorldSeatAnchor,
    now: number,
  ) {
    return update(identity, { type: "sit", connectionId, seatId }, now).snapshot;
  }
  function guest(identity: typeof first) {
    return state.members[identity.publicId]?.guest;
  }
  update(first, { type: "join", connectionId: firstTab }, 1000);
  return { update, put, sit, guest };
}

describe("authoritative local seats", () => {
  it("accepts bounded seat commands and rejects client-supplied seat poses", () => {
    expect(
      worldMessage.safeParse({
        type: "sit",
        connectionId: firstTab,
        seatId: sofa.seatId,
      }).success,
    ).toBe(true);
    expect(
      worldMessage.safeParse({
        type: "sit",
        connectionId: firstTab,
        seatId: "a".repeat(65),
      }).success,
    ).toBe(false);
    expect(
      worldMessage.safeParse({
        type: "sit",
        connectionId: firstTab,
        seatId: sofa.seatId,
        floor: 10,
      }).success,
    ).toBe(false);
    expect(
      worldMessage.safeParse({
        type: "stand",
        connectionId: firstTab,
        exitPosition: [0, 0, 0],
      }).success,
    ).toBe(false);
  });

  it.each(["preview", "production"] as const)("gates claims out of %s", (mode) => {
    const room = fixture(mode);
    room.put(first, worldSeatPoint(sofa.approachPosition));
    const snapshot = room.sit(first, firstTab, sofa, 1100);
    expect(snapshot.seatRejection).toBe("unavailable");
    expect(snapshot.seatsEnabled).toBeUndefined();
    expect(room.guest(first)?.seat).toBeUndefined();
  });

  it("rejects unknown seats, far requests, and overlapping furniture", () => {
    const room = fixture();
    expect(
      room.update(
        first,
        { type: "sit", connectionId: firstTab, seatId: "missing" },
        1100,
      ).snapshot.seatRejection,
    ).toBe("invalid-seat");
    expect(room.sit(first, firstTab, sofa, 1200).seatRejection).toBe("too-far");
    const approach = worldSeatPoint(sofa.approachPosition);
    room.put(first, { ...approach, x: approach.x - 0.17 });
    expect(room.sit(first, firstTab, sofa, 1300).seatRejection).toBe("blocked");
    room.put(first, approach);
    expect(room.sit(first, firstTab, sofa, 1400).seatRejection).toBeUndefined();
  });

  it("retains the actual validated approach through sitting and places the player at the authored exit", () => {
    const room = fixture();
    const approach = worldSeatPoint(sofa.approachPosition);
    const from = { ...approach, x: approach.x + 0.1 };
    room.put(first, from);
    const sitAt = 1100;
    const snapshot = room.sit(first, firstTab, sofa, sitAt);
    expect(snapshot).toMatchObject({ serverTime: sitAt, seatsEnabled: true });
    expect(room.guest(first)).toMatchObject({
      ...from,
      clip: "Idle",
      seat: { seatId: sofa.seatId, phase: "sitting", startedAt: sitAt },
    });
    expect(room.sit(first, firstTab, sofa, sitAt + 20).seatRejection).toBeUndefined();
    expect(room.guest(first)?.seat?.startedAt).toBe(sitAt);
    const move = {
      type: "sync",
      connectionId: firstTab,
      pose: { x: from.x + 0.5, y: from.y, heading: 1, clip: "Walk" },
    } as const;
    room.update(first, move, sitAt + 200);
    expect(room.guest(first)).toMatchObject({ ...from, heading: 0, clip: "Idle" });
    const early = room.update(
      first,
      { type: "stand", connectionId: firstTab },
      sitAt + 250,
    );
    expect(early.snapshot.seatRejection).toBe("transition");
    const settledAt = sitAt + WORLD_SEAT_SIT_MS;
    room.update(first, move, settledAt);
    const cushion = worldSeatPoint(sofa.position);
    expect(room.guest(first)).toMatchObject({
      x: cushion.x,
      y: cushion.y,
      floor: approach.floor,
      heading: seatActorHeading(sofa),
      clip: "Idle",
      seat: { seatId: sofa.seatId, phase: "seated", startedAt: settledAt },
    });

    const standAt = settledAt + 100;
    room.update(first, { type: "stand", connectionId: firstTab }, standAt);
    expect(room.guest(first)?.seat).toEqual({
      seatId: sofa.seatId,
      phase: "standing",
      startedAt: standAt,
    });
    room.update(first, { type: "stand", connectionId: firstTab }, standAt + 100);
    expect(room.guest(first)?.seat?.startedAt).toBe(standAt);
    const done = standAt + WORLD_SEAT_STAND_MS;
    room.update(first, move, done);
    const exit = worldSeatPoint(sofa.exitPosition);
    expect(room.guest(first)).toMatchObject({ ...exit, clip: "Idle" });
    expect(room.guest(first)?.seat).toBeUndefined();
    room.update(
      first,
      {
        ...move,
        pose: { ...move.pose, x: exit.x + 0.2, y: exit.y },
      },
      done + 100,
    );
    expect(room.guest(first)?.x).toBeGreaterThan(exit.x);
  });

  it("provides one winner for the same seat and allows simultaneous adjacent seats", () => {
    const room = fixture();
    room.update(second, { type: "join", connectionId: secondTab }, 1010);
    const approach = worldSeatPoint(sofa.approachPosition);
    room.put(first, approach);
    room.put(second, approach);
    expect(room.sit(first, firstTab, sofa, 1100).seatRejection).toBeUndefined();
    expect(room.sit(second, secondTab, sofa, 1100).seatRejection).toBe("occupied");
    room.put(second, worldSeatPoint(adjacent.approachPosition));
    expect(room.sit(second, secondTab, adjacent, 1110).seatRejection).toBeUndefined();
    expect(room.guest(first)?.seat?.seatId).toBe(sofa.seatId);
    expect(room.guest(second)?.seat?.seatId).toBe(adjacent.seatId);
  });

  it("holds a seat when the exit is blocked and reserves its path during standing", () => {
    const room = fixture();
    room.update(second, { type: "join", connectionId: secondTab }, 1010);
    room.put(first, worldSeatPoint(stool.approachPosition));
    expect(room.sit(first, firstTab, stool, 1100).seatRejection).toBeUndefined();
    const exit = worldSeatPoint(stool.exitPosition);
    room.put(second, exit);
    const requested = room.update(
      first,
      { type: "stand", connectionId: firstTab },
      1850,
    );
    expect(requested.snapshot.seatRejection).toBe("blocked");
    expect(room.guest(first)?.seat?.phase).toBe("seated");
    const nearby = { ...exit, x: exit.x - 0.67 };
    room.put(second, nearby);
    expect(
      room.update(first, { type: "stand", connectionId: firstTab }, 1900).snapshot
        .seatRejection,
    ).toBeUndefined();
    room.update(
      second,
      {
        type: "sync",
        connectionId: secondTab,
        pose: { x: exit.x - 0.05, y: exit.y, heading: 0, clip: "Walk" },
      },
      2000,
    );
    expect(room.guest(second)?.x).toBe(nearby.x);
    expect(room.guest(first)?.seat?.phase).toBe("standing");
  });

  it("keeps the claim on same-account replacement and expires it with its active lease", () => {
    const room = fixture();
    room.put(first, worldSeatPoint(sofa.approachPosition));
    room.sit(first, firstTab, sofa, 1100);
    room.update(first, { type: "join", connectionId: replacementTab }, 1900);
    const staleStand = room.update(
      first,
      { type: "stand", connectionId: firstTab },
      1910,
    );
    expect(staleStand.snapshot).toMatchObject({
      active: false,
      seatRejection: "unavailable",
    });
    expect(
      room.update(first, { type: "leave", connectionId: firstTab }, 1920).snapshot
        .active,
    ).toBe(false);
    expect(room.guest(first)?.seat?.phase).toBe("seated");
    room.update(second, { type: "join", connectionId: secondTab }, 6500);
    room.put(second, worldSeatPoint(sofa.approachPosition));
    expect(room.sit(second, secondTab, sofa, 6899).seatRejection).toBe("occupied");
    expect(room.sit(second, secondTab, sofa, 6900).seatRejection).toBeUndefined();
    expect(room.guest(first)).toBeUndefined();
  });

  it("releases immediately for an authorized leave", () => {
    const room = fixture();
    room.put(first, worldSeatPoint(sofa.approachPosition));
    room.sit(first, firstTab, sofa, 1100);
    room.update(first, { type: "leave", connectionId: firstTab }, 1200);
    room.update(second, { type: "join", connectionId: secondTab }, 1201);
    room.put(second, worldSeatPoint(sofa.approachPosition));
    expect(room.sit(second, secondTab, sofa, 1300).seatRejection).toBeUndefined();
  });

  it.each([first, second])(
    "blocks gestures while $displayName is seat-engaged",
    (seated) => {
      const room = fixture("local", {
        WORLD_EASTER_ENABLED: "true",
        WORLD_EASTER_ALLOW_LOCAL: "true",
        WORLD_EASTER_DEVELOPER_ID: first.publicId,
        WORLD_EASTER_PARTNER_ID: second.publicId,
      });
      room.update(second, { type: "join", connectionId: secondTab }, 1010);
      room.update(
        second,
        { type: "consent", connectionId: secondTab, consent: true },
        1030,
      );
      room.put(seated, worldSeatPoint(sofa.approachPosition));
      room.sit(seated, seated === first ? firstTab : secondTab, sofa, 1100);
      const response = room.update(
        first,
        { type: "gesture", connectionId: firstTab },
        1200,
      );
      expect(response.snapshot.gestureAvailable).toBe(false);
      expect(response.rejected).toBe("seat-engaged");
      expect(response.snapshot.gesture).toBeNull();
    },
  );

  it.each(anchors)("accepts the authored approach and exit for $seatId", (anchor) => {
    const room = fixture();
    room.put(first, worldSeatPoint(anchor.approachPosition));
    expect(room.sit(first, firstTab, anchor, 1100).seatRejection).toBeUndefined();
    const stand = room.update(first, { type: "stand", connectionId: firstTab }, 1750);
    expect(stand.snapshot.seatRejection).toBeUndefined();
    expect(room.guest(first)?.seat?.phase).toBe("standing");
    room.update(first, { type: "sync", connectionId: firstTab }, 2300);
    expect(room.guest(first)).toMatchObject(worldSeatPoint(anchor.exitPosition));
    expect(room.guest(first)?.seat).toBeUndefined();
  });
});
