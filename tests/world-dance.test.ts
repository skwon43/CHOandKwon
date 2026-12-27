import {
  Bone,
  Color,
  Group,
  Mesh,
  MeshStandardMaterial,
  PlaneGeometry,
  Quaternion,
  Vector3,
} from "three";
import { expect, it } from "vitest";
import { appearanceFor, createAppearanceKit } from "../src/venue/world-appearance";
import { createDancer, createGroove } from "../src/venue/world-dance";
import { createFogJets, jetAge } from "../src/venue/world-fog-jets";
import { quietStage } from "../src/venue/world-music";
import { createWardrobe, guestSeed, outfitFor } from "../src/venue/world-outfits";

it("tracks 120 BPM and resets on seeking", () => {
  const rhythm = createGroove();
  for (let i = 0; i < 400; i++)
    rhythm.update(
      i / 60,
      { bass: 0.8, body: 0.5, air: 0.2, strength: 1, pulse: i % 30 === 0 ? 0.9 : 0 },
      true,
    );
  expect(rhythm.frame.period).toBeCloseTo(0.5, 2);
  expect(rhythm.frame.energy).toBeGreaterThan(0.8);
  rhythm.update(0.2, quietStage, true);
  expect(rhythm.frame.energy).toBe(0);
});
it("keeps complete phrases aligned for late arrivals with or without a cue grid", () => {
  for (const grid of [undefined, { bpm: 128, offset: 0.24 }]) {
    const a = createGroove(),
      b = createGroove();
    for (let i = 0; i <= 610; i++) a.update(i / 60, quietStage, true, grid);
    b.update(610 / 60, quietStage, true, grid);
    for (const g of [a, b]) g.syncShow(610 / 60, grid, 1);
    const early = a.forMove(9, true, true, 0);
    const late = b.forMove(9, true, false, 1700);
    expect(early?.beat).toBeCloseTo(late?.beat ?? -1, 6);
    expect(early?.period).toBeCloseTo(grid ? 60 / grid.bpm : 0.6);
    expect(a.forMove(undefined, true, true, 0)?.beat).toBeCloseTo(early?.beat ?? -1, 6);
    a.syncShow(610 / 60, grid, 0.7);
    const rest = a.forMove(8, true, true, 0)?.energy;
    a.syncShow(610 / 60, grid, 1.3);
    expect(a.forMove(8, true, true, 0)?.energy).toBeGreaterThan(rest ?? 0);
  }
});
it("keeps manual moves on the room clock in standby and on the live beat during a set", () => {
  const rhythm = createGroove();
  expect(rhythm.forMove(undefined, true, false, 1200)).toBeUndefined();
  for (const move of [1, 2, 3, 4, 5]) {
    const start = rhythm.forMove(move, false, false, 1200);
    expect(start?.energy).toBeGreaterThan(0);
    expect(start?.beat).toBe(2);
    expect(rhythm.forMove(move, false, false, 1800)?.beat).toBe(3);
  }
  rhythm.update(1.5, quietStage, true);
  expect(rhythm.forMove(2, true, true, 1800)?.beat).toBe(rhythm.frame.beat);
  expect(rhythm.forMove(2, true, true, 1800)?.energy).toBeGreaterThan(0);
  expect(rhythm.forMove(undefined, true, true, 1800)).toBe(rhythm.frame);
  expect(rhythm.frame.energy).toBe(0);
  expect(rhythm.forMove(undefined, false, true, 1800)).toBeUndefined();
  expect(rhythm.forMove(0, true, true, 1800)).toBeUndefined();
  expect(rhythm.forMove(0, true, false, 1800)).toBeUndefined();
});

