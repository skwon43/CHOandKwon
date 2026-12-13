import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { mkdir, readFile, writeFile } from "node:fs/promises";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { parseArgs } from "node:util";
import sharp from "sharp";

const directory = dirname(fileURLToPath(import.meta.url));
const root = resolve(directory, "../..");
const { values } = parseArgs({
  options: {
    input: { type: "string", default: join(root, ".data/world-blender-01/refine") },
    output: { type: "string", default: join(directory, "evidence/refine") },
    "cycles-lounge": { type: "string" },
    only: { type: "string", default: "all" },
    partial: { type: "boolean" },
  },
});
assert.ok(["all", "lounge", "diagnostics"].includes(values.only));
const input = resolve(values.input);
const output = resolve(values.output);
const before = join(input, "before");
const after = join(input, "after");
const cycles = resolve(values["cycles-lounge"] ?? join(input, "blender"));
const cyclesLighting = join(input, "cycles-lighting");
const archiveDebug = join(input, "before-lightmap");
const beforeDj = await read(join(before, "refine-dj.json")) ? before : join(input, "before-live");
const hashes = new Map();
const verifiedShots = new Map();
const sha256 = (bytes) => createHash("sha256").update(bytes).digest("hex");
const background = "#111315";
const margin = 19;
const gutter = 14;
const tileWidth = 460;
const tileHeight = 259;
sharp.concurrency(1);

async function read(path) {
  try {
    return await readFile(path);
  } catch (error) {
    if (error.code !== "ENOENT") throw error;
    return null;
  }
}

async function json(path) {
  const data = await read(path);
  return data ? JSON.parse(data) : null;
}

function index(folder, shots) {
  for (const shot of shots) {
    const path = join(folder, shot.image ?? shot.file);
    verifiedShots.set(path, shot);
    if (shot.sha256) hashes.set(path, shot.sha256);
  }
}

for (const folder of new Set([before, after, archiveDebug, beforeDj])) {
  for (const file of ["capture.json", "refine-full.json", "refine-dj.json", "refine-lightmap.json"]) {
    const metadata = await json(join(folder, file));
    if (metadata) index(folder, metadata.screenshots);
  }
  const seat = await json(join(folder, "west-sofa-seat.json"));
  if (seat) {
    assert.equal(seat.seatId, "WestSofa3-01");
    assert.deepEqual(seat.serverPhases, ["sitting", "seated", "standing", "released"]);
    index(folder, [seat.capture]);
    if (seat.capture.seatedPov) index(folder, [seat.capture.seatedPov]);
  }
}
const lighting = await json(join(cyclesLighting, "lighting.json"));
if (lighting) index(cyclesLighting, lighting.candidates.flatMap(({ renders }) => renders));

const cameraFile = await readFile(join(directory, "refine-cameras.json"));
const cameras = JSON.parse(cameraFile).cameras;
const baseline = await json(join(before, "capture.json"));
const candidate = await json(join(after, "capture.json"));
for (const report of [baseline, candidate].filter(Boolean)) {
  assert.equal(report.extraCameraConfigSha256, sha256(cameraFile));
  assert.equal(report.stage.preset, "STANDBY");
  assert.equal(report.quality, "high");
  if (!values.partial) assert.equal(report.environmentScale, 0.8);
}
if (baseline && candidate) {
  assert.deepEqual(baseline.viewport, candidate.viewport);
  assert.deepEqual(baseline.stage, candidate.stage);
  for (const camera of cameras) {
    const images = [before, after].map((folder) => verifiedShots.get(join(folder, camera.id + ".png")));
    if (images.some((item) => !item)) continue;
    for (const shot of images) {
      for (const key of ["position", "target", "fov"]) assert.deepEqual(shot[key], camera[key]);
      if (!values.partial) assert.equal(shot.environmentScale, 0.8);
    }
    if (!values.partial) {
      assert.ok(Number.isFinite(images[0].roomEnvironmentIntensity));
      assert.ok(Math.abs(images[0].roomEnvironmentIntensity - images[1].roomEnvironmentIntensity) < .0001,
        camera.id + " was captured at different effective environments.");
    }
  }
}

function text(x, y, value, size, attributes = "") {
  const label = value.replaceAll("&", "&amp;").replaceAll("<", "&lt;").replaceAll(">", "&gt;");
  return '<text x="' + x + '" y="' + y + '" font-family="Arial, sans-serif" fill="#f3ebd9" font-size="'
    + size + '" ' + attributes + ">" + label + "</text>";
}

