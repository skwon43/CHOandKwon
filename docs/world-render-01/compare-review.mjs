import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { copyFile, mkdir, readFile, writeFile } from "node:fs/promises";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { parseArgs } from "node:util";
import sharp from "sharp";

const here = dirname(fileURLToPath(import.meta.url));
const root = resolve(here, "../..");
const { values } = parseArgs({ options: {
  input: { type: "string", default: join(root, ".data/world-render-01") },
  cycles: { type: "string" },
  "authored-glb": { type: "string" },
  "runtime-glb": { type: "string" },
  output: { type: "string", default: join(here, "evidence") },
} });
assert.ok(values.cycles, "Point --cycles at the improved offline camera renders.");
const input = resolve(values.input);
const cyclesDir = resolve(values.cycles);
const output = resolve(values.output);
const referenceDir = join(root, "docs/world-visual-01/references");
const dirs = [join(input, "baseline/captures"), join(input, "pilot/captures"), join(input, "candidate/captures")];
const hash = (bytes) => createHash("sha256").update(bytes).digest("hex");
const json = (path) => readFile(path, "utf8").then(JSON.parse);
const loadOptional = (path) => json(path).catch((error) => {
  if (error.code !== "ENOENT") throw error;
  return null;
});
const imageAt = (folder, image) => ({ path: join(folder, image.image), sha256: image.sha256 });
const reference = await json(join(referenceDir, "manifest.json"));
const start = await json(join(dirs[0], "provenance.json"));
assert.equal(start.baselineCommit, "e55979cbd964f984ea88351c64fc2b56ee274be0");
assert.equal(start.manifestSha256, "e9bf7d1c6a440a592842b8ebbc3ebab59f899af392113b8270cf909c3fe1183f");

const all = await Promise.all(dirs.map(async (dir) => {
  const capture = await json(join(dir, "capture.json"));
  const seat = await loadOptional(join(dir, "west-sofa-seat.json"));
  assert.equal(capture.quality, "high");
  assert.equal(capture.environmentScale, 0.8);
  assert.deepEqual(capture.shaderErrors, []);
  assert.deepEqual(capture.stage, { preset: "STANDBY", pattern: "Energy Flow", sampleSeconds: 3.2 });
  assert.deepEqual(capture.viewport, { width: 1536, height: 864 });
  for (const item of capture.screenshots) {
    assert.deepEqual(item.stageElapsedSeconds, [3.2, 3.2], item.id);
    assert.deepEqual(item.buffer, [1536, 864], item.id);
    assert.ok(Math.abs(item.roomEnvironmentIntensity - 0.1792) < 0.00001, item.id);
  }
  if (seat) {
    assert.equal(seat.seatId, "WestSofa3-01");
    assert.deepEqual(seat.serverPhases, ["sitting", "seated", "standing", "released"]);
    assert.equal(seat.capture.stageElapsedSeconds, 3.2);
    assert.equal(seat.capture.seatedPov.stageElapsedSeconds, 3.2);
  }
  return { capture, seat, dir, still: new Map(capture.screenshots.map((item) => [item.id, item])) };
}));
const [base, pilot, final] = all;
assert.equal(base.capture.verifiedManifestSha256, start.manifestSha256);
assert.notEqual(pilot.capture.verifiedManifestSha256, start.manifestSha256);
assert.notEqual(final.capture.verifiedManifestSha256, pilot.capture.verifiedManifestSha256);

function assets(build) {
  return new Map(build.capture.verifiedAssets.map((item) => [item.url, item.sha256]));
}
const sharedPaths = ["/world/art-03/club_plan.json", "/world/art-03/seat-anchors.json",
  "/world/art-03/stage-controls.json", "/world/b03.glb"];
const shared = Object.fromEntries(sharedPaths.map((url) => {
  const expected = assets(base).get(url);
  assert.ok(expected, url);
  for (const build of [pilot, final]) assert.equal(assets(build).get(url), expected, url);
  return [url, expected];
}));
const modelUrl = "/world/underground_club_art_03.glb";
const baseAssets = assets(base);
const pilotAssets = assets(pilot);
assert.deepEqual([...pilotAssets.keys()], [...baseAssets.keys()]);
assert.deepEqual([...pilotAssets.keys()].filter((url) => pilotAssets.get(url) !== baseAssets.get(url)), [modelUrl]);
for (const build of [pilot, final]) {
  assert.equal(build.capture.cameraConfigSha256, base.capture.cameraConfigSha256);
  assert.equal(build.capture.extraCameraConfigSha256, base.capture.extraCameraConfigSha256);
  for (const [id, item] of base.still) {
    const compare = build.still.get(id);
    assert.ok(compare, id);
    for (const key of ["position", "target", "fov"]) assert.deepEqual(compare[key], item[key], id);
  }
}

