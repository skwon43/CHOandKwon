import seatManifest from "../../public/world/art-03/seat-anchors.json";
import {
  getStudioSpawn,
  moveStudioPlayer,
  type StudioPlan,
  type StudioPose,
  type StudioRole,
} from "./studio-motion";
import type {
  WorldGuest,
  WorldSeatCommand,
  WorldSeatRejection,
  WorldSeatState,
} from "./world-contract";
import {
  blocksReservedSeatWalk,
  canReachWorldSeat,
  distanceFromWorldSeatPath,
  seatActorHeading,
  seatCushionPoint,
  WORLD_SEAT_SIT_MS,
  WORLD_SEAT_STAND_MS,
  WORLD_SEAT_TRANSITION_REACH,
  type WorldSeatAnchor,
  worldSeatOccupiedPath,
  worldSeatPathsOverlap,
  worldSeatPoint,
} from "./world-seats";

type SeatMember = { pose: StudioPose; guest: WorldGuest };
type SeatUpdate = { seat: WorldSeatState | null; pose?: StudioPose; heading?: number };
type SeatResult = { update?: SeatUpdate; rejection?: WorldSeatRejection };
type Point = Pick<StudioPose, "x" | "y" | "floor">;

const seats = new Map(
  (seatManifest.seats as unknown as readonly WorldSeatAnchor[]).map((anchor) => [
    anchor.seatId,
    anchor,
  ]),
);
const positionTolerance = 0.002;

function seatPose(anchor: WorldSeatAnchor, surface: string): StudioPose {
  return { ...seatCushionPoint(anchor), surface };
}

function occupiedPath(member: SeatMember) {
  const seat = member.guest.seat;
  return worldSeatOccupiedPath(member.guest, seat ? seats.get(seat.seatId) : undefined);
}

function reaches(plan: StudioPlan, from: StudioPose, to: Point, role: StudioRole) {
  const moved = moveStudioPlayer(plan, from, [to.x - from.x, to.y - from.y], role);
  return (
    !moved.hit &&
    Math.hypot(moved.pose.x - to.x, moved.pose.y - to.y) <= positionTolerance &&
    Math.abs(moved.pose.floor - to.floor) <= positionTolerance
  );
}

function clearSeatPath(
  plan: StudioPlan,
  from: StudioPose,
  to: Point,
  anchor: WorldSeatAnchor,
  role: StudioRole,
  neighbors: readonly SeatMember[],
  sitting = false,
) {
  const movement = { from, to };
  const spacing = plan.avatar.radius * 2;
  const seatPassage = {
    ...plan,
    // The counter proxy includes its recessed knee space. The stool cushion
    // center clears that conservative proxy by 0.294 m.
    avatar:
      anchor.seatType === "bar-stool"
        ? { ...plan.avatar, radius: plan.avatar.radius - 0.01 }
        : plan.avatar,
    collision_boxes: plan.collision_boxes.filter(({ id }) => id !== anchor.collisionId),
  };
  return (
    Math.hypot(from.x - to.x, from.y - to.y) <= WORLD_SEAT_TRANSITION_REACH &&
    reaches(seatPassage, from, to, role) &&
    neighbors.every((other) => {
      const occupied = occupiedPath(other);
      if (!worldSeatPathsOverlap(movement, occupied, spacing)) return true;
      // Walkers can already share space under the movement rules. A sit may
      // leave that overlap when it travels away from the other walker.
      return (
        sitting &&
        !other.guest.seat &&
        distanceFromWorldSeatPath(other.pose, movement) >=
          distanceFromWorldSeatPath(other.pose, { from, to: from }) -
            positionTolerance &&
        distanceFromWorldSeatPath(other.pose, { from: to, to }) >= spacing
      );
    })
  );
}

export function requestWorldSeat(
  plan: StudioPlan,
  member: SeatMember,
  members: readonly SeatMember[],
  command: WorldSeatCommand,
  role: StudioRole,
  now: number,
): SeatResult {
  const current = member.guest.seat;
  const neighbors = members.filter((other) => other !== member);
  if (command.type === "sit") {
    const anchor = seats.get(command.seatId);
    if (!anchor) return { rejection: "invalid-seat" };
    if (current) {
      if (current.phase === "standing") return { rejection: "transition" };
      return current.seatId === command.seatId ? {} : { rejection: "already-seated" };
    }
    if (!canReachWorldSeat(member.pose, anchor)) return { rejection: "too-far" };
    if (neighbors.some(({ guest }) => guest.seat?.seatId === command.seatId))
      return { rejection: "occupied" };
    const approach = worldSeatPoint(anchor.approachPosition);
    const cushion = seatPose(anchor, member.pose.surface);
    if (
      !reaches(plan, member.pose, approach, role) ||
      !clearSeatPath(plan, member.pose, cushion, anchor, role, neighbors, true)
    ) {
      return { rejection: "blocked" };
    }
    return {
      update: { seat: { seatId: command.seatId, phase: "sitting", startedAt: now } },
    };
  }

  if (!current) return { rejection: "not-seated" };
  if (current.phase === "standing") return {};
  if (current.phase !== "seated") return { rejection: "transition" };
  const anchor = seats.get(current.seatId);
  if (!anchor) return { rejection: "invalid-seat" };
  const exit = { ...worldSeatPoint(anchor.exitPosition), surface: member.pose.surface };
  if (
    !reaches(plan, exit, exit, role) ||
    !clearSeatPath(plan, member.pose, exit, anchor, role, neighbors)
  ) {
    return { rejection: "blocked" };
  }
  return {
    update: { seat: { seatId: current.seatId, phase: "standing", startedAt: now } },
  };
}

export function advanceWorldSeat(
  plan: StudioPlan,
  member: SeatMember,
  now: number,
): SeatUpdate | null {
  const seat = member.guest.seat;
  if (!seat) return null;
  const anchor = seats.get(seat.seatId);
  if (!anchor) return { seat: null, pose: getStudioSpawn(plan) };

  if (seat.phase === "sitting" && now >= seat.startedAt + WORLD_SEAT_SIT_MS) {
    return {
      seat: { ...seat, phase: "seated", startedAt: seat.startedAt + WORLD_SEAT_SIT_MS },
      pose: seatPose(anchor, member.pose.surface),
      heading: seatActorHeading(anchor),
    };
  }
  if (seat.phase === "standing" && now >= seat.startedAt + WORLD_SEAT_STAND_MS) {
    const exit = {
      ...worldSeatPoint(anchor.exitPosition),
      surface: member.pose.surface,
    };
    return {
      seat: null,
      pose: reaches(plan, exit, exit, member.guest.role) ? exit : getStudioSpawn(plan),
    };
  }
  return null;
}

export function seatReservationsBlockWalk(
  plan: StudioPlan,
  walker: SeatMember,
  destination: StudioPose,
  members: readonly SeatMember[],
) {
  return blocksReservedSeatWalk(
    walker.pose,
    destination,
    members.map(({ guest }) => guest),
    (id) => seats.get(id),
    plan.avatar.radius,
    walker.guest.id,
  );
}
