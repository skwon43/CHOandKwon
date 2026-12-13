import type { WorldGuest, WorldPose } from "./world-contract";

export const WORLD_SEAT_REACH = 0.48;
export const WORLD_SEAT_TRANSITION_REACH = 0.88;
export const WORLD_SEAT_FLOOR_TOLERANCE = 0.08;
export const WORLD_SEAT_SIT_MS = 650;
export const WORLD_SEAT_STAND_MS = 550;

type GltfPoint = readonly [number, number, number];
type Point = Pick<WorldPose, "x" | "y" | "floor">;
type MovePath = { from: Point; to: Point };
const pathTolerance = 0.002;

export type WorldSeatAnchor = {
  seatId: string;
  seatType: "sofa" | "bar-stool";
  collisionId: string;
  position: GltfPoint;
  rotation: number;
  approachPosition: GltfPoint;
  exitPosition: GltfPoint;
  animationType: "seated-sofa" | "seated-bar-high";
  seatHeight: number;
  supportHeight: number;
  footrestPosition?: GltfPoint;
};

export function worldSeatPoint([x, floor, z]: GltfPoint) {
  return { x, y: -z, floor };
}

export function seatActorHeading(anchor: Pick<WorldSeatAnchor, "rotation">) {
  const yaw = anchor.rotation - Math.PI;
  return Math.atan2(Math.sin(yaw), Math.cos(yaw));
}

export function canReachWorldSeat(
  pose: Pick<WorldPose, "x" | "y" | "floor">,
  anchor: WorldSeatAnchor,
) {
  const approach = worldSeatPoint(anchor.approachPosition);
  const cushion = worldSeatPoint(anchor.position);
  return (
    Math.abs(pose.floor - approach.floor) <= WORLD_SEAT_FLOOR_TOLERANCE &&
    Math.hypot(pose.x - approach.x, pose.y - approach.y) <= WORLD_SEAT_REACH &&
    Math.hypot(pose.x - cushion.x, pose.y - cushion.y) <= WORLD_SEAT_TRANSITION_REACH
  );
}

function path(from: Point, to: Point = from) {
  return { from, to };
}

export function distanceFromWorldSeatPath(point: Point, { from, to }: MovePath) {
  const x = to.x - from.x;
  const y = to.y - from.y;
  const lengthSquared = x * x + y * y;
  const t = lengthSquared
    ? Math.max(
        0,
        Math.min(1, ((point.x - from.x) * x + (point.y - from.y) * y) / lengthSquared),
      )
    : 0;
  return Math.hypot(point.x - from.x - t * x, point.y - from.y - t * y);
}

function distanceBetweenPaths(left: MovePath, right: MovePath) {
  const ux = left.to.x - left.from.x;
  const uy = left.to.y - left.from.y;
  const vx = right.to.x - right.from.x;
  const vy = right.to.y - right.from.y;
  const cross = ux * vy - uy * vx;
  if (Math.abs(cross) > 1e-8) {
    const dx = right.from.x - left.from.x;
    const dy = right.from.y - left.from.y;
    const t = (dx * vy - dy * vx) / cross;
    const u = (dx * uy - dy * ux) / cross;
    if (t >= 0 && t <= 1 && u >= 0 && u <= 1) return 0;
  }
  return Math.min(
    distanceFromWorldSeatPath(left.from, right),
    distanceFromWorldSeatPath(left.to, right),
    distanceFromWorldSeatPath(right.from, left),
    distanceFromWorldSeatPath(right.to, left),
  );
}

export function worldSeatPathsOverlap(
  left: MovePath,
  right: MovePath,
  spacing: number,
) {
  return (
    Math.abs(left.from.floor - right.from.floor) <= WORLD_SEAT_FLOOR_TOLERANCE &&
    distanceBetweenPaths(left, right) < spacing
  );
}

export function seatCushionPoint(anchor: WorldSeatAnchor): Point {
  return {
    ...worldSeatPoint(anchor.position),
    floor: anchor.approachPosition[1],
  };
}

export function worldSeatOccupiedPath(guest: WorldGuest, anchor?: WorldSeatAnchor) {
  if (!guest.seat || !anchor) return path(guest);
  const cushion = seatCushionPoint(anchor);
  if (guest.seat.phase === "sitting") return path(guest, cushion);
  if (guest.seat.phase === "standing")
    return path(cushion, worldSeatPoint(anchor.exitPosition));
  return path(cushion);
}

export function blocksReservedSeatWalk(
  from: Point,
  to: Point,
  guests: readonly WorldGuest[],
  anchorFor: (seatId: string) => WorldSeatAnchor | undefined,
  radius: number,
  excludeGuestId?: string,
) {
  if (Math.hypot(from.x - to.x, from.y - to.y) < pathTolerance) return false;
  const movement = path(from, to);
  const spacing = radius * 2;
  return guests.some((guest) => {
    if (guest.id === excludeGuestId || !guest.seat) return false;
    const reserved = worldSeatOccupiedPath(guest, anchorFor(guest.seat.seatId));
    if (!worldSeatPathsOverlap(movement, reserved, spacing)) return false;
    const startDistance = distanceFromWorldSeatPath(from, reserved);
    return (
      startDistance >= spacing ||
      distanceBetweenPaths(movement, reserved) < startDistance - pathTolerance ||
      distanceFromWorldSeatPath(to, reserved) <= startDistance
    );
  });
}
