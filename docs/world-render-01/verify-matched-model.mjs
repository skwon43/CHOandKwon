import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { readFile } from "node:fs/promises";

async function readGlb(path, expected) {
  const file = await readFile(path);
  assert.equal(createHash("sha256").update(file).digest("hex"), expected, path);
  assert.equal(file.readUInt32LE(0), 0x46546c67);
  const length = file.readUInt32LE(12);
  return { model: JSON.parse(file.toString("utf8", 20, 20 + length)), binary: file.subarray(28 + length) };
}

function positionDigest({ model, binary }, node) {
  const result = createHash("sha256");
  for (const primitive of model.meshes[node.mesh]?.primitives ?? []) {
    assert.equal(primitive.mode ?? 4, 4);
    const position = model.accessors[primitive.attributes.POSITION];
    assert.equal(position.componentType, 5126);
    assert.equal(position.type, "VEC3");
    const positionView = model.bufferViews[position.bufferView];
    const indices = model.accessors[primitive.indices];
    const indexView = indices && model.bufferViews[indices.bufferView];
    const indexOffset = indices ? (indices.byteOffset ?? 0) + (indexView.byteOffset ?? 0) : 0;
    const size = indices?.componentType === 5125 ? 4 : indices?.componentType === 5123 ? 2 : 1;
    for (let index = 0; index < (indices?.count ?? position.count); index++) {
      const vertex = indices ? binary.readUIntLE(indexOffset + index * size, size) : index;
      const offset = (positionView.byteOffset ?? 0) + (position.byteOffset ?? 0) + vertex * (positionView.byteStride ?? 12);
      result.update(binary.subarray(offset, offset + 12));
    }
  }
  return result.digest("hex");
}

export async function verifyMatchedModel(authoredPath, authoredSha, runtimePath, runtimeSha) {
  const [authored, runtime] = await Promise.all([readGlb(authoredPath, authoredSha), readGlb(runtimePath, runtimeSha)]);
  assert.equal(authored.model.nodes.length, runtime.model.nodes.length);
  for (const [index, node] of authored.model.nodes.entries()) {
    const live = runtime.model.nodes[index];
    for (const field of ["name", "children", "translation", "rotation", "scale", "matrix"]) {
      assert.deepEqual(node[field], live[field], node.name + " " + field);
    }
    assert.equal(positionDigest(authored, node), positionDigest(runtime, live), node.name + " mesh positions");
  }
  return runtime.model.nodes.length;
}
