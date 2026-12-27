export type StudioRole = "audience" | "performer";
export type StudioPoint = readonly [x: number, y: number, height: number];
export type StudioPose = { x: number; y: number; floor: number; surface: string };
export type StudioDensity = 0 | 5 | 15 | 30 | 50;

type WalkSurface = {
  id: string;
  bounds: readonly number[];
  z0: number;
  z1: number;
  axis: string;
  public: boolean;
};

type StudioBox = {
  id: string;
  min: readonly number[];
  max: readonly number[];
  kind: string;
};

export type StudioPlan = {
  avatar: { height: number; radius: number; eye_height: number; max_step: number };
  dimensions: { ceiling_underside: number };
  walk_surfaces: readonly WalkSurface[];
  collision_boxes: readonly StudioBox[];
  markers: readonly { kind: string; position: readonly number[] }[];
  zones: readonly { id: string; bounds: readonly number[] }[];
};

const epsilon = 1e-6;
const walkBoundary = "walk_boundary";
const maxWalkSubstep = 0.08;
const clamp = (value: number, low: number, high: number) =>
  Math.min(high, Math.max(low, value));

function mainBounds(plan: StudioPlan) {
  const surface = plan.walk_surfaces.find(({ id }) => id === "Main");
  if (!surface) throw new Error("Studio plan is missing its main floor.");
  return surface.bounds;
}

function floorAt(plan: StudioPlan, x: number, y: number) {
  let best: { floor: number; surface: WalkSurface } | null = null;
  for (const surface of plan.walk_surfaces) {
    const [minX, minY, maxX, maxY] = surface.bounds;
    if (
      x < minX - epsilon ||
      x > maxX + epsilon ||
      y < minY - epsilon ||
      y > maxY + epsilon
    )
      continue;
    const fraction =
      surface.axis === "x" ? (x - minX) / (maxX - minX) : (y - minY) / (maxY - minY);
    const floor = surface.z0 + (surface.z1 - surface.z0) * clamp(fraction, 0, 1);
    if (
      !best ||
      floor > best.floor + epsilon ||
      (Math.abs(floor - best.floor) <= epsilon && surface.id !== "Main")
    ) {
      best = { floor, surface };
    }
  }
  return best;
}

export function studioSupportHeight(plan: StudioPlan, x: number, y: number) {
  return floorAt(plan, x, y)?.floor;
}

function insidePlan(plan: StudioPlan, x: number, y: number, inset: number) {
  const [minX, minY, maxX, maxY] = mainBounds(plan);
  return (
    x >= minX + inset - epsilon &&
    x <= maxX - inset + epsilon &&
    y >= minY + inset - epsilon &&
    y <= maxY - inset + epsilon
  );
}

type AxisInterval = readonly [number, number];

function axisInterval(
  start: number,
  end: number,
  min: number,
  max: number,
): AxisInterval | null {
  const delta = end - start;
  if (Math.abs(delta) < epsilon) return start >= min && start <= max ? [0, 1] : null;
  const a = (min - start) / delta;
  const b = (max - start) / delta;
  const enter = Math.max(0, Math.min(a, b));
  const exit = Math.min(1, Math.max(a, b));
  return enter <= exit ? [enter, exit] : null;
}

function distanceToBoxSquared(x: number, y: number, box: StudioBox) {
  const dx = x - clamp(x, box.min[0], box.max[0]);
  const dy = y - clamp(y, box.min[1], box.max[1]);
  return dx * dx + dy * dy;
}