async function verifiedImage(path) {
  const bytes = await read(path);
  if (!bytes) return null;
  const hash = hashes.get(path);
  if (hash) assert.equal(sha256(bytes), hash, path);
  return bytes;
}

async function sheet(filename, title, caption, sections) {
  const columns = Math.max(...sections.map((section) => section.headings.length));
  const width = 2 * margin + columns * tileWidth + (columns - 1) * gutter;
  const labels = [text(margin, 30, title, 25, 'font-weight="700"'), text(margin, 55, caption, 15)];
  const parts = [];
  let top = 68;
  let used = 0;
  const pending = [];
  for (const { headings, rows } of sections) {
    headings.forEach((heading, column) => labels.push(text(margin + column * (tileWidth + gutter), top + 18, heading, 15)));
    top += 34;
    for (const { name, sources } of rows) {
      labels.push(text(margin, top + 15, name, 15, 'font-weight="700"'));
      top += 23;
      for (const [column, path] of sources.entries()) {
        const left = margin + column * (tileWidth + gutter);
        const bytes = await verifiedImage(path);
        if (!bytes) {
          pending.push(path);
          labels.push('<rect x="' + left + '" y="' + top + '" width="' + tileWidth + '" height="' + tileHeight + '" fill="#242628"/>');
          labels.push(text(left + 15, top + 35, "Capture pending", 15));
          continue;
        }
        const render = sharp(bytes);
        const source = await render.metadata();
        assert.ok(Math.abs(source.width / source.height - 16 / 9) < .015, "Unexpected aspect ratio: " + path);
        const image = await render.resize({ width: tileWidth, height: tileHeight, fit: "contain", background }).toBuffer();
        parts.push({ input: image, left, top });
        used += 1;
      }
      top += tileHeight + 17;
    }
  }
  if (pending.length && !values.partial) throw new Error("Missing images for " + title + ":\n" + pending.join("\n"));
  if (!used) return;
  const height = top + margin;
  parts.push({
    input: Buffer.from('<svg xmlns="http://www.w3.org/2000/svg" width="' + width + '" height="' + height + '">'
      + labels.join("") + "</svg>"),
    left: 0, top: 0,
  });
  await sharp({ create: { width, height, channels: 3, background } }).composite(parts)
    .jpeg({ quality: 91, chromaSubsampling: "4:4:4" }).toFile(join(output, filename));
  console.log(filename + " | " + used + " sources | " + pending.length + " pending");
}

const png = (folder, id) => join(folder, id + ".png");
const view = (name, filename, folders) => ({ name, sources: folders.map((folder) => png(folder, filename)) });
const djAblations = [
  ["DJ-Live", "All enabled"],
  ["DJ-Live-NoReflection", "LED floor reflection off"],
  ["DJ-Live-NoPhysicalSpots", "Physical spots off"],
  ["DJ-Live-NoProjectedPools", "Projected pools off"],
  ["DJ-Live-NoStageSpotsOrPools", "Spots and pools off"],
  ["DJ-Live-NoReflectionSpotsOrPools", "Reflection, spots and pools off"],
  ["DJ-Live-NoShafts", "Volumetric shafts off"],
];
const variants = [["B", "80"], ["B-C", "72.5"], ["C", "65"]];
const envViews = [["Refine-Hall", "Central hall"], ["Lounge-Wide", "West lounge"]];
const archivedLive = join(beforeDj, "DJ-Live.png");
const capturedLive = join(after, "DJ-Live.png");
const sourceClipRegion = { left: .29, top: .52, width: .42, height: .20, rgbMin: 245 };

async function djFloorPixels(path) {
  const safe = await verifiedImage(path);
  if (!safe) return null;
  const source = sharp(safe);
  const { width, height } = await source.metadata();
  const region = {
    left: Math.round(width * sourceClipRegion.left), top: Math.round(height * sourceClipRegion.top),
    width: Math.round(width * sourceClipRegion.width), height: Math.round(height * sourceClipRegion.height),
  };
  const pixels = await source.extract(region).removeAlpha().toColourspace("srgb").raw().toBuffer();
  let count = 0;
  for (let index = 0; index < pixels.length; index += 3) {
    if (pixels[index] >= sourceClipRegion.rgbMin && pixels[index + 1] >= sourceClipRegion.rgbMin
      && pixels[index + 2] >= sourceClipRegion.rgbMin) count += 1;
  }
  return { pixels: pixels.length / 3, nearWhitePixels: count, percent: 100 * count / (pixels.length / 3) };
}

