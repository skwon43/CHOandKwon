import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { readFile } from "node:fs/promises";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import sharp from "sharp";

const directory = dirname(fileURLToPath(import.meta.url));
const evidence = join(directory, "evidence");
const references = join(directory, "references");
const loadJson = (path) => readFile(path, "utf8").then(JSON.parse);
const [reference, before, after, cameraBytes] = await Promise.all([
  loadJson(join(references, "manifest.json")),
  loadJson(join(evidence, "before", "capture.json")),
  loadJson(join(evidence, "after", "capture.json")),
  readFile(join(directory, "cameras.json")),
]);
const cameras = JSON.parse(cameraBytes);
const sha256 = (bytes) => createHash("sha256").update(bytes).digest("hex");
for (const item of [before, after]) {
  assert.equal(item.cameraConfigSha256, sha256(cameraBytes), "Camera definitions changed between captures.");
  assert.deepEqual(item.viewport, cameras.viewport);
  assert.deepEqual(item.stage, cameras.stage);
}
assert.equal(before.quality, after.quality);
assert.equal(before.gpu, after.gpu);

const tile = { width: 512, height: 288 };
const margin = 20;
const gutter = 14;
const titleHeight = 88;
const rowHeight = 334;
const width = margin * 2 + tile.width * 3 + gutter * 2;
const height = titleHeight + rowHeight * cameras.cameras.length + margin;
const columns = ["Reference", "Before", "After"];
const parts = [];
const labels = [];
const columnX = (column) => margin + column * (tile.width + gutter);

function addLabel(x, y, value, size, fill = "#f1ecdf") {
  assert.match(value, /^[ A-Za-z0-9(),./:-]+$/);
  labels.push(
    '<text x="' + x + '" y="' + y + '" font-family="Arial, sans-serif" font-size="' + size
      + '" fill="' + fill + '">' + value + "</text>",
  );
}

async function addTile(path, expectedHash, row, column) {
  const bytes = await readFile(path);
  assert.equal(sha256(bytes), expectedHash, path);
  const image = sharp(bytes);
  const imageSize = await image.metadata();
  assert.equal(imageSize.width, cameras.viewport.width);
  assert.equal(imageSize.height, cameras.viewport.height);
  parts.push({
    input: await image.resize(tile.width, tile.height).toBuffer(),
    left: columnX(column),
    top: titleHeight + rowHeight * row + 25,
  });
}

addLabel(margin, 35, "SUBLEVEL 01 / Fixed camera comparison", 26);
columns.forEach((label, column) => addLabel(columnX(column), 68, label, 16, "#cbb99b"));
await Promise.all(cameras.cameras.map(async (camera, row) => {
  const ref = reference.references.find(({ id }) => id === camera.id);
  const baseline = before.screenshots.find(({ id }) => id === camera.id);
  const candidate = after.screenshots.find(({ id }) => id === camera.id);
  assert.ok(ref && baseline && candidate, camera.id);
  for (const shot of [baseline, candidate]) {
    assert.deepEqual(shot.position, camera.position);
    assert.deepEqual(shot.target, camera.target);
    assert.equal(shot.fov, camera.fov);
  }
  addLabel(margin, titleHeight + row * rowHeight + 15, camera.id + " / " + camera.view, 15);
  await Promise.all([
    addTile(join(references, ref.file), ref.sha256, row, 0),
    addTile(join(evidence, "before", baseline.image), baseline.sha256, row, 1),
    addTile(join(evidence, "after", candidate.image), candidate.sha256, row, 2),
  ]);
}));
parts.push({
  input: Buffer.from(
    '<svg width="' + width + '" height="' + height + '" xmlns="http://www.w3.org/2000/svg">'
      + labels.join("") + "</svg>",
  ),
  left: 0,
  top: 0,
});
await sharp({ create: { width, height, channels: 3, background: "#111215" } })
  .composite(parts)
  .jpeg({ quality: 91, chromaSubsampling: "4:4:4" })
  .toFile(join(evidence, "reference-before-after.jpg"));