function playerSweepsBox(
  from: StudioPose,
  to: StudioPose,
  plan: StudioPlan,
  box: StudioBox,
) {
  const vertical = axisInterval(
    from.floor,
    to.floor,
    box.min[2] - plan.avatar.height + epsilon,
    box.max[2] - epsilon,
  );
  if (!vertical) return false;

  const dx = to.x - from.x;
  const dy = to.y - from.y;
  const startX = from.x + dx * vertical[0];
  const endX = from.x + dx * vertical[1];
  const startY = from.y + dy * vertical[0];
  const endY = from.y + dy * vertical[1];
  const radiusSquared = plan.avatar.radius ** 2;
  const xRange = axisInterval(
    startX,
    endX,
    box.min[0] - plan.avatar.radius,
    box.max[0] + plan.avatar.radius,
  );
  const yRange = axisInterval(
    startY,
    endY,
    box.min[1] - plan.avatar.radius,
    box.max[1] + plan.avatar.radius,
  );
  if (
    !xRange ||
    !yRange ||
    Math.max(xRange[0], yRange[0]) > Math.min(xRange[1], yRange[1])
  )
    return false;

  if (
    distanceToBoxSquared(startX, startY, box) < radiusSquared - epsilon ||
    distanceToBoxSquared(endX, endY, box) < radiusSquared - epsilon
  )
    return true;
  const centerX = axisInterval(startX, endX, box.min[0], box.max[0]);
  const centerY = axisInterval(startY, endY, box.min[1], box.max[1]);
  if (
    centerX &&
    centerY &&
    Math.max(centerX[0], centerY[0]) <= Math.min(centerX[1], centerY[1])
  )
    return true;

  const segmentX = endX - startX;
  const segmentY = endY - startY;
  const lengthSquared = segmentX * segmentX + segmentY * segmentY;
  if (lengthSquared < epsilon * epsilon) return false;
  // Corner distance gives the rounded footprint of the swept body, rather than square clipping.
  for (const x of [box.min[0], box.max[0]]) {
    for (const y of [box.min[1], box.max[1]]) {
      const t = clamp(
        ((x - startX) * segmentX + (y - startY) * segmentY) / lengthSquared,
        0,
        1,
      );
      if (
        (x - startX - segmentX * t) ** 2 + (y - startY - segmentY * t) ** 2 <
        radiusSquared - epsilon
      )
        return true;
    }
  }
  return false;
}

function blockingBox(
  plan: StudioPlan,
  from: StudioPose,
  to: StudioPose,
  role: StudioRole,
) {
  return plan.collision_boxes.find(
    (box) =>
      (role !== "performer" || box.kind !== "access") &&
      playerSweepsBox(from, to, plan, box),
  );
}

function isPublicPosition(plan: StudioPlan, x: number, y: number) {
  return !plan.collision_boxes.some(
    (box) =>
      box.kind === "access" &&
      x >= box.min[0] - epsilon &&
      x <= box.max[0] + epsilon &&
      y >= box.min[1] - epsilon,
  );
}

function canStand(plan: StudioPlan, pose: StudioPose, role: StudioRole) {
  if (
    !Number.isFinite(pose.x) ||
    !Number.isFinite(pose.y) ||
    !Number.isFinite(pose.floor) ||
    !insidePlan(plan, pose.x, pose.y, plan.avatar.radius)
  )
    return false;
  const support = floorAt(plan, pose.x, pose.y);
  return (
    !!support &&
    Math.abs(support.floor - pose.floor) <= epsilon &&
    (role === "performer" ||
      (support.surface.public && isPublicPosition(plan, pose.x, pose.y))) &&
    !blockingBox(plan, pose, pose, role)
  );
}

const cameraRadius = 0.16;
const cameraClearance = 0.015;

type CameraObstacle = StudioBox & {
  incline?: { axis: 0 | 1; startHeight: number; slope: number };
};
type CameraGeometry = { interior: StudioBox; obstacles: readonly CameraObstacle[] };
type StudioCamera = { position: StudioPoint; hit: string | null; snapped: boolean };
const cameraGeometry = new WeakMap<StudioPlan, CameraGeometry>();

