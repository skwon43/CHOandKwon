import { createHash } from "node:crypto";
import {
  avatarColors,
  type Guest,
  type Position,
  type PresenceIdentity,
  type PresenceSnapshot,
} from "./presence";

export const VENUE_LEASE_MS = 4_000;
const MAX_GUESTS = 64;

type Member = { guest: Guest; expiresAt: number };
export type PresenceMembers = [string, Member][];
export function createPresenceRoom(initial: PresenceMembers = []) {
  const members = new Map<string, Member>(initial);

  return {
    state: () => Array.from(members.entries()),
    sync(
      membershipKey: string,
      identity: PresenceIdentity | null,
      position: Position | undefined,
      now: number,
    ): PresenceSnapshot | null {
      for (const [memberKey, member] of members) {
        if (member.expiresAt <= now) members.delete(memberKey);
      }

      let member = members.get(membershipKey);
      if (!member) {
        if (members.size >= MAX_GUESTS) return null;
        const id =
          identity?.publicId ??
          createHash("sha256").update(membershipKey).digest("hex").slice(0, 12);
        const colorHash = createHash("sha256").update(id).digest("hex");
        const spawnIndex = Number.parseInt(id.slice(0, 8), 16) % 66;
        const occupied = Array.from(members.values(), ({ guest }) => guest);
        let spawn: Position = { x: 0, z: 0.2 };
        for (let offset = 0; offset < 66; offset++) {
          const slot = (spawnIndex + offset) % 66;
          spawn = {
            x: ((slot % 11) - 5) * 0.68,
            z: 0.2 + Math.floor(slot / 11) * 0.84,
          };
          if (
            occupied.every(
              (guest) => Math.hypot(guest.x - spawn.x, guest.z - spawn.z) >= 0.63,
            )
          )
            break;
        }
        member = {
          guest: {
            id,
            colorIndex:
              Number.parseInt(colorHash.slice(0, 8), 16) % avatarColors.length,
            displayName: identity?.displayName ?? null,
            authenticated: Boolean(identity),
            ...spawn,
          },
          expiresAt: 0,
        };
      }

      const namedGuest = {
        ...member.guest,
        displayName: identity?.displayName ?? null,
        authenticated: Boolean(identity),
      };
      const guest = position ? { ...namedGuest, ...position } : namedGuest;
      members.set(membershipKey, { guest, expiresAt: now + VENUE_LEASE_MS });
      return {
        selfId: guest.id,
        guests: Array.from(members.values(), (entry) => entry.guest),
      };
    },

    leave(membershipKey: string) {
      members.delete(membershipKey);
    },
  };
}
