import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { readFile, writeFile } from "node:fs/promises";
import { join } from "node:path";

const [folder, normalPath] = process.argv.slice(2);
const modelPath = join(folder, "underground_club_art_03.glb");
const metadataPath = join(folder, "house-bake.json");
const [source, normal, meta] = await Promise.all([
  readFile(modelPath), readFile(normalPath), readFile(metadataPath).then(JSON.parse),
]);
const sha = (value) => createHash("sha256").update(value).digest("hex");
assert.equal(meta.sourceSha256, sha(source));
assert.ok(!meta.controlNormal, "This bake already includes the control surface texture.");
assert.equal(normal.toString("hex", 0, 8), "89504e470d0a1a0a");
const jsonLength = source.readUInt32LE(12);
const doc = JSON.parse(source.toString("utf8", 20, 20 + jsonLength));
const binary = source.subarray(28 + jsonLength);
const node = doc.nodes.find((item) => item.name === "Gate D | Deck and mixer finishing");
const primitive = doc.meshes[node.mesh].primitives.find((item) => doc.materials[item.material].name === "WR01 | Matte anodized graphite");
assert.ok(primitive && primitive.attributes.TEXCOORD_0 === undefined);

function floatAccessor(id) {
  const accessor = doc.accessors[id];
  const view = doc.bufferViews[accessor.bufferView];
  assert.equal(accessor.componentType, 5126);
  assert.equal(accessor.type, "VEC3");
  const stride = view.byteStride ?? 12;
  const offset = (view.byteOffset ?? 0) + (accessor.byteOffset ?? 0);
  return (index) => [0, 4, 8].map((axis) => binary.readFloatLE(offset + stride * index + axis));
}

const count = doc.accessors[primitive.attributes.POSITION].count;
const position = floatAccessor(primitive.attributes.POSITION);
const direction = floatAccessor(primitive.attributes.NORMAL);
const uv = Buffer.alloc(count * 8);
for (let index = 0; index < count; index++) {
  const [x, y, z] = position(index);
  const [nx, ny, nz] = direction(index).map(Math.abs);
  const [u, v] = ny >= Math.max(nx, nz) ? [x, -z] : nx >= nz ? [-z, y] : [x, y];
  uv.writeFloatLE(u / 0.28, index * 8);
  uv.writeFloatLE(v / 0.28, index * 8 + 4);
}
primitive.attributes.TEXCOORD_0 = doc.accessors.length;
doc.accessors.push({ bufferView: doc.bufferViews.length, componentType: 5126, count, type: "VEC2" });
doc.bufferViews.push({ buffer: 0, byteOffset: binary.length, byteLength: uv.length, target: 34962 });
doc.images.push({ name: "SUBLEVEL DJ control baked relief", bufferView: doc.bufferViews.length, mimeType: "image/png" });
doc.bufferViews.push({ buffer: 0, byteOffset: binary.length + uv.length, byteLength: normal.length });
const sampler = doc.samplers.length;
doc.samplers.push({ magFilter: 9729, minFilter: 9987, wrapS: 10497, wrapT: 10497 });
const texture = doc.textures.length;
doc.textures.push({ sampler, source: doc.images.length - 1 });
const material = structuredClone(doc.materials[primitive.material]);
material.normalTexture = { index: texture, scale: 0.30 };
primitive.material = doc.materials.push(material) - 1;
const paddedNormal = Buffer.concat([normal, Buffer.alloc((4 - normal.length % 4) % 4)]);
const data = Buffer.concat([binary, uv, paddedNormal]);
doc.buffers[0].byteLength = data.length;
const json = Buffer.from(JSON.stringify(doc));
const jsonData = Buffer.concat([json, Buffer.alloc((4 - json.length % 4) % 4, 0x20)]);
const header = Buffer.from(source.subarray(0, 20));
header.writeUInt32LE(28 + jsonData.length + data.length, 8);
header.writeUInt32LE(jsonData.length, 12);
const binHeader = Buffer.alloc(8);
binHeader.writeUInt32LE(data.length, 0);
binHeader.writeUInt32LE(0x004e4942, 4);
const merged = Buffer.concat([header, jsonData, binHeader, data]);
meta.sourceSha256 = sha(merged);
meta.controlNormal = { sha256: sha(normal), bytes: normal.length, receiver: node.name, metresPerTile: 0.28 };
await writeFile(modelPath, merged);
await writeFile(metadataPath, JSON.stringify(meta, null, 2) + "\n");