function getCameraGeometry(plan: StudioPlan) {
  const existing = cameraGeometry.get(plan);
  if (existing) return existing;
  const [minX, minY, maxX, maxY] = mainBounds(plan);
  const interior = {
    id: "camera_boundary",
    kind: "bounds",
    min: [minX + cameraRadius, minY + cameraRadius, cameraRadius],
    max: [
      maxX - cameraRadius,
      maxY - cameraRadius,
      plan.dimensions.ceiling_underside - cameraRadius,
    ],
  };
  const obstacles: CameraObstacle[] = plan.collision_boxes.filter(
    (box) => box.kind !== "access",
  );
  for (const surface of plan.walk_surfaces) {
    const [x0, y0, x1, y1] = surface.bounds;
    const top = Math.max(surface.z0, surface.z1);
    if (top > epsilon) {
      const axis = surface.axis === "x" ? 0 : 1;
      const span = surface.bounds[axis + 2] - surface.bounds[axis];
      const rise = surface.z1 - surface.z0;
      obstacles.push({
        id: `floor:${surface.id}`,
        kind: "floor",
        min: [x0, y0, 0],
        max: [x1, y1, top],
        incline:
          Math.abs(rise) > epsilon && span > epsilon
            ? { axis, startHeight: surface.z0, slope: rise / span }
            : undefined,
      });
    }
  }
  const geometry = { interior, obstacles };
  cameraGeometry.set(plan, geometry);
  return geometry;
}

function clipAxes(start: StudioPoint, target: StudioPoint, box: StudioBox, expand = 0) {
  let entry = 0;
  let exit = 1;
  for (const axis of [0, 1, 2] as const) {
    const interval = axisInterval(
      start[axis],
      target[axis],
      box.min[axis] - expand,
      box.max[axis] + expand,
    );
    if (!interval) return null;
    entry = Math.max(entry, interval[0]);
    exit = Math.min(exit, interval[1]);
    if (entry > exit) return null;
  }
  return { entry, exit };
}

function clipCameraObstacle(
  start: StudioPoint,
  target: StudioPoint,
  box: CameraObstacle,
) {
  const collision = clipAxes(start, target, box, cameraRadius);
  if (!collision || !box.incline) return collision;
  const { axis, startHeight, slope } = box.incline;
  const signedHeight = (point: StudioPoint) =>
    point[2] - startHeight - (point[axis] - box.min[axis]) * slope;
  const plane = axisInterval(
    signedHeight(start),
    signedHeight(target),
    -Infinity,
    cameraRadius * Math.hypot(1, slope),
  );
  if (!plane) return null;
  const entry = Math.max(collision.entry, plane[0]);
  const exit = Math.min(collision.exit, plane[1]);
  return entry <= exit ? { entry, exit } : null;
}

function sightTouchesBox(origin: StudioPoint, target: StudioPoint, box: StudioBox) {
  let entry = 0;
  let exit = 1;
  for (let axis = 0; axis < 3; axis += 1) {
    const start = origin[axis];
    const delta = target[axis] - start;
    const min = box.min[axis];
    const max = box.max[axis];
    if (Math.abs(delta) < epsilon) {
      if (!(start >= min && start <= max)) return false;
      continue;
    }
    const a = (min - start) / delta;
    const b = (max - start) / delta;
    entry = Math.max(entry, Math.min(a, b));
    exit = Math.min(exit, Math.max(a, b));
    if (!(entry <= exit)) return false;
  }
  return true;
}

export function hasStudioLineOfSight(
  plan: StudioPlan,
  origin: StudioPoint,
  target: StudioPoint,
) {
  const lowX = Math.min(origin[0], target[0]);
  const highX = Math.max(origin[0], target[0]);
  const lowY = Math.min(origin[1], target[1]);
  const highY = Math.max(origin[1], target[1]);
  const lowHeight = Math.min(origin[2], target[2]);
  const highHeight = Math.max(origin[2], target[2]);
  for (const box of plan.collision_boxes) {
    if (box.kind !== "architecture") continue;
    // Most boxes lie outside the entire segment. Reject those without allocating
    // the axis intervals that the camera collision path needs.
    const { min, max } = box;
    if (
      highX < min[0] ||
      lowX > max[0] ||
      highY < min[1] ||
      lowY > max[1] ||
      highHeight < min[2] ||
      lowHeight > max[2]
    )
      continue;
    if (sightTouchesBox(origin, target, box)) return false;
  }
  return true;
}

