import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { readFile, writeFile } from "node:fs/promises";
import sharp from "sharp";

const here = new URL("./", import.meta.url);
const read = (name) => readFile(new URL(name, here));
const hash = (data) => createHash("sha256").update(data).digest("hex");
const componentSize = { 5120: 1, 5121: 1, 5122: 2, 5123: 2, 5125: 4, 5126: 4 };
const componentCount = { SCALAR: 1, VEC2: 2, VEC3: 3, VEC4: 4 };

function glb(file) {
  assert.equal(file.readUInt32LE(0), 0x46546c67);
  assert.equal(file.readUInt32LE(4), 2);
  assert.equal(file.readUInt32LE(8), file.length);
  const jsonEnd = 20 + file.readUInt32LE(12);
  assert.equal(file.readUInt32LE(jsonEnd + 4), 0x004e4942);
  return { model: JSON.parse(file.subarray(20, jsonEnd)), binary: file.subarray(jsonEnd + 8), hash: hash(file) };
}

function accessor(asset, index) {
  const layout = asset.model.accessors[index];
  const view = asset.model.bufferViews[layout.bufferView];
  assert.equal(view.buffer, 0);
  const bytes = componentSize[layout.componentType] * componentCount[layout.type];
  const start = (layout.byteOffset ?? 0) + (view.byteOffset ?? 0);
  const stride = view.byteStride ?? bytes;
  return {
    layout,
    value(element) { const offset = start + element * stride; return asset.binary.subarray(offset, offset + bytes); },
  };
}

function indices(asset, primitive) {
  if (primitive.indices === undefined) {
    const count = accessor(asset, primitive.attributes.POSITION).layout.count;
    return Array.from({ length: count }, (_, index) => index);
  }
  const stream = accessor(asset, primitive.indices);
  const bytes = componentSize[stream.layout.componentType];
  return Array.from({ length: stream.layout.count }, (_, index) => stream.value(index).readUIntLE(0, bytes));
}

const [sourceFile, candidateFile, manifestFile, atlas] = await Promise.all([
  read("../world-art-02/underground_club_art02.glb"), read("underground_club_baked.glb"),
  read("house-bake.json"), read("house-lightmap.png"),
]);
const source = glb(sourceFile);
const candidate = glb(candidateFile);
const manifest = JSON.parse(manifestFile);
const { model: base } = source;
const { model: opt } = candidate;

for (const key of ["scenes", "scene", "cameras", "materials", "textures", "images", "samplers", "extensions"]) {
  assert.deepEqual(opt[key], base[key], `${key} changed`);
}
assert.equal(opt.nodes.length, base.nodes.length);
assert.ok(candidate.binary.subarray(0, source.binary.length).equals(source.binary), "Original GLB buffer was changed");
const receiverNames = new Set(manifest.receiverNodes);
const originalLights = new Set(opt.nodes.filter((node) => node.extensions?.KHR_lights_punctual).map(({ name }) => name));
assert.equal(manifest.replacedLights.length, 10);
assert.ok(manifest.replacedLights.every((name) => originalLights.has(name)));
const preserved = { colliders: 0, walkSurfaces: 0, markers: 0, cameras: 0 };
let mappedPrimitives = 0;
let triangles = 0;
let comparedCorners = 0;

for (const [index, node] of base.nodes.entries()) {
  const changed = opt.nodes[index];
  const { mesh: originalMesh, ...stable } = node;
  const { mesh: newMesh, ...still } = changed;
  assert.deepEqual(still, stable, `Contract node ${node.name} changed`);
  if (node.name?.startsWith("Collider_")) preserved.colliders += 1;
  if (node.extras?.walk_surface_id) preserved.walkSurfaces += 1;
  if (node.extras?.marker_id) preserved.markers += 1;
  if (node.camera !== undefined) preserved.cameras += 1;
  if (originalMesh === undefined) { assert.equal(newMesh, undefined); continue; }
  const oldPrimitives = base.meshes[originalMesh].primitives;
  const newPrimitives = opt.meshes[newMesh].primitives;
  assert.equal(oldPrimitives.length, newPrimitives.length, node.name);
  let mapped = false;
  for (const [primitiveIndex, primitive] of oldPrimitives.entries()) {
    const next = newPrimitives[primitiveIndex];
    assert.equal(next.material, primitive.material, node.name);
    assert.equal(next.mode, primitive.mode, node.name);
    const vertexCount = primitive.indices === undefined ? accessor(source, primitive.attributes.POSITION).layout.count
      : accessor(source, primitive.indices).layout.count;
    if ((primitive.mode ?? 4) === 4) triangles += vertexCount / 3;
    if (next.attributes.TEXCOORD_1 !== primitive.attributes.TEXCOORD_1) {
      mapped = true;
      mappedPrimitives += 1;
      const map = accessor(candidate, next.attributes.TEXCOORD_1);
      assert.equal(map.layout.type, "VEC2");
      assert.equal(map.layout.componentType, 5126);
      assert.equal(map.layout.count, accessor(candidate, next.attributes.POSITION).layout.count);
      for (let vertex = 0; vertex < map.layout.count; vertex += 1) {
        const uv = map.value(vertex);
        assert.ok([uv.readFloatLE(0), uv.readFloatLE(4)].every((v) => v >= 0 && v <= 1), `Invalid UV1 on ${node.name}`);
      }
    }
    if (next.indices === primitive.indices && Object.entries(primitive.attributes).every(([key, value]) => next.attributes[key] === value)) continue;
    const before = indices(source, primitive);
    const after = indices(candidate, next);
    assert.equal(after.length, before.length, node.name);
    for (const [semantic, attribute] of Object.entries(primitive.attributes)) {
      const lhs = accessor(source, attribute);
      const rhs = accessor(candidate, next.attributes[semantic]);
      for (let corner = 0; corner < before.length; corner += 1) {
        assert.ok(lhs.value(before[corner]).equals(rhs.value(after[corner])), `${node.name} ${semantic} corner ${corner}`);
      }
    }
    comparedCorners += before.length;
  }
  assert.equal(mapped, receiverNames.has(node.name), `Unexpected receiver ${node.name}`);
}

assert.deepEqual(preserved, { colliders: 54, walkSurfaces: 24, markers: 16, cameras: 8 });
const { width, height, space, channels } = await sharp(atlas).metadata();
assert.equal(space, "srgb");
assert.ok(width >= 1024 && height >= 1024);
const report = { sourceSha256: source.hash, optSha256: candidate.hash, atlasSha256: hash(atlas), atlas: { width, height, space, channels, bytes: atlas.length },
  sourceBytes: sourceFile.length, optBytes: candidateFile.length, preserved, triangles, comparedCorners, mappedPrimitives, receivers: receiverNames.size,
  baselinePointAndSpotLights: originalLights.size, bakedLightCount: manifest.replacedLights.length };
await writeFile(new URL("asset-verification.json", here), `${JSON.stringify(report, null, 2)}\n`);
console.log(`Verified ${mappedPrimitives} mapped primitives, ${comparedCorners} expanded corners and ${preserved.colliders} colliders.`);