const cycles = await json(join(cyclesDir, "review-scene.json"));
assert.equal(cycles.engine, "CYCLES");
assert.deepEqual(cycles.canonicalCameras, reference.references.map(({ id }) => id));

async function readGlb(path, expected) {
  const file = await readFile(path);
  assert.equal(hash(file), expected, path);
  assert.equal(file.readUInt32LE(0), 0x46546c67);
  const jsonLength = file.readUInt32LE(12);
  return { model: JSON.parse(file.toString("utf8", 20, 20 + jsonLength)), binary: file.subarray(28 + jsonLength) };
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

const runtimeSha256 = assets(final).get(modelUrl);
const authored = await readGlb(values["authored-glb"] ?? join(input, "candidate/authored.glb"), cycles.modelSha256);
const runtime = await readGlb(values["runtime-glb"] ?? join(input, "candidate/underground_club_art_03.glb"), runtimeSha256);
assert.equal(authored.model.nodes.length, runtime.model.nodes.length);
for (const [index, node] of authored.model.nodes.entries()) {
  const live = runtime.model.nodes[index];
  for (const field of ["name", "children", "translation", "rotation", "scale", "matrix"]) {
    assert.deepEqual(node[field], live[field], node.name + " " + field);
  }
  assert.equal(positionDigest(authored, node), positionDigest(runtime, live), node.name + " mesh positions");
}
const offline = new Map(Object.entries(cycles.views).map(([id, { file, sha256, camera }]) => {
  assert.equal(file, id + ".png");
  if (base.still.has(id)) for (const key of ["position", "target", "fov"]) assert.deepEqual(camera[key], base.still.get(id)[key], id);
  return [id, { image: file, sha256 }];
}));

const tile = { width: 420, height: 236 };
const space = 12;
const edge = 16;
const background = "#121416";
sharp.concurrency(1);
await mkdir(output, { recursive: true });
await copyFile(join(cyclesDir, "review-scene.json"), join(output, "cycles-review.json"));

function caption(x, y, label, size, weight = 400) {
  const safe = label.replaceAll("&", "&amp;").replaceAll("<", "&lt;");
  return `<text x="${x}" y="${y}" font-family="Arial,sans-serif" font-size="${size}" font-weight="${weight}" fill="#f1eee7">${safe}</text>`;
}

async function sheet(file, title, subtitle, columns, rows) {
  const width = edge * 2 + columns.length * tile.width + (columns.length - 1) * space;
  const labels = [caption(edge, 29, title, 24, 700), caption(edge, 52, subtitle, 13)];
  const composites = [];
  const left = (column) => edge + column * (tile.width + space);
  columns.forEach((heading, index) => labels.push(caption(left(index), 78, heading, 14, 700)));
  let top = 96;
  for (const { label, images } of rows) {
    labels.push(caption(edge, top + 13, label, 14, 700));
    top += 21;
    for (const [index, image] of images.entries()) {
      const bytes = await readFile(image.path);
      assert.equal(hash(bytes), image.sha256, image.path);
      const fitted = await sharp(bytes).resize({ ...tile, fit: "contain", background }).toBuffer();
      composites.push({ input: fitted, left: left(index), top });
    }
    top += tile.height + 14;
  }
  const svg = Buffer.from(`<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${top}">${labels.join("")}</svg>`);
  composites.push({ input: svg, left: 0, top: 0 });
  await sharp({ create: { width, height: top, channels: 3, background } }).composite(composites)
    .jpeg({ quality: 91, chromaSubsampling: "4:4:4" }).toFile(join(output, file));
  console.log(file);
}

async function measureLuma(image, region) {
  const bytes = await readFile(image.path);
  assert.equal(hash(bytes), image.sha256);
  const pixels = await sharp(bytes).extract(region).removeAlpha().toColourspace("srgb").raw().toBuffer();
  const histogram = new Array(256).fill(0);
  for (let i = 0; i < pixels.length; i += 3) {
    const value = Math.round(pixels[i] * 0.2126 + pixels[i + 1] * 0.7152 + pixels[i + 2] * 0.0722);
    histogram[value]++;
  }
  const count = pixels.length / 3;
  const quantile = (fraction) => {
    let sum = 0;
    return histogram.findIndex((value) => (sum += value) >= count * fraction);
  };
  return { sRgbLumaP50: quantile(0.5), sRgbLumaP90: quantile(0.9),
    fractionAtOrBelow10: histogram.slice(0, 11).reduce((sum, value) => sum + value, 0) / count };
}

const view = (build, id) => imageAt(build.dir, build.still.get(id));
const sameView = (builds, id) => ({ label: id + " / " + base.still.get(id).view, images: builds.map((build) => view(build, id)) });
const constraints = "Matched cameras / authenticated HIGH web / B 80%, STANDBY, frozen at 3.2 s";
await sheet("eight-views.jpg", "SUBLEVEL 01 / Eight fixed views", constraints,
  ["Figma master", "e55979c /venue", "Improved Cycles / static AgX", "Improved Three.js /venue"],
  reference.references.map(({ id, file, sha256 }) => ({ label: id + " / " + base.still.get(id).view,
    images: [imageAt(referenceDir, { image: file, sha256 }), view(base, id), imageAt(cyclesDir, offline.get(id)), view(final, id)],
  })));

const detailIds = ["Lounge-Cushions", "Lounge-Table", "Bar-Detail", "Ceiling-Fixture", "Floor-Highlights"];
const detailCaptions = { "Bar-Detail": "Bar cabinet and lighting", "Ceiling-Fixture": "Ceiling lighting and truss" };
const seatRows = base.seat && final.seat ? [
  { label: "WestSofa3-01 / native Web seat, Cycles fit pose", images: [imageAt(base.dir, base.seat.capture),
    imageAt(cyclesDir, offline.get("Lounge-Seated")), imageAt(final.dir, final.seat.capture)] },
  { label: "WestSofa3-01 / seated eye lens", images: [imageAt(base.dir, base.seat.capture.seatedPov),
    imageAt(cyclesDir, offline.get("REF-06")), imageAt(final.dir, final.seat.capture.seatedPov)] },
] : [];
await sheet("region-details.jpg", "SUBLEVEL 01 / Material and seating details",
  constraints + (seatRows.length ? " / native WestSofa3-01" : " / paired native seat proof unavailable"),
  ["e55979c /venue", "Improved Cycles / static AgX", "Improved Three.js /venue"], [...detailIds.map((id) => ({
    label: id + " / " + (detailCaptions[id] ?? base.still.get(id).view),
    images: [view(base, id), imageAt(cyclesDir, offline.get(id)), view(final, id)],
  })), ...seatRows]);

const abcSeats = all.every(({ seat }) => seat) ? [
  { label: "WestSofa3-01 / matching authenticated seated pose", images: all.map(({ dir, seat }) => imageAt(dir, seat.capture)) },
] : [];
await sheet("model-gi-abc.jpg", "SUBLEVEL 01 / Model and indirect light A/B/C", constraints,
  ["A / e55979c", "B / West Sofa pilot, prior rendering", "C / Full candidate"],
  [...["REF-04", "REF-06", "Lounge-Cushions", "Lounge-Table", "Floor-Highlights"].map((id) => sameView(all, id)), ...abcSeats]);

const proofs = await loadOptional(join(final.dir, "world-render-variants.json"));
if (proofs) {
  assert.equal(proofs.verifiedManifestSha256, final.capture.verifiedManifestSha256);
  const pictures = new Map(proofs.screenshots.map((item) => [item.image, item]));
  const kinds = ["full", "no-probes", "no-floor", "no-led-floor", "no-reflections"];
  const layerRow = (id) => ({ label: id, images: kinds.map((kind) => imageAt(final.dir, pictures.get(kind + "-" + id + ".png"))) });
  await sheet("reflection-variants.jpg", "SUBLEVEL 01 / Independent reflection controls",
    "Same C build, HIGH and B 80% / exact Energy Flow 3.2 s / LIVE stage and STANDBY lounge",
    ["Full candidate", "All zone probes off", "Floor-zone probe off", "LED floor pass off", "Probes and LED floor off"],
    ["REF-02", "REF-07", "Lounge-Cushions", "Lounge-Table", "Floor-Highlights"].map(layerRow));
  if (proofs.hdrArtifact && proofs.supported.hdr) {
    const kinds = ["png-preview", "exr-preview", "raw-lightmap"];
    await sheet("lightmap-variants.jpg", "SUBLEVEL 01 / Runtime lightmap formats",
      "Same C GLB and UV1 / actual loader confirmed the atlas format / B 80%",
      ["LDR PNG fallback", "HDR EXR", "Raw lightmap isolation"],
      ["REF-04", "Lounge-Cushions", "Lounge-Table"].map((id) => ({ label: id,
        images: kinds.map((kind) => imageAt(final.dir, pictures.get(kind + "-" + id + ".png"))),
      })));
  }
  await copyFile(join(final.dir, "world-render-variants.json"), join(output, "world-render-variants.json"));

  const earlyDir = join(input, "candidate/pre-adjustment");
  const early = await loadOptional(join(earlyDir, "world-render-variants.json"));
  if (early) {
    assert.equal(early.verifiedManifestSha256, proofs.verifiedManifestSha256);
    const earlier = new Map(early.screenshots.map((item) => [item.image, item]));
    const ids = ["full-Lounge-Table.png", "no-probes-Lounge-Table.png"];
    const current = pictures.get(ids[0]);
    const sources = [view(base, "Lounge-Table"), ...ids.map((id) => imageAt(earlyDir, earlier.get(id))), imageAt(final.dir, current)];
    await sheet("probe-calibration.jpg", "SUBLEVEL 01 / Resolving ambient loss in the lounge",
      "Same C geometry and lightmap before and after calibration / matched Lounge-Table, STANDBY at 3.2 s",
      ["A / e55979c", "Initial C probe override", "Initial C probes off", "Final C mixed probe"],
      [{ label: "Brass lamp, black stone, and leather need an ambient base", images: sources }]);
    const region = { left: 1100, top: 300, width: 335, height: 135 };
    const readings = await Promise.all(sources.map((item) => measureLuma(item, region)));
    const cushionRegion = { left: 360, top: 400, width: 550, height: 250 };
    const initialStill = await json(join(earlyDir, "capture.json"));
    const cushionId = "Lounge-Cushions";
    const cushions = await Promise.all([view(base, cushionId), view(pilot, cushionId),
      imageAt(earlyDir, initialStill.screenshots.find(({ id }) => id === cushionId)), view(final, cushionId)]
      .map((item) => measureLuma(item, cushionRegion)));
    await writeFile(join(output, "probe-calibration.json"), JSON.stringify({
      table: { region, a: readings[0], initialCProbe: readings[1], initialCProbeOff: readings[2], finalCProbe: readings[3] },
      cushions: { region: cushionRegion, a: cushions[0], b: cushions[1], initialC: cushions[2], finalC: cushions[3] },
      candidateManifestSha256: proofs.verifiedManifestSha256,
    }, null, 2) + "\n");
  }
}

for (const [index, label] of ["a", "b", "c"].entries()) {
  const { dir, seat } = all[index];
  await copyFile(join(dir, "capture.json"), join(output, label + "-capture.json"));
  if (seat) await copyFile(join(dir, "west-sofa-seat.json"), join(output, label + "-west-sofa-seat.json"));
}
for (const name of ["stage-motion", "seated-motion"]) {
  const motion = await loadOptional(join(final.dir, name + ".json"));
  if (!motion) continue;
  assert.equal(motion.image, name + ".webm");
  assert.equal(hash(await readFile(join(final.dir, motion.image))), motion.sha256);
  await copyFile(join(final.dir, name + ".json"), join(output, name + ".json"));
  await copyFile(join(final.dir, motion.image), join(output, motion.image));
}
for (const [source, name] of [
  ["baseline/performance-core.json", "performance-a.json"],
  ["candidate/performance-core.json", "performance-c.json"],
  ["candidate/functional/functional.json", "functional-c.json"],
]) {
  await copyFile(join(input, source), join(output, name)).catch((error) => {
    if (error.code !== "ENOENT") throw error;
  });
}
await writeFile(join(output, "comparison-contract.json"), JSON.stringify({
  baselineCommit: start.baselineCommit, manifestSha256: all.map(({ capture }) => capture.verifiedManifestSha256),
  sharedAssetHashes: shared, assets: all.map(({ capture }) => capture.verifiedAssets),
  pilotChangedAsset: modelUrl,
  offlineModel: cycles.modelSha256, runtimeModel: runtimeSha256,
  matchedHierarchyTransformsAndMeshPositions: runtime.model.nodes.length, matchedNativeSeatingAcrossAll: abcSeats.length > 0,
}, null, 2) + "\n");