function mix(start: StudioPoint, target: StudioPoint, t: number): StudioPoint {
  return [
    start[0] + (target[0] - start[0]) * t,
    start[1] + (target[1] - start[1]) * t,
    start[2] + (target[2] - start[2]) * t,
  ];
}

function cameraTrace(
  geometry: CameraGeometry,
  start: StudioPoint,
  target: StudioPoint,
) {
  const interior = clipAxes(start, target, geometry.interior);
  let time = interior?.exit ?? 0;
  let hit = time < 1 ? geometry.interior.id : null;
  for (const box of geometry.obstacles) {
    const collision = clipCameraObstacle(start, target, box);
    if (collision && collision.entry <= time) {
      time = collision.entry;
      hit = box.id;
    }
  }
  if (!hit) return { position: target, hit: null };

  const distance = Math.hypot(
    target[0] - start[0],
    target[1] - start[1],
    target[2] - start[2],
  );
  const safeTime =
    distance > epsilon ? Math.max(0, time - cameraClearance / distance) : 0;
  return { position: mix(start, target, safeTime), hit };
}

function cameraPointIsClear(geometry: CameraGeometry, point: StudioPoint) {
  return (
    !!clipAxes(point, point, geometry.interior) &&
    !geometry.obstacles.some((box) => clipCameraObstacle(point, point, box))
  );
}

export function resolveStudioCamera(
  plan: StudioPlan,
  anchor: StudioPoint,
  desired: StudioPoint,
  previous?: StudioPoint,
): StudioCamera {
  const geometry = getCameraGeometry(plan);
  let safeAnchor = anchor;
  if (!anchor.every(Number.isFinite) || !cameraPointIsClear(geometry, anchor)) {
    const spawn = getStudioSpawn(plan);
    safeAnchor = [spawn.x, spawn.y, spawn.floor + plan.avatar.eye_height];
  }
  const target: StudioPoint = desired.every(Number.isFinite) ? desired : safeAnchor;
  const direct = cameraTrace(geometry, safeAnchor, target);
  if (!previous?.every(Number.isFinite) || !cameraPointIsClear(geometry, previous)) {
    return { ...direct, snapped: false };
  }

  const swept = cameraTrace(geometry, previous, direct.position);
  if (!swept.hit) return { ...direct, snapped: false };
  if (!cameraTrace(geometry, safeAnchor, swept.position).hit)
    return { ...swept, snapped: false };

  // A fast turn can put the old camera on the far side of a corner from the avatar.
  // Cut directly to the clear boom position when the smoothed leg loses line of sight.
  return { position: direct.position, hit: swept.hit, snapped: true };
}

function studioRandom() {
  let seed = 97137;
  return () => {
    seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
    return seed / 4294967296;
  };
}

export function placeStudioCrowd(
  plan: StudioPlan,
  count: StudioDensity,
): { people: readonly StudioPose[]; minSpacing: number | null } {
  if (count === 0) return { people: [], minSpacing: null };
  const dance = plan.zones.find(({ id }) => id === "Dance");
  if (!dance) throw new Error("Studio plan is missing its dance zone.");
  const random = studioRandom();
  const candidates: StudioPose[] = [];
  const [minX, minY, maxX, maxY] = dance.bounds;
  for (let x = minX + 1.35; x <= maxX - 1.35; x += 1.2) {
    for (let y = minY + 1.35; y <= maxY - 2.55; y += 1.25) {
      const east = x + (random() - 0.5) * 0.3;
      const north = y + (random() - 0.5) * 0.3;
      const support = floorAt(plan, east, north);
      if (!support) continue;
      const pose = {
        x: east,
        y: north,
        floor: support.floor,
        surface: support.surface.id,
      };
      if (canStand(plan, pose, "audience")) candidates.push(pose);
    }
  }
  for (let index = candidates.length - 1; index > 0; index -= 1) {
    const other = Math.floor(random() * (index + 1));
    [candidates[index], candidates[other]] = [candidates[other], candidates[index]];
  }
  const people = candidates.slice(0, count);
  let minimum = Infinity;
  for (let left = 0; left < people.length; left += 1) {
    for (let right = left + 1; right < people.length; right += 1) {
      minimum = Math.min(
        minimum,
        Math.hypot(people[left].x - people[right].x, people[left].y - people[right].y),
      );
    }
  }
  return { people, minSpacing: Number.isFinite(minimum) ? minimum : null };
}

