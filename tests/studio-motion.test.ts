import { describe, expect, it, vi } from "vitest";
import plan from "../docs/world-01-b/club_plan.json";
import { createStudioCamera } from "../docs/world-02-a/studio/camera";
import {
  getStudioSpawn,
  hasStudioLineOfSight,
  moveStudioPlayer,
  placeStudioCrowd,
  resolveStudioCamera,
  type StudioPose,
} from "../src/venue/studio-motion";

function floorPose(x: number, y: number): StudioPose {
  return { x, y, floor: 0, surface: "Main" };
}

describe("studio player geometry", () => {
  it("starts at the authored spawn and rejects nonfinite input", () => {
    const spawn = getStudioSpawn(plan);
    expect(spawn).toEqual(floorPose(0, -14.75));
    expect(moveStudioPlayer(plan, spawn, [Number.NaN, 0], "audience")).toEqual({
      pose: spawn,
      hit: "invalid_movement",
    });
    expect(moveStudioPlayer(plan, floorPose(20, 20), [0, 1], "audience")).toEqual({
      pose: spawn,
      hit: "invalid_pose",
    });
  });

  it("keeps the capsule inside the open front entrance and stops at ordinary furniture", () => {
    const door = moveStudioPlayer(
      plan,
      getStudioSpawn(plan),
      [0, -Number.MAX_VALUE],
      "audience",
    );
    expect(door.hit).toBe("walk_boundary");
    expect(door.pose.y).toBeGreaterThanOrEqual(-16 + plan.avatar.radius);
    expect(door.pose.y).toBeLessThan(-15.6);

    const stool = moveStudioPlayer(plan, floorPose(8.5, -13.65), [10, 0], "audience");
    expect(stool.hit).toBe("BarStool2");
    expect(stool.pose.x).toBeLessThanOrEqual(9.86 - plan.avatar.radius);
    expect(stool.pose.x).toBeGreaterThan(9.45);
  });

  it("slides along a wall without crossing a thin obstacle on a long movement update", () => {
    const localPlan = {
      ...plan,
      collision_boxes: [
        ...plan.collision_boxes,
        { id: "ThinWall", kind: "architecture", min: [1, -3, 0], max: [1.01, 3, 3] },
      ],
    };
    const wall = moveStudioPlayer(localPlan, floorPose(0, -1), [4, 2], "audience");
    expect(wall.hit).toBe("ThinWall");
    expect(wall.pose.x).toBeLessThanOrEqual(1 - plan.avatar.radius + 0.00001);
    expect(wall.pose.y).toBeCloseTo(1);
  });

  it("ascends and descends ramps and stairs while blocking a direct terrace jump", () => {
    const ramp = moveStudioPlayer(plan, floorPose(-9, -11.4), [0, 6.5], "audience");
    expect(ramp).toMatchObject({
      hit: null,
      pose: { floor: 0.45, surface: "WestDeck" },
    });
    expect(moveStudioPlayer(plan, ramp.pose, [0, -6.5], "audience").pose.floor).toBe(0);

    const stairs = moveStudioPlayer(plan, floorPose(-6, 4.8), [-3, 0], "audience");
    expect(stairs).toMatchObject({
      hit: null,
      pose: { floor: 0.45, surface: "WestDeck" },
    });
    expect(moveStudioPlayer(plan, stairs.pose, [3, 0], "audience").pose.floor).toBe(0);

    const terrace = moveStudioPlayer(plan, floorPose(-6, 3), [-3, 0], "audience");
    expect(terrace.hit).toBe("step_height:WestDeck");
    expect(terrace.pose.floor).toBe(0);
  });

  it("preserves stage and backstage role boundaries and resets a downgraded session", () => {
    const stageApproach = floorPose(-5.6, 5.5);
    expect(moveStudioPlayer(plan, stageApproach, [0, 7], "audience").hit).toBe(
      "StageAudienceBoundary",
    );
    const stage = moveStudioPlayer(plan, stageApproach, [0, 4.5], "performer");
    expect(stage).toMatchObject({ hit: null, pose: { floor: 0.75, surface: "Stage" } });
    expect(moveStudioPlayer(plan, stage.pose, [0, 0], "audience").pose).toEqual(
      getStudioSpawn(plan),
    );

    const staffApproach = floorPose(7.45, 7.4);
    expect(moveStudioPlayer(plan, staffApproach, [0, 5.7], "audience").hit).toBe(
      "StaffEastGate",
    );
    const backstage = moveStudioPlayer(plan, staffApproach, [0, 5.7], "performer");
    expect(backstage.hit).toBeNull();
    expect(backstage.pose.y).toBeCloseTo(13.1);
    expect(moveStudioPlayer(plan, backstage.pose, [0, 0], "audience").pose).toEqual(
      getStudioSpawn(plan),
    );

    const backstageWall = moveStudioPlayer(plan, stage.pose, [0, 6], "performer");
    expect(backstageWall.hit).toBe("BackstageScreenWall");
    expect(backstageWall.pose.y).toBeLessThan(12.5);
  });
});

