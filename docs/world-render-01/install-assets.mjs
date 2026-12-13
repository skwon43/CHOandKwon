import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { readFile, writeFile } from "node:fs/promises";
import { basename, join, resolve } from "node:path";
import { parseArgs } from "node:util";

const { values } = parseArgs({ options: {
  source: { type: "string" }, probes: { type: "string" }, public: { type: "string" },
  baseline: { type: "string" }, pilot: { type: "boolean" },
} });
const source = resolve(values.source);
const destination = resolve(values.public);
const manifestPath = "world/art-03/manifest.json";
const hash = (data) => createHash("sha256").update(data).digest("hex");
const base = await readFile(join(resolve(values.baseline), manifestPath));
assert.equal(hash(base), "e9bf7d1c6a440a592842b8ebbc3ebab59f899af392113b8270cf909c3fe1183f");
const manifest = JSON.parse(base);
const zones = ["stage", "hall", "lounge", "bar"];
const incoming = new Map();

function register(asset, bytes) {
  incoming.set(asset.url, bytes);
  Object.assign(asset, { bytes: bytes.length, sha256: hash(bytes) });
  return asset;
}

function decodeGlb(data) {
  assert.equal(data.toString("ascii", 0, 4), "glTF");
  return JSON.parse(data.toString("utf8", 20, 20 + data.readUInt32LE(12)));
}

const model = manifest.venue.model;
register(model, await readFile(join(source, basename(model.url))));
const glb = decodeGlb(incoming.get(model.url));
const slots = [manifest.venue.plan, manifest.venue.seatAnchors, manifest.venue.stageControls, manifest.avatar.model];
for (const asset of slots) assert.equal(hash(await readFile(join(destination, asset.url))), asset.sha256, asset.url);
const metadataEntry = manifest.venue.lightmapManifest;
const meta = values.pilot ? JSON.parse(await readFile(join(destination, metadataEntry.url)))
  : JSON.parse(await readFile(join(source, basename(metadataEntry.url))));

if (values.pilot) {
  const oldNode = glb.nodes.find(({ name }) => name === "AR2 WestSofa3");
  assert.equal(oldNode.extras.wb1_refined_lightmap, true);
} else {
  assert.equal(meta.sourceSha256, model.sha256, "A bake and its UV1 must come from the same GLB.");
  assert.equal(meta.finish, "sublevel-cycles-zones");
  const ldr = manifest.venue.lightmap;
  register(ldr, await readFile(join(source, basename(ldr.url))));
  const hdr = register({ url: `/world/${meta.hdrAtlas}` }, await readFile(join(source, basename(meta.hdrAtlas))));
  const reflectionProbes = {};
  for (const zone of zones) {
    const file = `probe-${zone}.png`;
    reflectionProbes[zone] = register({ url: `/world/art-03/${file}` }, await readFile(join(resolve(values.probes), file)));
  }
  meta.probes = Object.fromEntries(zones.map((zone) => [zone, reflectionProbes[zone].url]));
  manifest.renderFinish = { hdrLightmap: hdr, reflectionProbes };
  register(metadataEntry, Buffer.from(JSON.stringify(meta, null, 2) + "\n"));
}
const receivers = new Set(meta.receiverNodes);
for (const node of glb.nodes) {
  if (!receivers.delete(node.name)) continue;
  const primitives = glb.meshes[node.mesh].primitives;
  assert.ok(primitives.length && primitives.every(({ attributes }) => Number.isInteger(attributes.TEXCOORD_1)), node.name);
}
assert.equal(receivers.size, 0, [...receivers].join(", "));
for (const [url, bytes] of incoming) await writeFile(join(destination, url), bytes);
await writeFile(join(destination, manifestPath), JSON.stringify(manifest, null, 2) + "\n");
console.log(JSON.stringify({ model: model.sha256, receivers: meta.receiverNodes.length, public: destination }, null, 2));