export function getStudioSpawn(plan: StudioPlan): StudioPose {
  const spawn = plan.markers.find(({ kind }) => kind === "spawn");
  if (!spawn) throw new Error("Studio plan is missing its audience spawn.");
  const [x, y, floor] = spawn.position;
  const surface = floorAt(plan, x, y);
  const pose = { x, y, floor, surface: surface?.surface.id ?? "Main" };
  if (!canStand(plan, pose, "audience"))
    throw new Error("Studio audience spawn is blocked or unsupported.");
  return pose;
}

type StudioMove = { pose: StudioPose; hit: string | null };

function advance(
  plan: StudioPlan,
  from: StudioPose,
  dx: number,
  dy: number,
  role: StudioRole,
): StudioMove {
  const x = from.x + dx;
  const y = from.y + dy;
  if (!insidePlan(plan, x, y, plan.avatar.radius))
    return { pose: from, hit: walkBoundary };
  const support = floorAt(plan, x, y);
  if (!support) return { pose: from, hit: walkBoundary };
  const next = { x, y, floor: support.floor, surface: support.surface.id };
  const box = blockingBox(plan, from, next, role);
  if (box) return { pose: from, hit: box.id };
  if (!support.surface.public && role !== "performer")
    return { pose: from, hit: support.surface.id };
  if (Math.abs(next.floor - from.floor) > plan.avatar.max_step + epsilon) {
    return { pose: from, hit: `step_height:${support.surface.id}` };
  }
  return { pose: next, hit: null };
}

export function moveStudioPlayer(
  plan: StudioPlan,
  from: StudioPose,
  delta: readonly [dx: number, dy: number],
  role: StudioRole,
): StudioMove {
  if (!canStand(plan, from, role))
    return { pose: getStudioSpawn(plan), hit: "invalid_pose" };
  if (!delta.every(Number.isFinite)) return { pose: from, hit: "invalid_movement" };

  const [minX, minY, maxX, maxY] = mainBounds(plan);
  const maxDistance = Math.hypot(maxX - minX, maxY - minY);
  const maxComponent = Math.max(Math.abs(delta[0]), Math.abs(delta[1]));
  if (maxComponent === 0) return { pose: from, hit: null };
  const unitX = delta[0] / maxComponent;
  const unitY = delta[1] / maxComponent;
  const magnitude = Math.hypot(unitX, unitY);
  const scale = Math.min(maxComponent, maxDistance / magnitude);
  const steps = Math.ceil(
    (scale * magnitude) / Math.min(maxWalkSubstep, plan.avatar.radius / 3),
  );
  const dx = (unitX * scale) / steps;
  const dy = (unitY * scale) / steps;
  let pose = from;
  let hit: string | null = null;
  for (let step = 0; step < steps; step += 1) {
    const moved = advance(plan, pose, dx, dy, role);
    if (!moved.hit) {
      pose = moved.pose;
      continue;
    }
    hit = moved.hit;
    if (dx === 0 || dy === 0) break;
    const horizontalFirst = Math.abs(dx) >= Math.abs(dy);
    const first = horizontalFirst
      ? advance(plan, pose, dx, 0, role)
      : advance(plan, pose, 0, dy, role);
    const second = horizontalFirst
      ? advance(plan, first.pose, 0, dy, role)
      : advance(plan, first.pose, dx, 0, role);
    if (pose === second.pose) break;
    pose = second.pose;
  }
  return { pose, hit };
}
