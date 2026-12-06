import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { createHash } from "node:crypto";
import { mkdir, readFile, writeFile } from "node:fs/promises";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import sharp from "sharp";

const root = fileURLToPath(new URL("../../", import.meta.url));
const fixture = resolve(process.argv[2] ?? join(root, ".data/world-blender-01/refine/assets"));
const report = resolve(process.argv[3] ?? join(root, ".data/world-blender-01/refine/assets-audit.json"));
const priorRef = "7cb5b1033a99cb94b1d1b333b9bc04b78989ea05";
const previous = (asset) => execFileSync("git", ["show", priorRef + ":public/world/" + asset], { cwd: root, maxBuffer: 24_000_000 });
const hash = (buffer) => createHash("sha256").update(buffer).digest("hex");
const [model, lightmap, bake] = await Promise.all([
  readFile(join(fixture, "underground_club_art_03.glb")),
  readFile(join(fixture, "house-lightmap.png")),
  readFile(join(fixture, "house-bake.json")).then(JSON.parse),
]);
const originalModel = previous("underground_club_art_03.glb");
const originalLightmap = previous("art-03/house-lightmap.png");
const originalBake = JSON.parse(previous("art-03/house-bake.json"));
assert.equal(bake.sourceSha256, hash(model));
assert.deepEqual(bake.replacedLights, originalBake.replacedLights);

function modelDetails(bytes) {
  assert.equal(bytes.toString("ascii", 0, 4), "glTF");
  const jsonLength = bytes.readUInt32LE(12);
  const document = JSON.parse(bytes.subarray(20, 20 + jsonLength));
  const data = bytes.subarray(28 + jsonLength);
  function accessor(index) {
    const entry = document.accessors[index];
    const { byteOffset = 0, byteLength, byteStride } = document.bufferViews[entry.bufferView];
    return { count: entry.count, componentType: entry.componentType, byteStride,
      accessorOffset: entry.byteOffset ?? 0, value: hash(data.subarray(byteOffset, byteOffset + byteLength)) };
  }
  const nodes = new Map(document.nodes.filter(({ mesh }) => mesh !== undefined).map((node) => {
    const primitives = document.meshes[node.mesh].primitives.map((primitive) => {
      const material = document.materials[primitive.material];
      const pbr = material.pbrMetallicRoughness ?? {};
      return {
        attributes: Object.fromEntries(Object.entries(primitive.attributes).map(([name, index]) => [name, accessor(index)])),
        indices: primitive.indices === undefined ? null : accessor(primitive.indices),
        material: { name: material.name, baseColorFactor: pbr.baseColorFactor,
          roughnessFactor: pbr.roughnessFactor, metallicFactor: pbr.metallicFactor,
          baseColorTexture: pbr.baseColorTexture, packedRoughnessMetallic: pbr.metallicRoughnessTexture,
          normalTexture: material.normalTexture, emissiveTexture: material.emissiveTexture,
          emissiveFactor: material.emissiveFactor, emissiveStrength: material.extensions?.KHR_materials_emissive_strength },
      };
    });
    return [node.name, primitives];
  }));
  return { document, nodes };
}

const before = modelDetails(originalModel);
const after = modelDetails(model);
const scoped = ["AR2 WestSofa3", "AR2 WestTable3", "AR2 Lamp WestTable3", "WB1 | West lounge table service"];
assert.equal(before.document.nodes.length, after.document.nodes.length);
for (const [index, { mesh: beforeMesh, ...old }] of before.document.nodes.entries()) {
  const { mesh: afterMesh, ...candidate } = after.document.nodes[index];
  if (!scoped.includes(old.name)) assert.equal(afterMesh, beforeMesh, old.name);
  if (scoped.slice(0, 2).includes(old.name)) {
    const { wb1_refined_lightmap: refined, ...extras } = candidate.extras ?? {};
    assert.equal(refined, true, `${old.name} authored lightmap marker`);
    candidate.extras = extras;
  }
  assert.deepEqual(candidate, old, `Placement or authored ID changed: ${old.name}`);
}
const untouched = [...before.nodes].filter(([name]) => !scoped.includes(name));
for (const [name, geometry] of untouched) {
  const next = after.nodes.get(name);
  const signatures = (entries) => entries.map(({ attributes, indices, material }) => ({ attributes, indices, material: material.name }));
  assert.deepEqual(signatures(next), signatures(geometry), `Unscoped mesh or material changed: ${name}`);
}

const atlasPixels = (bytes) => sharp(bytes).removeAlpha().raw().toBuffer({ resolveWithObject: true });
const [prior, next] = await Promise.all([atlasPixels(originalLightmap), atlasPixels(lightmap)]);
assert.deepEqual(prior.info, next.info);
const channels = next.info.channels;
let changed = 0;
let brighter = 0;
let darker = 0;
for (let pixel = 0; pixel < next.data.length; pixel += channels) {
  const offsets = [0, 1, 2].map((channel) => next.data[pixel + channel] - prior.data[pixel + channel]);
  if (offsets.some(Boolean)) changed++;
  const luma = offsets[0] * 0.2126 + offsets[1] * 0.7152 + offsets[2] * 0.0722;
  brighter += Number(luma > 0);
  darker += Number(luma < 0);
}
const summarize = (nodes) => Object.fromEntries(scoped.map((name) => [name, nodes.get(name).map(({ attributes, material }) => ({
  uv0: Boolean(attributes.TEXCOORD_0), uv1: Boolean(attributes.TEXCOORD_1), material,
}))]));
const result = {
  baseline: { ref: priorRef, model: hash(originalModel), modelBytes: originalModel.length, atlas: hash(originalLightmap),
    receiverCount: originalBake.receiverNodes.length, pilot: summarize(before.nodes) },
  candidate: { model: hash(model), modelBytes: model.length, atlas: hash(lightmap),
    receiverCount: bake.receiverNodes.length, pilot: summarize(after.nodes) },
  untouchedMeshPayloads: untouched.length,
  atlasDifference: { width: next.info.width, height: next.info.height, changed, brighter, darker },
  addedReceivers: bake.receiverNodes.filter((name) => !originalBake.receiverNodes.includes(name)),
  preservedReplacedLights: bake.replacedLights,
};
await mkdir(dirname(report), { recursive: true });
await writeFile(report, JSON.stringify(result, null, 2) + "\n");
console.log(`Verified ${untouched.length} unchanged mesh payloads, ${changed} changed atlas pixels and ${result.addedReceivers.length} added receivers.`);
