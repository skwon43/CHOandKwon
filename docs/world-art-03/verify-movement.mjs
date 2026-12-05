import { readFile, writeFile } from "node:fs/promises";
import { parseArgs } from "node:util";
import { getStudioSpawn, moveStudioPlayer } from "../../src/venue/studio-motion.ts";

const { values: args } = parseArgs({
  options: {
    "candidate-plan": { type: "string" },
    seats: { type: "string" },
    output: { type: "string" },
  },
});

const reference = new URL("../../public/world/club_plan.json", import.meta.url);
const candidate = args["candidate-plan"] ?? new URL("../../public/world/art-03/club_plan.json", import.meta.url);
const anchors = args.seats ?? new URL("../../public/world/art-03/seat-anchors.json", import.meta.url);
const evidence = args.output ?? new URL("./movement-verification.json", import.meta.url);
const threshold = 0.002;
const grid = 0.20;

async function readJson(path) {
  return JSON.parse(await readFile(path, "utf8"));
}

function toPlan([x, height, awayFromStage]) {
  return [x, -awayFromStage, height];
}

function poseAt([x, y, floor]) {
  return { x, y, floor, surface: "Main" };
}

function distance(pose, [x, y]) {
  return Math.hypot(pose.x - x, pose.y - y);
}

function closeTo(pose, [x, y, floor]) {
  return distance(pose, [x, y]) <= threshold && Math.abs(pose.floor - floor) <= threshold;
}

function traverse(plan, pose, point, role = "audience") {
  const movement = moveStudioPlayer(plan, pose, [point[0] - pose.x, point[1] - pose.y], role);
  return { ...movement, pass: !movement.hit && closeTo(movement.pose, point) };
}

function at(pose) {
  return [pose.x, pose.y, pose.floor];
}

function verifyRoutes(plan) {
  const spawn = getStudioSpawn(plan);
  const samples = [{ id: "Spawn", pose: spawn }];
  const routes = {};
  for (const { id, points } of plan.routes) {
    const [start, ...waypoints] = points;
    const closest = samples.toSorted((a, b) => distance(a.pose, start) - distance(b.pose, start));
    const connector = closest.slice(0, 16)
      .map(({ pose }) => traverse(plan, pose, start))
      .find(({ pass }) => pass);
    if (!connector) {
      routes[id] = { pass: false, reason: "Could not reach route start from the public network" };
      continue;
    }
    const routeSamples = [{ id, pose: connector.pose }];
    let pose = connector.pose;
    let blocked = null;
    const stepped = id.endsWith("Steps");
    for (const waypoint of waypoints) {
      const from = pose;
      const steps = Math.ceil(distance(from, waypoint) / 0.25);
      for (let i = 1; i <= steps; i++) {
        const xy = [from.x + (waypoint[0] - from.x) * i / steps, from.y + (waypoint[1] - from.y) * i / steps];
        const step = moveStudioPlayer(plan, pose, [xy[0] - pose.x, xy[1] - pose.y], "audience");
        if (step.hit || distance(step.pose, xy) > threshold) {
          blocked = { target: xy, hit: step.hit };
          break;
        }
        pose = step.pose;
        routeSamples.push({ id, pose });
      }
      if (blocked) break;
      // The first riser waypoint is drawn at its low edge. The movement function takes
      // the highest overlapping surface at the same XY boundary.
      const floorTolerance = stepped ? plan.avatar.max_step : threshold;
      if (Math.abs(pose.floor - waypoint[2]) > floorTolerance) {
        blocked = { target: waypoint, floor: pose.floor };
        break;
      }
    }
    routes[id] = blocked ? { pass: false, blocked } : { pass: true, samples: routeSamples.length };
    if (!blocked) samples.push(...routeSamples);
  }
  return { routes, samples };
}

function roundedPoint(pose) {
  return at(pose).map((component) => Number(component.toFixed(4)));
}

