import fs from "node:fs";
import { dirname } from "node:path";
import { AnimationMixer, Group, Vector3 } from "three";
import { GLTFLoader } from "three/addons/loaders/GLTFLoader.js";
import { createWorldSeatAnimation } from "../../src/venue/world-seat-animation.ts";

function geometryOnlyGlb(path) {
  const original = fs.readFileSync(path);
  const end = 20 + original.readUInt32LE(12);
  const model = JSON.parse(original.toString("utf8", 20, end));
  delete model.images;
  delete model.textures;
  delete model.samplers;
  model.materials = model.materials.map(() => ({}));
  const json = Buffer.from(JSON.stringify(model));
  const padded = Buffer.concat([json, Buffer.alloc((-json.length) & 3, 32)]);
  const header = Buffer.from(original.subarray(0, 20));
  header.writeUInt32LE(header.length + padded.length + original.length - end, 8);
  header.writeUInt32LE(padded.length, 12);
  const glb = Buffer.concat([header, padded, original.subarray(end)]);
  return glb.buffer.slice(glb.byteOffset, glb.byteOffset + glb.byteLength);
}
const rigData = await new GLTFLoader().parseAsync(geometryOnlyGlb("public/world/b03.glb"), "");
const { scene: rig, animations } = rigData;
const actor = new Group();
const frame = new Group();
actor.add(frame);
frame.add(rig);
rig.rotation.y = Math.PI;
const controller = createWorldSeatAnimation(rig);
if (!controller) throw new Error("Could not bind runtime B-03 rig");
const mixer = new AnimationMixer(rig);
mixer.clipAction(animations.find(({ name }) => name === "Idle")).play();
const anchors = JSON.parse(fs.readFileSync("public/world/art-03/seat-anchors.json","utf8")).seats;
const ids = ["FrontLoungeRear-03", "FrontLoungeEnd-01", "EastSofa3-01", "BarStool2-01"];
const xyz = new Vector3();
function area(name) {
  const source = name ? rig.getObjectByName(name) : rig;
  const meshes = [];
  source.traverse((mesh) => {
    if (!mesh.isSkinnedMesh) return;
    const { geometry } = mesh;
    const vertices = Array.from({ length: geometry.attributes.position.count }, (_, i) => {
      mesh.getVertexPosition(i, xyz).applyMatrix4(mesh.matrixWorld);
      return xyz.toArray();
    });
    const faces = Array.from({ length: geometry.index.count / 3 }, (_, i) => [
      geometry.index.getX(i * 3), geometry.index.getX(i * 3 + 1), geometry.index.getX(i * 3 + 2),
    ]);
    meshes.push({ vertices, faces });
  });
  if (!meshes.length) throw new Error(name + " skinned geometry missing");
  return meshes;
}
function eased(value) { return value * value * (3 - 2 * value); }
function applySample(anchor, phase, progress, elapsed) {
  controller.reset();
  actor.position.fromArray(anchor.position);
  actor.rotation.y = anchor.rotation + Math.PI;
  if (phase === "sitting") {
    actor.position.lerp(new Vector3(...anchor.approachPosition), 1 - eased(progress));
  }
  if (phase === "standing") {
    actor.position.lerp(new Vector3(...anchor.exitPosition), eased(progress));
  }
  mixer.setTime(elapsed);
  controller.apply(anchor, phase, progress);
  actor.updateMatrixWorld(true);
}

const poses = [];
for (const anchor of anchors.filter(({ seatId }) => ids.includes(seatId))) {
  for (const [phase, progress, elapsed] of [
    ["sitting", 0.25, 0.18], ["sitting", 0.5, 0.34], ["sitting", 0.75, 0.5],
    ["seated", 1, 0.9], ["seated", 1, 1.6], ["seated", 1, 2.3],
    ["standing", 0.25, 0.15], ["standing", 0.5, 0.29], ["standing", 0.75, 0.42],
  ]) {
    applySample(anchor, phase, progress, elapsed);
    poses.push({
      seatId: anchor.seatId, phase, progress, elapsed,
      pelvis: rig.getObjectByName("pelvis").getWorldPosition(xyz).toArray(),
      pants: area("B03_Bottom_WidePants"), shoes: area("B03_Shoes_Sneakers"),
    });
  }
}

const neighbors = [];
for (const [test, primaryId, neighborId, phase, progress] of [
  ["front-row", "FrontLoungeRear-03", "FrontLoungeRear-04", "seated", 1],
  ["front-corner", "FrontLoungeRear-01", "FrontLoungeEnd-02", "seated", 1],
  ["side-row", "EastSofa3-01", "EastSofa3-02", "seated", 1],
  ["bar-row", "BarStool2-01", "BarStool3-01", "seated", 1],
  ["bar-mount", "BarStool2-01", "BarStool1-01", "sitting", 0.5],
  ["bar-dismount", "BarStool2-01", "BarStool3-01", "standing", 0.5],
]) {
  const primary = anchors.find(({ seatId }) => seatId === primaryId);
  const neighbor = anchors.find(({ seatId }) => seatId === neighborId);
  applySample(primary, phase, progress, 0.9);
  const first = area();
  applySample(neighbor, "seated", 1, 1.6);
  neighbors.push({ test, primaryId, neighborId, phase, progress, first, second: area() });
}
controller.reset();
const output = process.argv[2] ?? ".data/world-seat-proof/runtime-poses.json";
fs.mkdirSync(dirname(output), { recursive: true });
fs.writeFileSync(output, JSON.stringify({ poses, neighbors }));
console.log("Skinned " + poses.length + " runtime frames and " + neighbors.length + " neighboring pose pairs.");
