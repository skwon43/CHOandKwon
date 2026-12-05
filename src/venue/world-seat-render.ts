import type { WorldGuest, WorldSeatState } from "./world-contract";
import {
  canReachWorldSeat,
  seatActorHeading,
  WORLD_SEAT_REACH,
  WORLD_SEAT_SIT_MS,
  WORLD_SEAT_STAND_MS,
  type WorldSeatAnchor,
} from "./world-seats";

export type WorldSeatPrompt = {
  seatId: string;
  seatType?: WorldSeatAnchor["seatType"];
  state: "available" | "occupied" | "sit-down" | "seated" | "stand-up";
};

export function activeSeatPrompt(seat: WorldSeatState): WorldSeatPrompt {
  return {
    seatId: seat.seatId,
    state:
      seat.phase === "sitting"
        ? "sit-down"
        : seat.phase === "standing"
          ? "stand-up"
          : "seated",
  };
}

export function nearbySeatPrompt(
  seats: readonly WorldSeatAnchor[],
  pose: Pick<WorldGuest, "x" | "y" | "floor">,
  occupied: ReadonlySet<string>,
): WorldSeatPrompt | null {
  let nearest: WorldSeatAnchor | undefined;
  let distance = WORLD_SEAT_REACH ** 2;
  for (const seat of seats) {
    const [x, , depth] = seat.approachPosition;
    const distanceSquared = (x - pose.x) ** 2 + (depth + pose.y) ** 2;
    if (distanceSquared <= distance && canReachWorldSeat(pose, seat)) {
      nearest = seat;
      distance = distanceSquared;
    }
  }
  return nearest
    ? {
        seatId: nearest.seatId,
        seatType: nearest.seatType,
        state: occupied.has(nearest.seatId) ? "occupied" : "available",
      }
    : null;
}

export function renderWorldSeat(
  anchor: WorldSeatAnchor,
  state: WorldSeatState,
  guest: Pick<WorldGuest, "x" | "y" | "floor" | "heading">,
  now: number,
  reducedMotion = false,
) {
  const { phase } = state;
  const duration = phase === "standing" ? WORLD_SEAT_STAND_MS : WORLD_SEAT_SIT_MS;
  const progress =
    phase === "seated" || reducedMotion
      ? 1
      : Math.max(0, Math.min(1, (now - state.startedAt) / duration));
  const eased = progress * progress * (3 - 2 * progress);
  const seatedAmount = phase === "standing" ? 1 - eased : eased;
  const [x, floor, z] =
    phase === "standing" ? anchor.exitPosition : [guest.x, guest.floor, -guest.y];
  const [seatX, seatY, seatZ] = anchor.position;
  const yaw = seatActorHeading(anchor);
  const delta = yaw - guest.heading;
  const rotation =
    phase === "sitting"
      ? guest.heading + Math.atan2(Math.sin(delta), Math.cos(delta)) * seatedAmount
      : yaw;

  return {
    anchor,
    phase,
    progress,
    standingOrigin: [x, floor, z] as const,
    animation:
      phase === "sitting"
        ? "Sit Down"
        : phase === "standing"
          ? "Stand Up"
          : anchor.seatType === "sofa"
            ? "Sofa Sit Idle"
            : "Bar Stool Sit Idle",
    x: x + (seatX - x) * seatedAmount,
    y: floor + (seatY - floor) * seatedAmount,
    z: z + (seatZ - z) * seatedAmount,
    heading: Math.atan2(Math.sin(rotation), Math.cos(rotation)),
    cameraLowering: 0.45 * seatedAmount,
  };
}