function findReachableAnchor(plan, samples, target) {
  const stand = poseAt(target);
  const validated = traverse(plan, stand, target);
  if (!validated.pass) return { pass: false, hit: validated.hit ?? "unsupported_pose" };

  const near = samples.toSorted((a, b) => distance(a.pose, target) - distance(b.pose, target))
    .filter(({ pose }) => distance(pose, target) <= 3.25)
    .slice(0, 32);
  for (const sample of near) {
    if (traverse(plan, sample.pose, target).pass && traverse(plan, stand, at(sample.pose)).pass) {
      return { pass: true, route: sample.id, path_m: [roundedPoint(sample.pose), roundedPoint(stand)] };
    }
  }
  // A straight line can hit a table even when a standing pose has a clear way around it.
  const queue = [{ pose: stand, path: [roundedPoint(stand)], x: 0, y: 0 }];
  const visited = new Set(["0,0"]);
  for (let index = 0; index < queue.length; index++) {
    const node = queue[index];
    for (const sample of near.filter(({ pose }) => distance(pose, at(node.pose)) <= 0.52)) {
      if (traverse(plan, sample.pose, at(node.pose)).pass && traverse(plan, node.pose, at(sample.pose)).pass) {
        return { pass: true, route: sample.id, path_m: [roundedPoint(sample.pose), ...node.path.toReversed()] };
      }
    }
    for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
      const x = node.x + dx;
      const y = node.y + dy;
      const key = [x, y].join(",");
      if (visited.has(key) || Math.hypot(x, y) * grid > 2.4) continue;
      const moved = moveStudioPlayer(plan, node.pose, [dx * grid, dy * grid], "audience");
      if (moved.hit || !traverse(plan, moved.pose, at(node.pose)).pass) continue;
      visited.add(key);
      queue.push({ pose: moved.pose, path: [...node.path, roundedPoint(moved.pose)], x, y });
    }
  }
  return { pass: false, reason: "No reversible walk path to a verified public route within the sampled grid" };
}

function testStageAccess(plan) {
  return Object.fromEntries([-5.7, 5.7].map((x, index) => {
    const start = poseAt([x, 5.55, 0]);
    const top = [x, 7.85, 0.75];
    const audience = traverse(plan, start, top, "audience");
    const performer = traverse(plan, start, top, "performer");
    const returnToFloor = performer.pass
      ? traverse(plan, performer.pose, at(start), "performer")
      : { pass: false };
    return [index === 0 ? "west" : "east", {
      audience_blocked: !audience.pass,
      audience_blocker: audience.hit,
      performer_up: performer.pass,
      performer_down: returnToFloor.pass,
      observed_stage_height_m: performer.pose.floor,
    }];
  }));
}

function testBoothCollision(plan) {
  const booth = plan.collision_boxes.find(({ id }) => id === "DJBooth");
  if (!booth) return null;
  const x = (booth.min[0] + booth.max[0]) / 2;
  const floor = booth.min[2];
  const front = [x, booth.min[1] - 0.67, floor];
  const rear = [x, booth.max[1] + 0.67, floor];
  const fromFront = traverse(plan, poseAt(front), rear, "performer");
  const fromRear = traverse(plan, poseAt(rear), front, "performer");
  return {
    front: { hit: fromFront.hit, stopped_at_m: roundedPoint(fromFront.pose) },
    rear: { hit: fromRear.hit, stopped_at_m: roundedPoint(fromRear.pose) },
    pass: fromFront.hit === booth.id && fromRear.hit === booth.id
      && fromFront.pose.y <= booth.min[1] - plan.avatar.radius + threshold
      && fromRear.pose.y >= booth.max[1] + plan.avatar.radius - threshold,
  };
}

const planBefore = await readJson(reference);
const planAfter = await readJson(candidate);
const { seats } = await readJson(anchors);
const before = verifyRoutes(planBefore);
const after = verifyRoutes(planAfter);
const paths = {};
for (const seat of seats) {
  if (Object.hasOwn(paths, seat.seatId)) throw new Error(`Duplicate seatId ${seat.seatId}`);
  paths[seat.seatId] = {
    approach: findReachableAnchor(planAfter, after.samples, toPlan(seat.approachPosition)),
    exit: findReachableAnchor(planAfter, after.samples, toPlan(seat.exitPosition)),
  };
}
const stage = { baseline: testStageAccess(planBefore), candidate: testStageAccess(planAfter) };
const boothCollision = testBoothCollision(planAfter);
const checks = {
  all_candidate_public_routes_reachable: Object.values(after.routes).every(({ pass }) => pass),
  all_seat_anchors_reachable: seats.length > 0 && Object.values(paths).every(
    ({ approach, exit }) => approach.pass && exit.pass,
  ),
  performer_motion_blocks_on_booth_from_both_sides: boothCollision?.pass === true,
  performer_steps_and_audience_boundary_preserved: Object.values(stage.candidate).every(
    (side) => side.audience_blocked && side.performer_up && side.performer_down,
  ),
};
const report = {
  scope: "Local deterministic queries through the unchanged production movement function with candidate-only plan. No browser, session, or seated animation.",
  path_coordinate_system: "[Blender X, Blender Y toward stage, height]",
  checks,
  baseline_routes: before.routes,
  candidate_routes: after.routes,
  stage,
  booth_collision: boothCollision,
  seat_paths: paths,
};
await writeFile(evidence, `${JSON.stringify(report, null, 2)}\n`);
console.table(checks);
if (Object.values(checks).some((pass) => !pass)) process.exitCode = 1;
