import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { readFile, writeFile } from "node:fs/promises";
import { basename, join, resolve } from "node:path";
import { parseArgs } from "node:util";
import sharp from "sharp";

const { values } = parseArgs({ options: {
  source: { type: "string" }, baseline: { type: "string" }, public: { type: "string" },
} });
const source = resolve(values.source);
const baseline = resolve(values.baseline);
const destination = resolve(values.public);
const manifestPath = "world/art-03/manifest.json";
const hash = (bytes) => createHash("sha256").update(bytes).digest("hex");
const base = await readFile(join(baseline, manifestPath));
assert.equal(hash(base), "bb892e12071dd50e4812c156c63e1eb613f8d9b8aebf0101dc98c2bc9f51b4dd", "Gate F is based on 8cadd46.");
const manifest = JSON.parse(base);
const { model, plan, seatAnchors, stageControls, lightmap, lightmapManifest } = manifest.venue;
const { hdrLightmap, reflectionProbes } = manifest.renderFinish;
const protectedAssets = [plan, seatAnchors, stageControls, manifest.avatar.model, ...Object.values(reflectionProbes)];
for (const asset of protectedAssets) {
  assert.equal(hash(await readFile(join(destination, asset.url))), asset.sha256, asset.url);
}
const files = await Promise.all([model, lightmap, lightmapManifest, hdrLightmap].map(async (asset) => ({
  asset, bytes: await readFile(join(source, basename(asset.url))),
})));
const [modelFile, atlasFile, metadataFile] = files;
// Git stores this release metadata with LF on all platforms.
metadataFile.bytes = Buffer.from(metadataFile.bytes.toString("utf8").replaceAll("\r\n", "\n"));
const meta = JSON.parse(metadataFile.bytes);
assert.equal(meta.sourceSha256, hash(modelFile.bytes), "UV1 and baked lighting must share the same model.");
assert.deepEqual(meta.atlasSize, [1024, 2048]);
assert.equal(meta.gateF.retainedBaseAtlasHalf, "top");
const atlas = sharp(atlasFile.bytes);
const { width, height } = await atlas.metadata();
assert.deepEqual([width, height], meta.atlasSize);
const preserved = await atlas.extract({ left: 0, top: 0, width, height: height / 2 }).removeAlpha().raw().toBuffer();
const oldAtlas = await sharp(join(baseline, lightmap.url)).removeAlpha().raw().toBuffer();
assert.ok(preserved.equals(oldAtlas), "The approved atlas half must remain pixel-identical.");

const bytes = modelFile.bytes;
assert.equal(bytes.toString("ascii", 0, 4), "glTF");
const jsonSize = bytes.readUInt32LE(12);
const glb = JSON.parse(bytes.toString("utf8", 20, 20 + jsonSize));
const binary = bytes.subarray(28 + jsonSize);
const receivers = new Set(meta.receiverNodes);
const localLayer = new Set(meta.gateF.receiverNodes);
assert.equal(receivers.size, 98);
let primitives = 0;
for (const node of glb.nodes) {
  if (!receivers.delete(node.name)) continue;
  const rebaked = localLayer.delete(node.name);
  for (const { attributes } of glb.meshes[node.mesh].primitives) {
    const uv = glb.accessors[attributes.TEXCOORD_1];
    assert.equal(uv?.type, "VEC2", node.name);
    assert.equal(uv.componentType, 5126, node.name);
    const view = glb.bufferViews[uv.bufferView];
    const start = (view.byteOffset ?? 0) + (uv.byteOffset ?? 0);
    for (let vertex = 0; vertex < uv.count; vertex++) {
      const offset = start + vertex * (view.byteStride ?? 8);
      const u = binary.readFloatLE(offset);
      const v = binary.readFloatLE(offset + 4);
      assert.ok(u >= 0 && u <= 1 && (rebaked ? v >= .5 && v <= 1 : v >= 0 && v <= .5), `${node.name} UV1 ${u}, ${v}`);
    }
    primitives++;
  }
}
assert.deepEqual([...receivers, ...localLayer], []);
assert.equal(primitives, 237);

for (const { asset, bytes: data } of files) {
  await writeFile(join(destination, asset.url), data);
  Object.assign(asset, { bytes: data.length, sha256: hash(data) });
}
await writeFile(join(destination, manifestPath), JSON.stringify(manifest, null, 2) + "\n");
console.log(JSON.stringify({ receivers: meta.receiverNodes.length, primitives, width, height,
  model: model.sha256, lightmap: lightmap.sha256, destination }, null, 2));
