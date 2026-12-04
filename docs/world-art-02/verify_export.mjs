import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { readFile, writeFile } from "node:fs/promises";
import { Box3, Matrix4, Quaternion, Vector3 } from "three";

const fromHere = (path) => new URL(path, import.meta.url);
const plan = JSON.parse(await readFile(fromHere("../world-01-b/club_plan.json"), "utf8"));

async function readGlb(path) {
  const bytes = await readFile(fromHere(path));
  assert.equal(bytes.toString("ascii", 0, 4), "glTF");
  const document = JSON.parse(bytes.toString("utf8", 20, 20 + bytes.readUInt32LE(12)));
  const shapes = new Map();
  const find = new Map();
  function inspect(index, parent) {
    const node = document.nodes[index];
    const matrix = node.matrix ? new Matrix4().fromArray(node.matrix) : new Matrix4().compose(
      new Vector3(...(node.translation ?? [0, 0, 0])),
      new Quaternion(...(node.rotation ?? [0, 0, 0, 1])),
      new Vector3(...(node.scale ?? [1, 1, 1])),
    );
    matrix.premultiply(parent);
    const bounds = new Box3();
    if (node.mesh !== undefined) {
      for (const { attributes } of document.meshes[node.mesh].primitives) {
        const source = document.accessors[attributes.POSITION];
        bounds.union(new Box3(new Vector3(...source.min), new Vector3(...source.max)).applyMatrix4(matrix));
      }
    }
    for (const id of node.children ?? []) bounds.union(inspect(id, matrix));
    const name = node.name ?? `unnamed ${index}`;
    if (/^(?:Walk_|Collider_|Marker_|REF-)/.test(name)) shapes.set(name, { matrix: matrix.toArray(), bounds });
    if (node.extras?.related_collision_id) {
      const id = node.extras.related_collision_id;
      assert.ok(!find.has(id), `Duplicate annotation ${id}`);
      find.set(id, { name, bounds });
    }
    return bounds;
  }
  for (const node of document.scenes[document.scene ?? 0].nodes) inspect(node, new Matrix4());
  return { shapes, find, bytes: bytes.length, sha256: createHash("sha256").update(bytes).digest("hex") };
}

const previous = await readGlb("../world-art-01/underground_club_art.glb");
const interior = await readGlb("./underground_club_art02.glb");
assert.deepEqual(interior.shapes, previous.shapes);
assert.equal(interior.shapes.size, 99);
const fit = [];
for (const proxy of plan.collision_boxes.filter(({ kind }) => kind === "furniture")) {
  const real = interior.find.get(proxy.id);
  assert.ok(real && !real.bounds.isEmpty(), `Missing geometry ${proxy.id}`);
  const { min, max } = real.bounds;
  const actual = [min.x, -max.z, min.y, max.x, -min.z, max.y];
  const expected = [...proxy.min, ...proxy.max];
  const maximumErrorM = Math.max(...actual.map((value, i) => Math.abs(value - expected[i])));
  assert.ok(maximumErrorM < 0.04, `${proxy.id} visual fit ${maximumErrorM}m`);
  fit.push({ id: proxy.id, visible: real.name, minimumM: actual.slice(0, 3), maximumM: actual.slice(3), maximumErrorM });
}
assert.equal(fit.length, 29);
const result = {
  assetSha256: interior.sha256,
  art01Sha256: previous.sha256,
  fileBytes: interior.bytes,
  unchangedContractNodes: interior.shapes.size,
  fittedFurniture: fit.length,
  maxFitDifferenceM: Math.max(...fit.map(({ maximumErrorM }) => maximumErrorM)),
  fit,
};
await writeFile(fromHere("./export-fit-verification.json"), `${JSON.stringify(result, null, 2)}\n`);
console.log(`AR2_EXPORT_FIT ${result.unchangedContractNodes} protected, ${fit.length} fits, ${result.maxFitDifferenceM}m max delta`);