await mkdir(output, { recursive: true });
if (values.only !== "diagnostics") {
  await sheet("refine-lounge-comparison.jpg", "SUBLEVEL 01 / West lounge refinement",
    "Matched lounge and hall cameras / B 80% environment / authenticated STANDBY /venue", [
      { headings: ["Baseline /venue", "Blender Cycles", "Candidate /venue"],
        rows: cameras.map(({ id, view: label }) => view(id + " / " + label, id, [before, cycles, after])) },
    ]);
  const seatedPov = [before, after].map((folder) => png(folder, "Lounge-Seated-POV"));
  if (seatedPov.every((image) => hashes.has(image))) {
    const sources = [seatedPov[0], png(cycles, "Lounge-Seated-POV"), seatedPov[1]];
    await sheet("refine-seated-pov.jpg", "SUBLEVEL 01 / Seated first-person view",
      "Same REF-06 lens while the authenticated user occupies WestSofa3-01", [
        { headings: ["Baseline /venue", "Blender Cycles", "Candidate /venue"],
          rows: [{ name: "Lounge-Seated-POV", sources }] },
      ]);
  }
}

if (values.only !== "lounge") {
  const standbyBefore = await read(png(beforeDj, "DJ-Standby")) ? beforeDj : before;
  await sheet("refine-dj-comparison.jpg", "SUBLEVEL 01 / DJ-booth highlight review",
    "Authenticated /venue / REF-07 / B 80% / Energy Flow / baseline sampled, candidate frozen at 3.2 s", [
      { headings: ["Baseline /venue", "Candidate /venue"],
        rows: [
          { name: "STANDBY", sources: [png(standbyBefore, standbyBefore === before ? "REF-07" : "DJ-Standby"), png(after, "DJ-Standby")] },
          { name: "LIVE", sources: [archivedLive, capturedLive] },
        ] },
      ...[djAblations.slice(0, 3), djAblations.slice(3, 6), djAblations.slice(6)].map((group) => ({
        headings: group.map(([, label]) => label),
        rows: [{ name: "Candidate LIVE / controlled lighting factors", sources: group.map(([id]) => png(after, id)) }],
      })),
    ]);
  const pixels = {};
  for (const [label, path] of [
    ["baseline-live", archivedLive], ["candidate-live", capturedLive],
    ["baseline-reflection-off", png(beforeDj, "DJ-Live-NoReflection")],
    ["baseline-spots-and-pools-off", png(beforeDj, "DJ-Live-NoStageSpotsOrPools")],
    ["baseline-reflection-spots-and-pools-off", png(beforeDj, "DJ-Live-NoReflectionSpotsOrPools")],
    ...djAblations.slice(1).map(([id]) => [id, png(after, id)]),
  ]) {
    const stats = await djFloorPixels(path);
    if (stats) pixels[label] = stats;
  }
  if (Object.keys(pixels).length) {
    await writeFile(join(output, "refine-dj-pixels.json"), JSON.stringify({ sourceClipRegion, pixels }, null, 2) + "\n");
  }

  await sheet("refine-environment-comparison.jpg", "SUBLEVEL 01 / Environment levels",
    "Only the environment factor varies within each renderer; Blender and web use separate lighting pipelines", [
      { headings: variants.map(([, percent]) => "Cycles / " + percent + "%"),
        rows: envViews.map(([id, title]) => ({
          name: id + " / " + title,
          sources: variants.map(([key]) => png(cyclesLighting, key + "-" + id)),
        })) },
      { headings: variants.map(([, percent]) => "Web / " + percent + "%"),
        rows: envViews.map(([id, title]) => ({
          name: id + " / " + title,
          sources: variants.map(([, percent]) => png(after, "Env-" + percent + "-" + id)),
        })) },
    ]);

  await sheet("refine-lightmap-comparison.jpg", "SUBLEVEL 01 / UV1 lightmap verification",
    "Old and current assets under the same debug renderer / only the baked UV1 lightmap is visible", [
      { headings: ["7cb5b10 asset replay", "Candidate assets"],
        rows: cameras.filter(({ id }) => ["Lounge-Cushions", "Lounge-Table", "Lounge-Wide"].includes(id))
          .map(({ id }) => view(id, "Lightmap-" + id, [archiveDebug, after])) },
    ]);
}
