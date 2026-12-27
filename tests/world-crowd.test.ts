import {
  AnimationClip,
  BoxGeometry,
  Group,
  InstancedMesh,
  Matrix4,
  Mesh,
  MeshStandardMaterial,
  NumberKeyframeTrack,
  PerspectiveCamera,
  Texture,
  Vector3,
} from "three";
import { expect, it } from "vitest";
import { createWorldCrowd } from "../src/venue/world-crowd";

it("updates shared idle instances in place and removes them when the crowd shrinks", () => {
  const root = new Group();
  const geometry = new BoxGeometry(0.45, 1.75, 0.3);
  const material = new MeshStandardMaterial();
  const model = new Mesh(geometry, material);
  model.position.y = 0.875;
  root.add(model);
  const crowd = createWorldCrowd({
    root,
    idle: new AnimationClip("Idle", 3.2, []),
    walk: new AnimationClip("Walk", 1, []),
  });
  const camera = new PerspectiveCamera(55, 1.6, 0.05, 100);
  const actor = new Group();
  actor.position.set(0, 0, -12);

  try {
    const ring = Array.from(
      { length: 19 },
      (_, i) => new Vector3(0, 0, -(2 + i * 0.09)),
    );
    for (let i = 0; i <= 32; i++) crowd.begin(camera, 724, 20, i / 20, "balanced", 50);
    expect(crowd.limited).toBe(true);
    for (const p of ring.slice().reverse()) crowd.prioritize(p, undefined);
    expect(
      ring.filter((p) => crowd.classify(p, undefined, "balanced") === "near"),
    ).toHaveLength(8);
    expect(crowd.classify(ring[0], undefined, "balanced")).toBe("near");
    expect(crowd.classify(ring[15], undefined, "balanced")).toBe("mid");
    for (let i = 33; i <= 165; i++)
      crowd.begin(camera, 724, 20, i / 20, "balanced", 15);
    expect(crowd.limited).toBe(false);
    const backRow = new Vector3(0, 0, -7);
    crowd.begin(camera, 724, 28, 0);
    expect(crowd.classify(backRow, undefined, "balanced")).toBe("mid");
    crowd.begin(camera, 724, 8, 0);
    expect(crowd.classify(backRow, undefined, "balanced")).toBe("near");
    expect(crowd.classify(actor.position, undefined, "balanced")).toBe("mid");
    expect(crowd.classify(new Vector3(0, 0, 5), undefined, "balanced")).toBe("outside");
    crowd.place("mid", actor);
    crowd.end();
    const batch = crowd.root.children[0];
    if (!(batch instanceof InstancedMesh))
      throw new Error("Missing shared idle batch.");
    expect(batch.count).toBe(1);
    expect(batch.visible).toBe(true);

    crowd.begin(camera, 724, 8, 0);
    actor.position.x = 1.5;
    crowd.place("mid", actor);
    crowd.end();
    expect(crowd.root.children[0]).toBe(batch);
    const matrix = new Matrix4();
    batch.getMatrixAt(0, matrix);
    expect(new Vector3().setFromMatrixPosition(matrix).toArray()).toEqual([
      1.5, 0, -12,
    ]);

    crowd.clear();
    expect(batch.visible).toBe(false);
  } finally {
    crowd.dispose();
    geometry.dispose();
    material.dispose();
  }
  expect(crowd.root.children).toEqual([]);
});

it("batches remote walks separately and retains UVs and pose changes in simplified geometry", () => {
  const root = new Group();
  const geometry = new BoxGeometry(0.45, 1.75, 0.3, 42, 80, 36);
  const texture = new Texture();
  const material = new MeshStandardMaterial({ map: texture });
  const model = new Mesh(geometry, material);
  model.name = "Body";
  root.add(model);
  const crowd = createWorldCrowd({
    root,
    idle: new AnimationClip("Idle", 1, []),
    walk: new AnimationClip("Walk", 1, [
      new NumberKeyframeTrack("Body.position[y]", [0, 0.5, 1], [0, 0.2, 0]),
    ]),
  });
  const camera = new PerspectiveCamera(55, 1.6, 0.05, 100);
  const actor = new Group();
  actor.position.z = -12;

  try {
    crowd.begin(camera, 724, 16, 0.5, "balanced");
    crowd.place("mid", actor, "idle");
    crowd.place("mid", actor, "walk");
    crowd.place("mid", actor, "walk");
    crowd.end();
    const [idle, walking] = crowd.root.children.filter(
      (child): child is InstancedMesh => child instanceof InstancedMesh,
    );
    expect(idle.count).toBe(1);
    expect(walking.count).toBe(2);
    expect(walking.geometry.attributes.uv.count).toBe(
      walking.geometry.attributes.position.count,
    );
    if (
      !walking.geometry.index ||
      !geometry.index ||
      !walking.geometry.boundingSphere ||
      !idle.geometry.boundingSphere
    )
      throw new Error("Missing indexed crowd geometry or bounds");
    expect(walking.geometry.index.count).toBeLessThan(geometry.index.count);
    expect(
      walking.geometry.boundingSphere.center.y - idle.geometry.boundingSphere.center.y,
    ).toBeCloseTo(0.2);

    crowd.begin(camera, 724, 16, 0.5, "balanced");
    crowd.place("mid", actor, "walk");
    crowd.end();
    expect(idle.visible).toBe(false);
    expect(walking.count).toBe(1);
  } finally {
    crowd.dispose();
    geometry.dispose();
    texture.dispose();
    material.dispose();
  }
});

it("reuses simplified middle tier batches in low and balanced and keeps a detailed high tier", () => {
  const root = new Group();
  const geometry = new BoxGeometry(0.45, 1.75, 0.3, 18, 60, 16);
  const material = new MeshStandardMaterial();
  root.add(new Mesh(geometry, material));
  const crowd = createWorldCrowd({
    root,
    idle: new AnimationClip("Idle", 3.2, []),
    walk: new AnimationClip("Walk", 1, []),
  });
  const camera = new PerspectiveCamera(55, 1.6, 0.05, 100);
  const actor = new Group();
  actor.position.set(0, 0, -12);

  function mid(quality: "low" | "balanced" | "high") {
    crowd.begin(camera, 724, 8, 0, quality);
    crowd.place("mid", actor);
    crowd.end();
    const batch = crowd.root.children.find((object) => object.visible);
    if (!(batch instanceof InstancedMesh) || !batch.geometry.index) {
      throw new Error("Missing middle tier geometry.");
    }
    return { batch, triangles: batch.geometry.index.count / 3 };
  }

  try {
    const balanced = mid("balanced");
    const high = mid("high");
    expect(high.batch).not.toBe(balanced.batch);
    expect(high.triangles).toBeGreaterThan(balanced.triangles);
    expect(mid("low").batch).toBe(balanced.batch);
  } finally {
    crowd.dispose();
    geometry.dispose();
    material.dispose();
  }
});
