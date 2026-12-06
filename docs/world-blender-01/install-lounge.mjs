import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { createHash } from "node:crypto";
import { readFile, writeFile } from "node:fs/promises";
import { join, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const root = fileURLToPath(new URL("../../", import.meta.url));
const input = resolve(process.argv[2] ?? join(root, ".data/world-blender-01/gate-b"));
const output = join(root, "public");
const manifestPath = "world/art-03/manifest.json";
const baseline = "94053ca54c692f4dcf5c97dee9f41cd96df06b37";
const hash = (data) => createHash("sha256").update(data).digest("hex");
const manifest = JSON.parse(execFileSync("git", ["show", baseline + ":public/" + manifestPath], { cwd: root }));
const slots = [
  ["model", "underground_club_art_03.glb"],
  ["lightmap", "house-lightmap.png"],
  ["lightmapManifest", "house-bake.json"],
];
const staged = new Map(await Promise.all(slots.map(async ([slot, name]) => [slot, await readFile(join(input, name))])));
const metadata = JSON.parse(staged.get("lightmapManifest"));
assert.equal(metadata.sourceSha256, hash(staged.get("model")), "Bake must come from the proposed pilot model.");
const reference = JSON.parse(execFileSync("git", ["show", baseline + ":public" + manifest.venue.lightmapManifest.url], { cwd: root }));
for (const field of ["receiverNodes", "replacedLights", "atlasIntensity", "atlasSize", "primitiveCount"]) {
  assert.deepEqual(metadata[field], reference[field], "Pilot must preserve the existing atlas contract: " + field);
}
for (const slot of ["plan", "seatAnchors", "stageControls"]) {
  const entry = manifest.venue[slot];
  assert.equal(hash(await readFile(join(output, entry.url))), entry.sha256, slot);
}
for (const [slot, body] of staged) {
  const asset = manifest.venue[slot];
  await writeFile(join(output, asset.url), body);
  Object.assign(asset, { bytes: body.length, sha256: hash(body) });
}
await writeFile(join(output, manifestPath), JSON.stringify(manifest, null, 2) + "\n");
console.log(JSON.stringify(Object.fromEntries(slots.map(([slot]) => [slot, manifest.venue[slot]])), null, 2));
