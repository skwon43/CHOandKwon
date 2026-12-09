import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { createHash } from "node:crypto";
import { copyFile, mkdir, readFile, writeFile } from "node:fs/promises";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { parseArgs } from "node:util";

const workspace = resolve(dirname(fileURLToPath(import.meta.url)), "../..");
const baseCommit = "e55979cbd964f984ea88351c64fc2b56ee274be0";
const { values } = parseArgs({ options: {
  source: { type: "string", default: join(workspace, ".data/world-blender-01/finishing/after") },
  output: { type: "string", default: join(workspace, ".data/world-render-01/baseline/captures") },
} });
const source = resolve(values.source);
const output = resolve(values.output);
const hash = (bytes) => createHash("sha256").update(bytes).digest("hex");
const json = (name) => readFile(join(source, name), "utf8").then(JSON.parse);
const manifest = execFileSync("git", ["show", `${baseCommit}:public/world/art-03/manifest.json`], { cwd: workspace });
const manifestSha256 = hash(manifest);
const capture = await json("capture.json");
const seat = await json("west-sofa-seat.json");
const diagnostics = await json("finish-diagnostics.json");
assert.equal(capture.verifiedManifestSha256, manifestSha256);
assert.equal(diagnostics.verifiedManifestSha256, manifestSha256);
assert.equal(capture.quality, "high");
assert.equal(capture.environmentScale, 0.8);
assert.deepEqual(capture.shaderErrors, []);
assert.deepEqual(capture.viewport, { width: 1536, height: 864 });
assert.deepEqual(capture.stage, { preset: "STANDBY", pattern: "Energy Flow", sampleSeconds: 3.2 });
assert.deepEqual(seat.serverPhases, ["sitting", "seated", "standing", "released"]);
assert.equal(seat.seatId, "WestSofa3-01");
assert.ok(capture.screenshots.length >= 13);
for (const shot of capture.screenshots) assert.deepEqual(shot.stageElapsedSeconds, [3.2, 3.2]);

await mkdir(output, { recursive: true });
await writeFile(join(output, "manifest.json"), manifest);
for (const name of ["capture.json", "west-sofa-seat.json", "finish-diagnostics.json"]) {
  await copyFile(join(source, name), join(output, name));
}
for (const shot of [...capture.screenshots, seat.capture, seat.capture.seatedPov, ...diagnostics.screenshots]) {
  assert.match(shot.image, /^[a-z0-9_.-]+\.png$/i);
  const image = await readFile(join(source, shot.image));
  assert.equal(hash(image), shot.sha256, shot.image);
  await writeFile(join(output, shot.image), image);
}
await writeFile(join(output, "provenance.json"), JSON.stringify({
  baselineCommit: baseCommit, manifestSha256, source: ".data/world-blender-01/finishing/after",
  productionPort: 3110, note: "Prior 3110 final production captures, verified against the pinned ART-03 asset and capture hashes.",
}, null, 2) + "\n");
console.log("Verified A archive " + baseCommit + " at " + output);
