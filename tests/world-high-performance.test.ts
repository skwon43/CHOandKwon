import { Group, SkinnedMesh, SphereGeometry } from "three";
import { describe, expect, it } from "vitest";
import { createAudienceDetail } from "../src/venue/world-audience-detail";
import { createHighFrameBudget } from "../src/venue/world-high-budget";

describe("High scene resolution", () => {
  it("only drops below 65% after consistent severe load, then restores detail", () => {
    const budget = createHighFrameBudget(true);
    const run = (frames: number, ms: number) => {
      for (let i = 0; i < frames; i++) budget.frame(ms);
      return budget.scale;
    };
    expect(run(500, 32)).toBe(0.65);
    expect(run(20, 50)).toBe(0.65);
    expect(run(120, 32)).toBe(0.65);
    expect(run(60, 50)).toBe(0.55);
    expect(run(300, 22)).toBe(0.65);
    expect(run(500, 16)).toBe(0.75);
    expect(run(600, 16)).toBe(1);
    budget.reset();
    expect(budget.scale).toBe(1);
  });
  it("holds full size for short stalls and ignores background gaps", () => {
    const budget = createHighFrameBudget();
    for (let i = 0; i < 180; i++) budget.frame(16.67);
    for (let i = 0; i < 24; i++) budget.frame(50);
    for (const ms of [NaN, 0, 1200]) budget.frame(ms);
    for (let i = 0; i < 44; i++) budget.frame(50);
    expect(budget.scale).toBe(1);
  });
  it("steps down on sustained load, keeps a floor and restores quality slowly", () => {
    const budget = createHighFrameBudget();
    const run = (frames: number, ms: number) => {
      for (let i = 0; i < frames; i++) budget.frame(ms);
      return budget.scale;
    };
    expect(run(60, 50)).toBe(0.85);
    expect(run(70, 50)).toBe(0.75);
    expect(run(150, 50)).toBe(0.75);
    expect(run(100, 20)).toBe(0.75);
    expect(run(100, 20)).toBe(0.85);
    expect(run(275, 20)).toBe(1);
    expect(run(70, 50)).toBe(0.85);
    budget.reset();
    expect(budget.scale).toBe(1);
  });
});

it("shares simplified index buffers, restores close-ups and never rewrites the source", async () => {
  const detail = createAudienceDetail();
  const source = new SphereGeometry(0.12, 80, 38);
  const original = source.index?.array.slice();
  const count = source.index?.count ?? 0;
  const mesh = new SkinnedMesh(source);
  const rig = new Group().add(mesh);
  const switchDetail = detail.bind(rig);
  const baked = source.clone();
  const unrelated = source.clone();
  unrelated.index?.setX(1, 100);
  try {
    await detail.prepare(rig);
    switchDetail(175);
    const reduced = mesh.geometry;
    expect(reduced.index?.count).toBeLessThan(count);
    expect(reduced.attributes.uv.count).toBe(source.attributes.uv.count);
    expect(source.index?.count).toBe(count);
    detail.reducePose(baked);
    expect(baked.drawRange.count).toBe(reduced.index?.count);
    detail.reducePose(unrelated);
    expect(unrelated.drawRange.count).toBe(Infinity);
    switchDetail(300);
    expect(mesh.geometry).toBe(reduced);
    switchDetail(321);
    expect(mesh.geometry).toBe(source);
    switchDetail(302);
    expect(mesh.geometry).toBe(source);
    switchDetail(172);
    expect(mesh.geometry).toBe(reduced);
    switchDetail(Infinity);
    expect(mesh.geometry).toBe(source);
    expect(source.index?.array).toEqual(original);
  } finally {
    detail.dispose();
    if (!Array.isArray(mesh.material)) mesh.material.dispose();
    source.dispose();
    unrelated.dispose();
    baked.dispose();
  }
});
