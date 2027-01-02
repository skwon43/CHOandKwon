import { readFile } from "node:fs/promises";
import { Texture, Vector3 } from "three";
import { GLTFLoader } from "three/addons/loaders/GLTFLoader.js";
import { expect, it } from "vitest";
import plan from "../public/world/art-03/club_plan.json";
import { createTravel, createVenueMotor } from "../src/venue/world-motor";
import { createStride, addCapture, addDancePhrase } from "../src/venue/world-motion";
import { ClubPose, pivotAngle } from "../src/venue/world-club-pose";
import { beatAtSecond, createMotionMeter } from "../src/venue/world-motion-meter";

const from = (x: number, y: number) => ({ x, y, floor: 0, surface: "Main" });
it("uses a Rapier sweep, slides on contact and still obeys the world plan", async () => {
  const signal = new AbortController().signal;
  const motor = await createVenueMotor(
    {
      ...plan,
      walk_surfaces: [
        ...plan.walk_surfaces,
        {
          id: "TestLedge",
          bounds: [2, -9, 3, -7],
          z0: 0.45,
          z1: 0.45,
          axis: "x",
          public: true,
        },
      ],
      collision_boxes: [
        ...plan.collision_boxes,
        { id: "panel", kind: "architecture", min: [1, -3, 0], max: [1.01, 3, 3] },
      ],
    },
    signal,
  );
  if (!motor) throw Error("Missing venue motor");
  try {
    const wall = motor.move(from(0, -1), [4, 2], "audience");
    expect(wall.hit).toBe("panel");
    expect(wall.pose.x).toBeGreaterThan(0.68);
    expect(wall.pose.x).toBeLessThan(0.7);
    expect(wall.pose.y).toBeCloseTo(1, 1);
    const approach = from(-5.6, 5.5);
    expect(motor.move(approach, [0, 4.5], "audience").hit).toBe(
      "StageAudienceBoundary",
    );
    expect(motor.move(approach, [0, 4.5], "performer").pose.floor).toBe(0.75);
    expect(motor.move(from(-9, -11.4), [0, 6.5], "audience").pose.floor).toBe(0.45);
    expect(motor.move(from(0, -8), [2.4, 0], "audience").hit).toBe(
      "step_height:TestLedge",
    );
    expect(motor.steps).toBe(5);
  } finally {
    motor.dispose();
  }
  expect(await createVenueMotor(plan, AbortSignal.abort())).toBeUndefined();
});

it("caps diagonals and braking, including a sudden focus or seat change", () => {
  for (const rate of [30, 60, 144]) {
    const travel = createTravel();
    const dt = 1 / rate;
    let distance = 0;
    for (let i = 0; i < rate; i++) distance += travel.tick(1, 1, false, dt).distance;
    expect(distance).toBeGreaterThan(1.81);
    expect(distance).toBeLessThan(1.94);
    for (let i = 0; i < rate; i++)
      expect(travel.tick(1, 1, true, dt).distance).toBeLessThanOrEqual(3.601 * dt);
    let tail = 0;
    for (let i = 0; i < rate; i++) tail += travel.tick(0, 0, false, dt).distance;
    expect(tail).toBeLessThan(0.22);
    travel.tick(1, 0, false, dt);
    travel.reset();
    expect(travel.tick(0, 0, false, dt).distance).toBe(0);
  }
});

it("retargets walking and jogging to B-03 without root motion, floor penetration or phase snaps", async () => {
  const loader = new GLTFLoader();
  loader.register(() => ({
    name: "stride-test",
    loadTexture: async () => new Texture(),
  }));
  const data = await readFile("public/world/b03.glb");
  const { scene, animations } = await loader.parseAsync(
    Uint8Array.from(data).buffer,
    "",
  );
  scene.rotation.y = Math.PI;
  const idle = animations.find((a) => a.name === "Idle");
  if (!idle) throw Error("No idle clip");
  const stride = createStride(scene, idle);
  const point = (name: string) =>
    scene.getObjectByName(name)?.getWorldPosition(new Vector3()) ??
    new Vector3(NaN, NaN, NaN);
  stride.tick(0, 0, false);
  let lowest = Infinity,
    step = 0;
  let ankle = point("foot_l");
  for (const speed of [1.94, 3.6, 1.94, 0]) {
    let high = 0;
    for (let i = 0; i < 120; i++) {
      stride.tick(1 / 60, speed / 60, speed > 0);
      for (const label of ["ball_l", "ball_r"])
        lowest = Math.min(lowest, point(label).y);
      const next = point("foot_l");
      high = Math.max(high, next.y);
      step = Math.max(step, ankle.distanceTo(next));
      ankle = next;
    }
    expect(stride.jog).toBeCloseTo(speed === 3.6 ? 1 : 0, 2);
    if (speed) expect(high).toBeGreaterThan(speed > 3 ? 0.28 : 0.17);
  }
  console.log("B-03 min toe, max ankle delta (m)", lowest, step);
  expect(lowest).toBeGreaterThan(-0.005);
  expect(step).toBeLessThan(0.2);
  expect(stride.weight).toBe(0);
  expect(scene.position.length()).toBe(0);
  stride.tick(1 / 60, 0.04, true);
  stride.tick(1 / 60, 0, false, true);
  expect(stride.weight).toBe(0);
  stride.dispose();
});

