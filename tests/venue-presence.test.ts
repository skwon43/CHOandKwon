import { describe, expect, test } from "vitest";
import { parsePresenceMessage } from "../src/venue/presence";
import { createPresenceRoom, VENUE_LEASE_MS } from "../src/venue/presence-room";

const alice = "34b6e930-b0e2-4e74-a7f6-f57e91a82a05";
const bob = "86c016df-72f0-4573-b6dc-e6addcc4fc88";

describe("venue presence", () => {
  test("validates messages and clamps movement to the audience floor", () => {
    expect(parsePresenceMessage({ type: "leave", key: "guest" })).toBeNull();
    expect(parsePresenceMessage({ type: "move", key: alice })).toBeNull();
    expect(
      parsePresenceMessage({ type: "sync", key: alice, position: { x: NaN, z: 0 } }),
    ).toBeNull();
    expect(
      parsePresenceMessage({ type: "sync", key: alice, position: { x: 25, z: -12 } }),
    ).toEqual({
      type: "sync",
      key: alice,
      position: { x: 5, z: -1.9 },
    });
  });

  test("shares independent guests and reflects validated movement", () => {
    const room = createPresenceRoom();
    const first = room.sync(alice, undefined, 0);
    const second = room.sync(bob, { x: 3, z: 2 }, 100);

    expect(first?.guests).toHaveLength(1);
    expect(second?.guests).toHaveLength(2);
    expect(first?.selfId).not.toBe(second?.selfId);
    expect(room.sync(alice, undefined, 200)?.guests).toContainEqual(
      expect.objectContaining({ id: second?.selfId, x: 3, z: 2 }),
    );
  });

  test("expires a disconnected guest and restores its identity on a later heartbeat", () => {
    const room = createPresenceRoom();
    const first = room.sync(alice, undefined, 0);
    const stillPresent = room.sync(bob, undefined, VENUE_LEASE_MS - 1);
    const expired = room.sync(bob, undefined, VENUE_LEASE_MS);

    expect(stillPresent?.guests).toHaveLength(2);
    expect(expired?.guests).toHaveLength(1);
    const returned = room.sync(alice, { x: -1, z: 2 }, VENUE_LEASE_MS + 100);
    expect(returned?.selfId).toBe(first?.selfId);
    expect(returned?.guests).toContainEqual(
      expect.objectContaining({ id: first?.selfId, x: -1, z: 2 }),
    );
  });

  test("places a new avatar away from an occupied spawn point", () => {
    const preferred = createPresenceRoom().sync(bob, undefined, 0)?.guests[0];
    if (!preferred) throw new Error("Expected a preferred spawn position");

    const room = createPresenceRoom();
    room.sync(alice, { x: preferred.x, z: preferred.z }, 0);
    const joined = room.sync(bob, undefined, 100);
    const alternate = joined?.guests.find((guest) => guest.id === joined.selfId);
    if (!alternate) throw new Error("Expected a second spawn position");
    expect(
      Math.hypot(alternate.x - preferred.x, alternate.z - preferred.z),
    ).toBeGreaterThan(0.6);
  });

  test("only the matching membership key removes its guest", () => {
    const room = createPresenceRoom();
    const first = room.sync(alice, undefined, 0);
    const second = room.sync(bob, undefined, 10);
    room.leave(second?.selfId ?? "");
    expect(room.sync(alice, undefined, 20)?.guests).toHaveLength(2);
    room.leave(bob);
    expect(room.sync(alice, undefined, 30)?.guests).toEqual(first?.guests);
  });
});
