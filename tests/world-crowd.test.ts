import {
  AnimationClip,
  BoxGeometry,
  Group,
  InstancedMesh,
  Matrix4,
  Mesh,
  MeshStandardMaterial,
  PerspectiveCamera,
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
    crowd.begin(camera, 724, 8, 0);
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
