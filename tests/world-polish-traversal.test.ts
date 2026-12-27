import { describe, expect, it } from "vitest";
import { createStudioCamera } from "../docs/world-02-a/studio/camera";
import plan from "../public/world/art-03/club_plan.json";
import seating from "../public/world/art-03/seat-anchors.json";
import {
  moveStudioPlayer,
  resolveStudioCamera,
  type StudioPlan,
  studioSupportHeight,
} from "../src/venue/studio-motion";
import { type WorldSeatAnchor, worldSeatPoint } from "../src/venue/world-seats";

const originalPlan: StudioPlan = {
  ...plan,
  walk_surfaces: plan.walk_surfaces.filter(({ id }) => !id.endsWith("HallRamp")),
  collision_boxes: plan.collision_boxes.filter(
    ({ id }) => !/(HallRamp|Terrace|StairRearGuard|BarDisplay)/.test(id),
  ),
};

describe("SUBLEVEL 01 lounge transitions", () => {
  it.each([
    [-1, -1.075, "WestHallRamp"],
    [-1, 3, "WestStageHallRamp"],
    [1, -1.075, "EastHallRamp"],
    [1, 3, "EastStageHallRamp"],
  ] as const)(
    "crosses and descends smoothly at hall side %d depth %d",
    (side, depth, connection) => {
      const start = { x: side * 4.75, y: depth, floor: 0, surface: "Main" };
      const baseline = moveStudioPlayer(
        originalPlan,
        start,
        [side * 4.25, 0],
        "audience",
      );
      expect(baseline.hit).toMatch(/^step_height:/);

      for (const offset of [-0.42, 0, 0.42]) {
        let pose = { ...start, y: start.y + offset };
        let foundRamp = false;
        for (const direction of [side, -side]) {
          for (let step = 0; step < 34; step += 1) {
            const moved = moveStudioPlayer(
              plan,
              pose,
              [direction * 0.125, 0],
              "audience",
            );
            expect(moved.hit).toBeNull();
            expect(Math.abs(moved.pose.floor - pose.floor)).toBeLessThan(0.02);
            expect(studioSupportHeight(plan, moved.pose.x, moved.pose.y)).toBe(
              moved.pose.floor,
            );
            foundRamp ||= moved.pose.surface === connection;
            pose = moved.pose;
          }
          expect(pose.floor).toBe(direction === side ? 0.45 : 0);
        }
        expect(pose.x).toBeCloseTo(start.x);
        expect(foundRamp).toBe(true);
      }
    },
  );

  it("blocks closed edges at their visible guard and leaves the service display inaccessible", () => {
    const edge = moveStudioPlayer(
      plan,
      { x: -6, y: -4.75, floor: 0, surface: "Main" },
      [-3, 0],
      "audience",
    );
    expect(edge.hit).toBe("WestTerraceEdge2");
    const bar = moveStudioPlayer(
      plan,
      { x: 11.3, y: -15.69, floor: 0, surface: "Main" },
      [0, 0.052],
      "audience",
    );
    expect(bar.hit).toBe("BarDisplayFront");
  });

  it("traces the camera against the incline at both mirrored lounge openings", () => {
    for (const side of [-1, 1]) {
      const start = [side * 5.43, 3, 0.32] as const;
      const target = [side * 6.14, 3, 0.34] as const;
      expect(resolveStudioCamera(plan, start, target)).toEqual({
        position: target,
        hit: null,
        snapped: false,
      });
      const intoRamp = resolveStudioCamera(plan, target, [side * 6.14, 3, 0.03]);
      expect(intoRamp.hit).toMatch(/^floor:(West|East)StageHallRamp$/);
      expect(intoRamp.position[2]).toBeCloseTo(0.32, 2);
    }
  });

  it.each([
    [-1, -1.075, 1 / 60],
    [1, 3, 1 / 60],
    [-1, -1.075, 0.075],
    [1, 3, 0.075],
  ])(
    "keeps the follow boom clear and moves its height gradually at side %d, depth %d, dt %f",
    (side, depth, dt) => {
      const camera = createStudioCamera(plan, { reuseSettledFollow: true });
      const travel = { right: 0, ahead: 0, lift: 0 };
      let pose = { x: side * 4.75, y: depth, floor: 0, surface: "Main" };
      camera.tick(pose, travel, dt);
      let prior = camera.read(pose).position;
      if (!prior) throw new Error("Missing initial camera position");
      let maxHeightChange = 0;
      let collisions = 0;
      const steps = Math.ceil(4.25 / (3.6 * dt));
      for (const direction of [side, -side]) {
        for (let step = 0; step < steps; step += 1) {
          pose = moveStudioPlayer(
            plan,
            pose,
            [(direction * 4.25) / steps, 0],
            "audience",
          ).pose;
          camera.tick(pose, travel, dt);
          const state = camera.read(pose);
          const current = state.position;
          if (!current) throw new Error("Missing follow camera position");
          if (state.lastCollision) collisions += 1;
          const anchor = [pose.x, pose.y, pose.floor + 1.28] as const;
          expect(resolveStudioCamera(plan, anchor, current).hit).toBeNull();
          maxHeightChange = Math.max(maxHeightChange, Math.abs(current[2] - prior[2]));
          prior = current;
        }
      }
      expect(collisions).toBeGreaterThan(0);
      expect(maxHeightChange).toBeLessThanOrEqual(2.05 * dt);
    },
  );

  it("keeps all 31 seat approaches and exits grounded and unblocked", () => {
    const anchors = seating.seats as unknown as WorldSeatAnchor[];
    expect(new Set(anchors.map(({ seatId }) => seatId)).size).toBe(31);
    for (const anchor of anchors) {
      for (const point of [anchor.approachPosition, anchor.exitPosition]) {
        const coordinate = worldSeatPoint(point);
        expect(studioSupportHeight(plan, coordinate.x, coordinate.y)).toBe(
          coordinate.floor,
        );
        expect(
          moveStudioPlayer(
            plan,
            { ...coordinate, surface: anchor.collisionId },
            [0, 0],
            "audience",
          ).hit,
          anchor.seatId,
        ).toBeNull();
      }
    }
  });
});