describe("studio third-person camera geometry", () => {
  it("reuses a settled follow view and matches the ordinary camera on new input", () => {
    const regular = createStudioCamera(plan);
    const optimized = createStudioCamera(plan, { reuseSettledFollow: true });
    const lookAt = vi.spyOn(optimized.live, "lookAt");
    const still = { right: 0, ahead: 0, lift: 0 };
    const spawn = getStudioSpawn(plan);
    function step(pose: StudioPose) {
      regular.tick(pose, still, 1 / 60);
      optimized.tick(pose, still, 1 / 60);
      expect(optimized.read(pose)).toEqual(regular.read(pose));
      expect(optimized.live.quaternion.toArray()).toEqual(
        regular.live.quaternion.toArray(),
      );
    }

    step(spawn);
    step(spawn);
    expect(lookAt).toHaveBeenCalledTimes(1);
    for (const camera of [regular, optimized]) {
      camera.rotate(30, 15);
      camera.zoom(-175);
    }
    step(spawn);
    for (let frame = 0; frame < 12; frame += 1) step(floorPose(0.72, -12.8));
    expect(lookAt.mock.calls.length).toBeGreaterThan(1);
  });

  it("occludes avatar overlays behind the walls and columns but keeps open sightlines", () => {
    expect(hasStudioLineOfSight(plan, [0, 11, 2.2], [0, 14, 1.75])).toBe(false);
    expect(hasStudioLineOfSight(plan, [-7, 1.57, 2.2], [-8.5, 1.57, 1.75])).toBe(false);
    expect(hasStudioLineOfSight(plan, [0, -14.75, 2.2], [0, -12.4, 1.75])).toBe(true);
    expect(hasStudioLineOfSight(plan, [0, 5, 1.62], [0, 7.4, 1.62])).toBe(true);
  });

  it("keeps inclusive wall contacts and the existing parallel-ray tolerance", () => {
    const localPlan = {
      ...plan,
      collision_boxes: [
        { id: "Wall", kind: "architecture", min: [1, 0, 0], max: [2, 1, 2] },
        { id: "Chair", kind: "furniture", min: [1, 2, 0], max: [2, 3, 2] },
      ],
    };
    expect(hasStudioLineOfSight(localPlan, [0, 0, 1], [1, 0, 1])).toBe(false);
    expect(hasStudioLineOfSight(localPlan, [0, 1, 1], [2, -1, 1])).toBe(false);
    expect(hasStudioLineOfSight(localPlan, [0, -5e-7, 1], [2, 2e-7, 1])).toBe(true);
    expect(hasStudioLineOfSight(localPlan, [0, 2.5, 1], [3, 2.5, 1])).toBe(true);
  });

  it("shortens the boom against visible columns and keeps it above raised floors", () => {
    const column = resolveStudioCamera(plan, [0, 1.57, 1.62], [-10, 1.57, 1.62]);
    expect(column.hit).toBe("WestColumn3");
    expect(column.position[0]).toBeGreaterThan(-7.55);

    const floor = resolveStudioCamera(plan, [-9, 1, 2], [-9, 1, -1]);
    expect(floor.hit).toBe("floor:WestDeck");
    expect(floor.position[2]).toBeGreaterThan(0.45);

    const roof = resolveStudioCamera(plan, [0, 0, 2], [0, 0, 8]);
    expect(roof.hit).toBe("camera_boundary");
    expect(roof.position[2]).toBeLessThan(plan.dimensions.ceiling_underside);
  });

  it("keeps policy-only proxies out of camera collision", () => {
    const camera = resolveStudioCamera(plan, [0, 5, 1.62], [0, 7.4, 1.62]);
    expect(camera).toEqual({ position: [0, 7.4, 1.62], hit: null, snapped: false });
  });

  it("rebases after a turn when smoothing would cut across a corner", () => {
    const localPlan = {
      ...plan,
      collision_boxes: [
        ...plan.collision_boxes,
        { id: "Corner", min: [0, 0, 0], max: [1, 1, 3], kind: "architecture" },
      ],
    };
    const result = resolveStudioCamera(
      localPlan,
      [1.65, -0.75, 1.62],
      [1.65, 1.65, 1.62],
      [-0.65, -0.15, 1.62],
    );
    expect(result).toEqual({
      position: [1.65, 1.65, 1.62],
      hit: "Corner",
      snapped: true,
    });
  });
});

describe("studio density fixtures", () => {
  it("places the requested counts deterministically without overlapping capsule footprints", () => {
    const spawn = getStudioSpawn(plan);
    expect(placeStudioCrowd(plan, 0)).toEqual({ people: [], minSpacing: null });
    const dense = placeStudioCrowd(plan, 50);
    for (const count of [5, 15, 30, 50] as const) {
      const crowd = placeStudioCrowd(plan, count);
      expect(crowd.people).toHaveLength(count);
      expect(crowd.people).toEqual(dense.people.slice(0, count));
      expect(crowd.minSpacing).toBeGreaterThan(2 * plan.avatar.radius);
      for (const person of crowd.people) {
        expect(person).not.toEqual(spawn);
        expect(moveStudioPlayer(plan, person, [0, 0], "audience").hit).toBeNull();
      }
    }
  });
});