it("keeps a planted foot level while bouncing and restores the idle pose", () => {
  const root = new Group();
  root.rotation.y = 1.24;
  function add(parent: Group | Bone, name: string, y: number) {
    const b = new Bone();
    b.name = name;
    b.position.y = y;
    parent.add(b);
    return b;
  }
  const hips = add(root, "pelvis", 1);
  const trunk = add(hips, "spine_02", 0.3);
  add(trunk, "head", 0.3);
  const upper = add(trunk, "upperarm_l", 0.1);
  const wrist = add(add(upper, "lowerarm_l", -0.3), "hand_l", -0.3);
  const leg = add(hips, "thigh_l", 0);
  const foot = add(add(leg, "calf_l", -0.45), "foot_l", -0.45);
  const start = foot.getWorldPosition(new Vector3());
  const dancer = createDancer(root, guestSeed("dance"));
  for (let i = 0; i < 120; i++) {
    dancer.restore();
    dancer.apply({ beat: i / 20, period: 0.5, accent: 0.7, energy: 1 }, 1 / 30, true);
    expect(hips.position.y).toBeLessThan(1);
    expect(foot.getWorldPosition(new Vector3()).distanceTo(start)).toBeLessThan(0.0001);
    expect(
      foot.getWorldQuaternion(new Quaternion()).angleTo(root.quaternion),
    ).toBeLessThan(0.0001);
  }
  dancer.restore();
  dancer.apply({ beat: 9, period: 0.5, accent: 1, energy: 1 }, 1 / 30, false);
  expect(dancer.active).toBe(false);
  expect(hips.position.y).toBe(1);

  const rhythm = { beat: 2, period: 0.5, accent: 0.8, energy: 1 };
  dancer.apply(rhythm, 1 / 30, true, undefined, true);
  expect(hips.position.y).toBe(1);
  expect(wrist.quaternion.angleTo(new Quaternion())).toBeGreaterThan(0.01);
  expect(foot.getWorldPosition(new Vector3()).distanceTo(start)).toBeLessThan(0.0001);
  dancer.restore();
  expect(wrist.quaternion.angleTo(new Quaternion())).toBeLessThan(0.0001);
  dancer.apply(rhythm, 1 / 30, true, 5, true);
  expect(hips.position.y).toBeLessThan(1);
  dancer.restore();
  expect(trunk.quaternion.equals(new Quaternion())).toBe(true);
});
it("shares outfits without recoloring original materials or skin", () => {
  const kit = createWardrobe();
  const mesh = new Mesh(new PlaneGeometry(), new MeshStandardMaterial());
  mesh.material.name = "B03 | Charcoal brushed fleece";
  const source = mesh.material;
  const skin = new Mesh(new PlaneGeometry(), new MeshStandardMaterial());
  mesh.add(skin);
  const other = mesh.clone(),
    oldSkin = skin.material;
  kit.dress(mesh, 1);
  kit.dress(other, 1);
  expect(mesh.material).toBe(other.material);
  expect(mesh.material).not.toBe(source);
  expect(skin.material).toBe(oldSkin);
  kit.dress(other, 2);
  expect(other.material.color.equals(outfitFor(2).shirt)).toBe(true);
  expect(mesh.material).not.toBe(other.material);
  kit.dispose();
  source.dispose();
  oldSkin.dispose();
  skin.geometry.dispose();
  mesh.geometry.dispose();
});

it("times short fog bursts to the track and clears them in standby", () => {
  expect(jetAge(4, false)).toBe(-1);
  expect(jetAge(3, true)).toBe(-1);
  expect(jetAge(4, true)).toBeCloseTo(0.6);
  expect(jetAge(8, true)).toBeCloseTo(4.6);
  expect(jetAge(14, true)).toBe(-1);
  expect(jetAge(20, true)).toBeCloseTo(0.6);
});
it("restarts the shared floor fog at low quality without enabling the automatic loop", () => {
  const jets = createFogJets(),
    color = new Color("#fff");
  try {
    const render = (time: number, age: number, low = true, enabled = true) => {
      jets.update(time, true, enabled, 1 / 60, color, age, low);
      return jets.mesh.visible;
    };
    expect(render(4, -1)).toBe(false);
    expect(render(5, 1)).toBe(true);
    expect(jets.mesh.count).toBe(48);
    expect(render(5.5, 0.1)).toBe(true);
    expect(jets.age).toBeCloseTo(0.1);
    expect(render(17, 11.6)).toBe(false);
    expect(render(18, 0.2)).toBe(true);
    expect(render(18.5, 0.7, false)).toBe(true);
    expect(jets.mesh.count).toBe(192);
    expect(render(19, 1.2, false, false)).toBe(false);
  } finally {
    jets.dispose();
  }
});

it("varies shared skin independently without accumulating tint on repeated changes", () => {
  const kit = createAppearanceKit();
  const mat = new MeshStandardMaterial();
  mat.name = "B03_Skin_WarmBrown";
  const actor = new Mesh(new PlaneGeometry(), mat);
  const tones = new Set<number>();
  for (let i = 0; i < 8; i++) {
    const seed = i << 12;
    kit.apply(actor, seed);
    tones.add(actor.material.color.r);
    expect(appearanceFor(seed).tone).toBe(i);
    const tint = actor.material;
    kit.apply(actor, seed);
    expect(actor.material).toBe(tint);
  }
  expect(tones.size).toBe(8);
  expect(mat.color.r).toBe(1);
  kit.dispose();
  mat.dispose();
  actor.geometry.dispose();
});
