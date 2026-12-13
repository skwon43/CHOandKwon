import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";

function readGlb(path) {
  const bytes = readFileSync(path);
  const length = bytes.readUInt32LE(12);
  return { model: JSON.parse(bytes.toString("utf8", 20, 20 + length)), binary: bytes.subarray(28 + length) };
}

function primitiveGeometry({ model, binary }, primitive) {
  const position = model.accessors[primitive.attributes.POSITION];
  const view = model.bufferViews[position.bufferView];
  assert.equal(position.componentType, 5126);
  assert.equal(position.type, "VEC3");
  const stride = view.byteStride ?? 12;
  const offset = (position.byteOffset ?? 0) + (view.byteOffset ?? 0);
  const indices = model.accessors[primitive.indices];
  const indexView = indices && model.bufferViews[indices.bufferView];
  const indexOffset = indices ? (indices.byteOffset ?? 0) + (indexView.byteOffset ?? 0) : 0;
  const size = indices?.componentType === 5125 ? 4 : indices?.componentType === 5123 ? 2 : 1;
  const buf = Buffer.alloc((indices?.count ?? position.count) * 12);
  for (let index = 0; index < buf.length / 12; index++) {
    const vertex = indices ? binary.readUIntLE(indexOffset + index * size, size) : index;
    const start = offset + vertex * stride;
    binary.copy(buf, index * 12, start, start + 12);
  }
  return createHash("sha256").update(buf).digest("hex");
}

function contract(asset) {
  return new Map(asset.model.nodes.filter((node) => /^(Collider|Walk|Solid|Ceiling|Marker)_/.test(node.name) ||
    node.extras?.objectId?.startsWith("stage.")).map((node) => {
    const mesh = asset.model.meshes[node.mesh];
    const transforms = [node.translation, node.rotation, node.scale, node.matrix];
    return [node.name, { transforms, extras: node.extras, geometry: mesh?.primitives.map((p) => primitiveGeometry(asset, p)) }];
  }));
}

const [baseline, candidate] = process.argv.slice(2).map(readGlb);
const reference = contract(baseline);
assert.deepEqual(contract(candidate), reference);
console.log(JSON.stringify({ status: "PASS", protectedNodes: reference.size,
  baselineNodes: baseline.model.nodes.length, candidateNodes: candidate.model.nodes.length }, null, 2));
