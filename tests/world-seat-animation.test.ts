import { Buffer } from "node:buffer";
import { readFile } from "node:fs/promises";
import { AnimationMixer, Group, SkinnedMesh, Vector3 } from "three";
import { GLTFLoader } from "three/addons/loaders/GLTFLoader.js";
import { clone } from "three/addons/utils/SkeletonUtils.js";
import { beforeAll, describe, expect, it } from "vitest";
import {
  createWorldSeatAnimation,
  type WorldSeatAnimationAnchor,
} from "../src/venue/world-seat-animation";

type Anchor = WorldSeatAnimationAnchor & { seatId: string };
let asset: Awaited<ReturnType<GLTFLoader["parseAsync"]>>;
let anchors: Anchor[];

beforeAll(async () => {
  const source = await readFile(new URL("../public/world/b03.glb", import.meta.url));
  const binaryOffset = 20 + source.readUInt32LE(12);
  const geometryOnly = JSON.parse(source.toString("utf8", 20, binaryOffset));
  // The Node test evaluates the real skinned geometry without a browser image loader.
  delete geometryOnly.images;
  delete geometryOnly.textures;
  delete geometryOnly.samplers;
  geometryOnly.materials = geometryOnly.materials.map(() => ({}));
  const json = Buffer.from(JSON.stringify(geometryOnly));
  const padded = Buffer.concat([json, Buffer.alloc(-json.length & 3, 32)]);
  const header = Buffer.from(source.subarray(0, 20));
  header.writeUInt32LE(20 + padded.length + source.length - binaryOffset, 8);
  header.writeUInt32LE(padded.length, 12);
  const glb = Uint8Array.from(
    Buffer.concat([header, padded, source.subarray(binaryOffset)]),
  );
  asset = await new GLTFLoader().parseAsync(glb.buffer, "");
  const manifest = await readFile(
    new URL("../public/world/art-03/seat-anchors.json", import.meta.url),
    "utf8",
  );
  anchors = JSON.parse(manifest).seats;
});

function setup(seatId: string) {
  const seat = anchors.find((candidate) => candidate.seatId === seatId);
  if (!seat) throw new Error(`Missing fixture ${seatId}`);
  const actor = new Group();
  const frame = new Group();
  const rig = clone(asset.scene);
  actor.add(frame);
  frame.add(rig);
  rig.rotation.y = Math.PI;
  actor.position.fromArray(seat.position);
  actor.rotation.y = seat.rotation + Math.PI;
  const seating = createWorldSeatAnimation(rig);
  const pelvis = rig.getObjectByName("pelvis");
  const shoes = rig.getObjectByName("B03_Shoes_Sneakers");
  const idle = asset.animations.find(({ name }) => name === "Idle");
  if (!seating || !pelvis || !shoes || !idle)
    throw new Error("B-03 test rig is incomplete");
  const mixer = new AnimationMixer(rig);
  mixer.clipAction(idle).play();
  return { actor, seating, mixer, pelvis, seat, shoes };
}

describe("B-03 seat motion", () => {
  it.each(["FrontLoungeRear-03", "EastSofa3-01", "BarStool2-01"])(
    "plants both actual B-03 soles on the support for %s across idle motion",
    (id) => {
      const { actor, seating, mixer, seat, shoes } = setup(id);
      const origin = new Vector3(...seat.position);
      const forward = new Vector3(Math.sin(seat.rotation), 0, Math.cos(seat.rotation));
      const across = new Vector3(Math.cos(seat.rotation), 0, -Math.sin(seat.rotation));
      const point = new Vector3();
      for (const elapsed of [0.3, 1.1, 2.1]) {
        seating.reset();
        mixer.setTime(elapsed);
        seating.apply(seat, "seated", 1);
        actor.updateMatrixWorld(true);
        const sole = [Infinity, Infinity];
        shoes.traverse((mesh) => {
          if (!(mesh instanceof SkinnedMesh)) return;
          for (
            let index = 0;
            index < mesh.geometry.attributes.position.count;
            index += 1
          ) {
            mesh
              .getVertexPosition(index, point)
              .applyMatrix4(mesh.matrixWorld)
              .sub(origin);
            if (
              seat.seatType === "bar-stool" &&
              Math.abs(point.dot(forward) - 0.218) >= 0.016
            )
              continue;
            const lateral = point.dot(across);
            if (Math.abs(lateral) <= 0.05) continue;
            const side = lateral < 0 ? 0 : 1;
            sole[side] = Math.min(sole[side], point.y + origin.y);
          }
        });
        for (const height of sole)
          expect(Math.abs(height - seat.supportHeight)).toBeLessThan(0.004);
      }
    },
  );

  it("starts from the live approach and restores the exact mixer pose after use", () => {
    const { actor, seating, mixer, pelvis, seat } = setup("FrontLoungeRear-03");
    const start = new Vector3(...seat.approachPosition).add(new Vector3(0.31, 0, 0));
    actor.position.copy(start);
    mixer.setTime(0.3);
    actor.updateMatrixWorld(true);
    const position = pelvis.position.clone();
    const rotation = pelvis.quaternion.clone();
    seating.apply(seat, "sitting", 0.001, [start.x, start.y, start.z]);
    const hips = pelvis.getWorldPosition(new Vector3());
    expect(Math.abs(hips.x - start.x)).toBeLessThan(0.01);
    expect(hips.y).toBeGreaterThan(0.9);
    seating.reset();
    expect(pelvis.position).toEqual(position);
    expect(pelvis.quaternion.toArray()).toEqual(rotation.toArray());

    actor.position.lerp(new Vector3(...seat.position), 0.5);
    seating.apply(seat, "sitting", 0.5, [start.x, start.y, start.z]);
    const dropping = pelvis.getWorldPosition(new Vector3()).y;
    actor.position.fromArray(seat.position);
    seating.reset();
    seating.apply(seat, "seated", 1);
    const settled = pelvis.getWorldPosition(new Vector3()).y;
    seating.reset();
    seating.apply(seat, "standing", 0.5);
    const rising = pelvis.getWorldPosition(new Vector3()).y;
    expect(dropping).toBeLessThan(hips.y);
    expect(settled).toBeLessThan(dropping);
    expect(rising).toBeGreaterThan(settled);
  });
});
