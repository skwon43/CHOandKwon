import { readFile } from "node:fs/promises";
import { AnimationMixer, Group, Texture, Vector3 } from "three";
import { GLTFLoader } from "three/examples/jsm/loaders/GLTFLoader.js";
import { expect, it } from "vitest";
import { createDancer } from "../src/venue/world-dance";
import { createStageMic, headReference } from "../src/venue/world-stage-mic";

it("checks nine B-03 routines, planted feet, jump, pivot and walk recovery", async () => {
  const loader = new GLTFLoader();
  loader.register(() => ({
    name: "motion-test",
    loadTexture: async () => new Texture(),
  }));
  const glb = await readFile("public/world/b03.glb");
  const { scene, animations } = await loader.parseAsync(
    Uint8Array.from(glb).buffer,
    "",
  );
  scene.rotation.y = Math.PI;
  const root = new Group().add(scene);
  root.rotation.y = 0.83;
  const mixer = new AnimationMixer(scene);
  const action = (name: string) => {
    const clip = animations.find((a) => a.name === name);
    if (!clip) throw new Error(name);
    return mixer.clipAction(clip);
  };
  const idle = action("Idle").play();
  mixer.update(0);
  const dancer = createDancer(root, 42);
  const point = (name: string) => {
    const joint = root.getObjectByName(name);
    if (!joint) throw new Error(name);
    return joint.getWorldPosition(new Vector3());
  };
  const ankle = () => ["l", "r"].map((s) => point(`foot_${s}`));
  const base = ankle();
  const still = point("head");
  let shift = 0;
  for (let i = 0; i < 65; i++) {
    dancer.idle(i / 10);
    shift = Math.max(shift, point("head").distanceTo(still));
    for (const [n, p] of ankle().entries())
      expect(p.distanceTo(base[n])).toBeLessThan(0.003);
    dancer.restore();
  }
  expect(shift).toBeGreaterThan(0.01);
  expect(point("head").distanceTo(still)).toBeLessThan(0.0001);
  const reference = headReference(root);
  const mic = createStageMic(root, reference);
  const head = root.getObjectByName("head");
  const grille = root.children.at(-1)?.children[0];
  if (!head || !grille) throw Error("B-03 mic missing");
  const highFeet: number[] = [];
  const highHands: number[] = [];
  for (let n = 1; n <= 9; n++) {
    let bottom = Infinity,
      peak = 0,
      span = 0,
      pivot = 0,
      landed = 0;
    let lift = 0,
      hand = 0,
      slip = 0,
      sole = Infinity;
    for (let i = 0; i < 192; i++) {
      dancer.restore();
      dancer.apply(
        { beat: i / 24, period: 0.5, accent: 0.7, energy: 1 },
        1 / 48,
        true,
        n,
      );
      if (n === 9 || n === 8) {
        mic.perform();
        const offset = new Vector3(0, -0.017, -0.103).applyQuaternion(
          head.getWorldQuaternion(reference.clone()).multiply(reference),
        );
        expect(
          grille.getWorldPosition(new Vector3()).distanceTo(point("head").add(offset)),
        ).toBeLessThan(0.0001);
        mic.reset();
      }
      const feet = ankle();
      if (n !== 8 && (n !== 9 || i >= 24))
        slip = Math.max(
          slip,
          Math.min(...feet.map((foot, j) => foot.distanceTo(base[j]))),
        );
      sole = Math.min(sole, point("ball_l").y, point("ball_r").y);
      if (i >= 96) {
        const hip = point("pelvis").y;
        bottom = Math.min(bottom, hip);
        peak = Math.max(peak, hip);
        span = Math.max(span, point("hand_l").distanceTo(point("hand_r")));
        pivot = Math.max(pivot, feet[1].distanceTo(base[1]));
        if (feet.every((foot, j) => foot.distanceTo(base[j]) < 0.002)) landed++;
        lift = Math.max(lift, ...feet.map((foot, j) => foot.y - base[j].y));
        hand = Math.max(hand, point("hand_l").y, point("hand_r").y);
      }
    }
    expect(slip).toBeLessThan(0.002);
    expect(sole).toBeGreaterThan(-0.005);
    if (n === 6) expect(peak - bottom).toBeGreaterThan(0.34);
    if (n === 7) expect(span).toBeGreaterThan(1.25);
    if (n === 8) {
      expect(peak - bottom).toBeGreaterThan(0.38);
      expect(landed).toBeGreaterThan(20);
    }
    if (n === 9) expect(pivot).toBeGreaterThan(0.4);
    highFeet.push(lift);
    highHands.push(hand);
  }
  expect(highHands[7]).toBeGreaterThan(1.91);
  expect(highFeet[0]).toBeLessThan(0.002);
  expect(highFeet[1]).toBeGreaterThan(0.05);
  expect(highFeet[2]).toBeGreaterThan(0.025);
  expect(highFeet[3]).toBeGreaterThan(0.09);
  expect(highFeet[4]).toBeGreaterThan(0.16);
  expect(highHands[4]).toBeGreaterThan(1.65);
  dancer.restore();
  mic.dispose();
  const clock = { beat: 1, period: 0.5, energy: 1, accent: 0.5 };
  for (let n = 0; n < 60; n++) {
    dancer.restore();
    dancer.apply(clock, 1 / 60, true, 8);
    dancer.finishFrame(1 / 60, true);
  }
  let lift = dancer.lift;
  expect(lift).toBeGreaterThan(0.3);
  for (let n = 0; n < 18; n++) {
    dancer.restore();
    dancer.apply(clock, 1 / 60, false, 0);
    dancer.finishFrame(1 / 60, true);
    expect(dancer.lift).toBeLessThanOrEqual(lift);
    expect(lift - dancer.lift).toBeLessThan(0.06);
    lift = dancer.lift;
  }
  expect(lift).toBe(0);
  dancer.restore();
  idle.stop();
  action("Walk").play();
  mixer.update(0.27);
  const legs = ankle(),
    wrist = point("hand_l");
  dancer.walk(0.25, 1, 0.6);
  expect(dancer.active).toBe(false);
  expect(point("hand_l").distanceTo(wrist)).toBeGreaterThan(0.02);
  expect(ankle()[0].distanceTo(legs[0])).toBeLessThan(0.0001);
  dancer.restore();
  expect(point("hand_l").distanceTo(wrist)).toBeLessThan(0.0001);
  expect(root.position.length()).toBe(0);
});