it.each([1, 2, 3, 4, 5, 6, 7, 8, 9])(
  "wraps capture %i on the shared phrase and mirrors both arms",
  (move) => {
    const sample = (beat: number, side = 1) => {
      const pose = new ClubPose();
      addCapture(pose, move, 1, beat, side);
      return pose;
    };
    const a = sample(0.125);
    expect(sample(4.125)).toEqual(a);
    expect(sample(0.125, -1).limbs[0]).toEqual(a.limbs[1]);
    expect(sample(0.55).limbs).not.toEqual(a.limbs);
    expect(sample(-0.00001).x).toBeCloseTo(sample(0.00001).x, 4);
  },
);

it.each([3, 4, 6, 7, 8, 9])(
  "layers take %i on the rig and keeps its authored version in reduced motion",
  (move) => {
    let arm = 0,
      body = 0;
    for (let i = 0; i < 96; i++) {
      const beat = i / 24;
      const original = new ClubPose(),
        reduced = new ClubPose(),
        live = new ClubPose();
      original.add(move, 1, beat, 1, 0.55, 0.5);
      addDancePhrase(reduced, move, 1, beat, 1, 0.55, 0.5, true);
      addDancePhrase(live, move, 1, beat, 1, 0.55, 0.5);
      expect(reduced).toEqual(original);
      body = Math.max(
        body,
        Math.abs(live.lean - original.lean),
        Math.abs(live.chest - original.chest),
        Math.abs(live.twist - original.twist),
        Math.abs(live.pitch - original.pitch),
      );
      for (const [j, limb] of live.limbs.entries()) {
        const baseline = original.limbs[j];
        arm = Math.max(
          arm,
          Math.abs(limb.reach - baseline.reach),
          Math.abs(limb.spread - baseline.spread),
          Math.abs(limb.curl - baseline.curl),
        );
        expect(limb.height).toBe(baseline.height);
      }
    }
    expect(body).toBeGreaterThan(0.12);
    expect(arm).toBeGreaterThan(0.2);
  },
);

it("alternates the jumping arm without breaking contact or changing flight time", () => {
  for (const period of [0.36, 0.5, 0.74]) {
    const sample = (beat: number) => {
      const pose = new ClubPose();
      addDancePhrase(pose, 8, 1, beat, 1, 0.7, period);
      return pose;
    };
    const top = 0.55 + Math.min(0.48 / period, 0.88) * 0.5;
    const air = sample(top),
      next = sample(top + 2);
    expect(air.limbs[1].reach - air.limbs[0].reach).toBeGreaterThan(0.65);
    expect(next.limbs[0].reach - next.limbs[1].reach).toBeGreaterThan(0.65);
    for (let i = 0; i < 240; i++) {
      const beat = i / 60;
      const p = sample(beat);
      if (beat % 2 <= 0.55 || beat % 2 >= 0.55 + Math.min(0.48 / period, 0.88)) {
        for (const limb of p.limbs) {
          expect(limb.height).toBe(0);
          expect(limb.depth).toBe(0);
        }
      }
    }
    for (const boundary of [2, 4]) {
      expect(sample(boundary - 1e-7).limbs[0].reach).toBeCloseTo(
        sample(boundary).limbs[0].reach,
        4,
      );
    }
  }
});

it("compares the displayed four-beat phase at the same second across two windows", () => {
  expect(beatAtSecond(4.1, 0.6, 2060)).toBe(0);
  expect(beatAtSecond(-0.5, 0.6, 2000)).toBe(2100);
  for (const period of [0.4, 0.5, 0.6]) {
    const beat = 3.75;
    for (const lag of [0, 15, 50, 119]) {
      expect(beatAtSecond(beat + lag / (period * 1000), period, 71000 + lag)).toBe(
        beatAtSecond(beat, period, 71000),
      );
    }
  }
});

it("keeps phase samples local, bounded to the same visible routine and drops stalls", () => {
  const el = {
    style: {},
    dataset: {},
    textContent: "",
    setAttribute() {},
    remove() {},
  };
  const previous = globalThis.document;
  try {
    Object.defineProperty(globalThis, "document", {
      configurable: true,
      value: { createElement: () => el },
    });
    const meter = createMotionMeter({ append: () => {} } as unknown as HTMLElement);
    const peer = { move: 8, active: true, period: 0.6, beat: 0.5 };
    meter.see(peer, false);
    meter.draw("rapier", false, 1000);
    expect(el.textContent).toContain("1=300");
    meter.see(peer, false);
    meter.draw("rapier", false, 2320);
    expect(el.textContent).not.toContain("2=");
    meter.see(peer, false);
    meter.see({ ...peer, move: 4 }, true);
    meter.draw("rapier", false, 3000);
    expect(el.textContent).toContain("ME #4");
    expect(el.textContent).not.toContain("1=300");
    meter.draw("rapier", false, 4000);
    expect(el.textContent).not.toContain("ME");
    meter.dispose();
  } finally {
    if (previous)
      Object.defineProperty(globalThis, "document", {
        configurable: true,
        value: previous,
      });
    else Reflect.deleteProperty(globalThis, "document");
  }
});

it("locks the measured turn to a single revolution in either direction", () => {
  for (const side of [-1, 1]) {
    let prev = 0,
      topSpeed = 0;
    for (let i = 0; i < 240; i++) {
      const angle = pivotAngle(i / 60, side) * side;
      expect(angle).toBeGreaterThanOrEqual(prev);
      topSpeed = Math.max(topSpeed, angle - prev);
      prev = angle;
    }
    expect(prev).toBe(Math.PI * 2);
    expect(topSpeed).toBeLessThan(0.2);
    expect(pivotAngle(4, side)).toBe(0);
  }
});
