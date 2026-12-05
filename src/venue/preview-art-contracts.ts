import { type Object3D, Vector3 } from "three";
import type { WorldPlan } from "../../docs/world-02-a/studio/assets";

type Point = readonly [number, number, number];

type SeatAnchor = {
  seatId: string;
  seatType: "sofa" | "bar-stool";
  collisionId: string;
  position: Point;
  rotation: number;
  approachPosition: Point;
  exitPosition: Point;
  animationType: "seated-sofa" | "seated-bar-high";
  seatHeight: number;
  supportHeight: number;
  footrestPosition?: Point;
};

type SeatAnchors = {
  schemaVersion: 1;
  space: string;
  positionMeaning: string;
  rotationMeaning: string;
  seats: SeatAnchor[];
};

type StageControl = {
  objectId: string;
  node: string;
  position: Point;
  rotationQuaternion: readonly [number, number, number, number];
};

type StageControls = {
  schemaVersion: 1;
  space: string;
  performerPosition: Point;
  performerFacing: Point;
  performerWorkAreaDepth: number;
  controlPoints: StageControl[];
};

const coordinateSpace = "glTF world; meters; x right, y up, z toward entrance";
const positionTolerance = 0.002;

function vector(value: unknown, length: number) {
  return (
    Array.isArray(value) && value.length === length && value.every(Number.isFinite)
  );
}

function name(value: unknown) {
  return typeof value === "string" && value.trim().length > 0;
}

export function readVenueArtContracts(
  plan: WorldPlan,
  root: Object3D,
  [seatData, stageData]: readonly [unknown, unknown],
) {
  const seats = seatData as SeatAnchors | null;
  const stage = stageData as StageControls | null;
  if (
    seats?.schemaVersion !== 1 ||
    stage?.schemaVersion !== 1 ||
    seats.space !== coordinateSpace ||
    stage.space !== coordinateSpace ||
    !name(seats.positionMeaning) ||
    !name(seats.rotationMeaning) ||
    !Array.isArray(seats.seats) ||
    !seats.seats.length ||
    !Array.isArray(stage.controlPoints) ||
    !stage.controlPoints.length ||
    !vector(stage.performerPosition, 3) ||
    !vector(stage.performerFacing, 3) ||
    !Number.isFinite(stage.performerWorkAreaDepth) ||
    stage.performerWorkAreaDepth <= 0
  ) {
    throw new Error("The venue seat or stage configuration is invalid.");
  }

  const furniture = new Map(
    plan.collision_boxes.flatMap((box) =>
      box.kind === "furniture" ? [[box.id, box] as const] : [],
    ),
  );
  const seatIds = new Set<string>();
  for (const seat of seats.seats) {
    if (
      !seat ||
      !name(seat.seatId) ||
      seatIds.has(seat.seatId) ||
      !vector(seat.position, 3) ||
      !vector(seat.approachPosition, 3) ||
      !vector(seat.exitPosition, 3) ||
      !Number.isFinite(seat.rotation) ||
      Math.abs(seat.rotation) > Math.PI + 1e-5 ||
      !Number.isFinite(seat.seatHeight) ||
      seat.seatHeight <= 0 ||
      !Number.isFinite(seat.supportHeight) ||
      seat.supportHeight < 0 ||
      (seat.seatType === "sofa"
        ? seat.animationType !== "seated-sofa"
        : seat.seatType !== "bar-stool" ||
          seat.animationType !== "seated-bar-high" ||
          !vector(seat.footrestPosition, 3))
    ) {
      throw new Error("A venue seat anchor is invalid.");
    }
    seatIds.add(seat.seatId);

    const box = furniture.get(seat.collisionId);
    const [x, height, depth] = seat.position;
    if (
      !box ||
      ![x, -depth, height].every(
        (value, axis) =>
          value >= box.min[axis] - positionTolerance &&
          value <= box.max[axis] + positionTolerance,
      )
    ) {
      throw new Error("A venue seat anchor does not match its furniture.");
    }
  }

  const modelControls = new Map<string, Object3D>();
  root.traverse((object) => {
    const id: unknown = object.userData.objectId;
    if (typeof id !== "string") return;
    if (modelControls.has(id))
      throw new Error("The venue has duplicate control object IDs.");
    modelControls.set(id, object);
  });

  if (modelControls.size !== stage.controlPoints.length)
    throw new Error("The venue stage controls do not match the model.");
  const position = new Vector3();
  const controlIds = new Set<string>();
  for (const control of stage.controlPoints) {
    if (
      !control ||
      !name(control.objectId) ||
      !name(control.node) ||
      controlIds.has(control.objectId) ||
      !vector(control.position, 3) ||
      !vector(control.rotationQuaternion, 4)
    ) {
      throw new Error("A venue stage control is invalid.");
    }
    controlIds.add(control.objectId);
    const object = modelControls.get(control.objectId);
    if (
      !object ||
      (object.userData.name ?? object.name) !== control.node ||
      !object
        .getWorldPosition(position)
        .toArray()
        .every(
          (value, axis) =>
            Math.abs(value - control.position[axis]) <= positionTolerance,
        )
    ) {
      throw new Error("A venue stage control does not match its model object.");
    }
  }

  return { seatAnchors: seats, stageControls: stage };
}
