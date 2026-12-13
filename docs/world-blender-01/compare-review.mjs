import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { mkdir, readFile, stat } from "node:fs/promises";
import { dirname, join, relative, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { parseArgs } from "node:util";
import sharp from "sharp";

const directory = dirname(fileURLToPath(import.meta.url));
const root = resolve(directory, "../..");
const { values } = parseArgs({
  options: {
    input: { type: "string", default: join(root, ".data/world-blender-01") },
    output: { type: "string", default: join(directory, "evidence") },
    gate: { type: "string", default: "all" },
    partial: { type: "boolean" },
  },
});
assert.ok(["b", "c", "all", "overview"].includes(values.gate), "Use --gate b, c, all, or overview.");
const input = resolve(values.input);
const output = resolve(values.output);
const references = join(root, "docs/world-visual-01/references");
const imageHash = (bytes) => createHash("sha256").update(bytes).digest("hex");
const background = "#111315";
const muted = "#bfb7a8";
const width = 1900;
const wide = { width: 454, height: 255 };
const detail = { width: 402, height: 226 };
const margin = 18;
const gap = 16;
sharp.concurrency(1);

async function optionalRead(path) {
  try {
    return await readFile(path);
  } catch (error) {
    if (error.code !== "ENOENT") throw error;
    return null;
  }
}

async function json(path) {
  const data = await optionalRead(path);
  return data ? JSON.parse(data) : null;
}

const pinnedBefore = join(input, "baseline-web");
const before = await json(join(pinnedBefore, "capture.json")) ? pinnedBefore : join(input, "before");
const gateB = join(input, "gate-b");
const gateC = join(input, "gate-c");
const state = { missing: [], seen: 0 };

function escapeText(value) {
  return String(value).replaceAll("&", "&amp;").replaceAll("<", "&lt;").replaceAll(">", "&gt;");
}

function text(x, y, value, size, { color = "#f3ebd9", weight = 400 } = {}) {
  return '<text x="' + x + '" y="' + y + '" fill="' + color
    + '" font-family="Arial, sans-serif" font-size="' + size + '" font-weight="' + weight + '">'
    + escapeText(value) + "</text>";
}

const expectedHashes = new Map();
async function indexManifest(path, records) {
  const manifest = await json(path);
  if (!manifest) return;
  for (const { filename, sha256 } of records(manifest)) {
    if (!filename || !sha256) continue;
    expectedHashes.set(join(dirname(path), filename), sha256);
  }
}

for (const folder of [before, join(gateB, "web"), join(gateC, "web")]) {
  await indexManifest(join(folder, "capture.json"), (manifest) => manifest.screenshots.map(
    ({ image, sha256 }) => ({ filename: image, sha256 }),
  ));
  await indexManifest(join(folder, "west-sofa-seat.json"), ({ capture }) =>
    capture ? [{ filename: capture.image, sha256: capture.sha256 }] : [],
  );
}
await indexManifest(join(references, "manifest.json"), (manifest) => manifest.references.map(
  ({ file, sha256 }) => ({ filename: file, sha256 }),
));
await indexManifest(join(input, "gate-c/blender/lighting.json"), (manifest) =>
  manifest.candidates.flatMap(({ renders }) => renders.map(({ file, sha256 }) => ({ filename: file, sha256 }))),
);

async function tile(source, size) {
  const data = await optionalRead(source);
  if (!data) {
    state.missing.push(source);
    return null;
  }
  const expectedHash = expectedHashes.get(source);
  if (expectedHash) assert.equal(imageHash(data), expectedHash, source);
  const original = sharp(data);
  const image = await original.metadata();
  assert.ok(Math.abs(image.width / image.height - 16 / 9) < 0.012, "Non-matching image framing: " + source);
  state.seen += 1;
  return original.resize({ ...size, fit: "contain", background }).toBuffer();
}

async function sheet(file, title, description, sections, sheetWidth = width) {
  const labels = [text(margin, 32, title, 27, { weight: 700 }), text(margin, 58, description, 16, { color: muted })];
  const parts = [];
  let top = 74;
  const startMissing = state.missing.length;
  const startSeen = state.seen;
  for (const section of sections) {
    const { columns, size, rows } = section;
    const offset = Math.round((sheetWidth - (columns.length * size.width + (columns.length - 1) * gap)) / 2);
    const left = (index) => offset + index * (size.width + gap);
    if (section.title) {
      labels.push(text(offset, top + 22, section.title, 17, { weight: 700 }));
      top += 34;
    }
    columns.forEach((label, index) => labels.push(text(left(index), top + 20, label, 16, { color: muted })));
    top += 33;
    for (const { label, images } of rows) {
      labels.push(text(offset, top + 15, label, 16, { weight: 700 }));
      top += 25;
      for (const [index, source] of images.entries()) {
        const image = await tile(source, size);
        if (image) {
          parts.push({ input: image, left: left(index), top });
        } else {
          labels.push('<rect x="' + left(index) + '" y="' + top + '" width="' + size.width
            + '" height="' + size.height + '" rx="4" fill="#242628"/>');
          labels.push(text(left(index) + 14, top + 34, "Capture pending", 16, { color: muted }));
        }
      }
      top += size.height + 16;
    }
  }
  const missing = state.missing.slice(startMissing);
  if (missing.length && !values.partial) throw new Error("Missing review images:\n" + missing.join("\n"));
  if (state.seen === startSeen) return;
  const height = top + margin;
  parts.push({
    input: Buffer.from('<svg xmlns="http://www.w3.org/2000/svg" width="' + sheetWidth + '" height="' + height + '">'
      + labels.join("") + "</svg>"),
    left: 0,
    top: 0,
  });
  await sharp({ create: { width: sheetWidth, height, channels: 3, background } })
    .composite(parts)
    .jpeg({ quality: 91, chromaSubsampling: "4:4:4" })
    .toFile(join(output, file));
  console.log(file + " | " + (state.seen - startSeen) + " source images | " + missing.length + " pending");
}

const bWide = [["REF-04", "West lounge"], ["REF-06", "Seated eye level"]];
const bDetail = [
  ["Lounge-Cushions", "Sofa leather and cushion stitching"],
  ["Lounge-Seated", "B-03 seated on WestSofa3-01"],
  ["Lounge-Table", "Black stone, brass and table lamp"],
];
const views = [["REF-02", "Dance hall"], ["REF-04", "West lounge"]];
const levels = [["A", 1], ["B", 0.8], ["C", 0.65], ["D", 0.5]];
const imagePath = (folder, id) => join(folder, id + ".png");
const stages = (source) => ({
  size: wide,
  columns: levels.map(([level, factor]) => level + " / " + Math.round(100 * factor) + "% environment"),
  rows: views.map(([id, title]) => ({
    label: id + " / " + title,
    images: levels.map(([level]) => imagePath(join(gateC, source), level + "-" + id)),
  })),
});

const cameraRows = (cameras, folders) => cameras.map(([id, title]) => ({
  label: id + " / " + title,
  images: folders.map((folder) => imagePath(folder, id)),
}));

async function validateWebCameras(ids) {
  const baseline = await json(join(before, "capture.json"));
  const pilot = await json(join(gateB, "web/capture.json"));
  if (baseline && pilot) {
    assert.deepEqual(baseline.viewport, pilot.viewport, "Gate B web viewport changed.");
    assert.deepEqual(baseline.stage, pilot.stage, "Gate B web stage cue changed.");
    assert.equal(baseline.quality, pilot.quality, "Gate B web graphics quality changed.");
    const baselineSeat = await json(join(before, "west-sofa-seat.json"));
    const pilotSeat = await json(join(gateB, "web/west-sofa-seat.json"));
    for (const id of ids) {
      const old = baseline.screenshots.find((item) => item.id === id)
        ?? (id === baselineSeat?.capture?.id ? baselineSeat.capture : null);
      const next = pilot.screenshots.find((item) => item.id === id)
        ?? (id === pilotSeat?.capture?.id ? pilotSeat.capture : null);
      if (!old || !next) continue;
      for (const key of ["position", "target", "fov", "buffer"]) {
        assert.deepEqual(old[key], next[key], id + " camera changed its " + key + ".");
      }
    }
  }
}

await mkdir(output, { recursive: true });
if (values.gate === "overview") {
  const master = await json(join(root, "docs/world-visual-01/cameras.json"));
  await validateWebCameras(master.cameras.map(({ id }) => id));
  const pairs = cameraRows(master.cameras.map(({ id, view }) => [id, view]), [before, join(gateB, "web")]);
  await sheet("gate-b-web-overview.jpg", "Gate B / Eight venue review cameras",
    "Authenticated local web / fixed framing and stage cue / west lounge pilot scope", [
      { columns: ["Baseline /venue", "Pilot /venue"], size: { width: 600, height: 338 }, rows: pairs },
    ], 1250);
}
if (values.gate === "b" || values.gate === "all") {
  await validateWebCameras([...bWide, ...bDetail].map(([id]) => id));
  const wideTitles = ["Figma master", "Baseline /venue", "Blender Cycles", "Pilot /venue"];
  const columnsB = [before, join(gateB, "blender"), join(gateB, "web")];
  await sheet("gate-b-lounge-comparison.jpg", "Gate B / West lounge pilot",
    "Fixed venue views and close-ups / Figma, baseline web, Cycles and pilot web", [
      { columns: wideTitles, size: wide, rows: cameraRows(bWide, [references, ...columnsB]) },
      { title: "Detail views / venue camera close-ups", columns: wideTitles.slice(1), size: detail, rows: cameraRows(bDetail, columnsB) },
    ]);
}
if (values.gate === "c" || values.gate === "all") {
  const factors = new Map(levels);
  const offline = await json(join(gateC, "blender/lighting.json"));
  for (const candidate of offline?.candidates ?? []) {
    assert.equal(candidate.environmentFactor, factors.get(candidate.id), "Gate C Cycles level mismatch.");
  }
  const runtime = await json(join(gateC, "web/capture.json"));
  const baselineEnvironment = runtime?.screenshots.find(({ lightingLevel }) => lightingLevel === "A")?.roomEnvironmentIntensity;
  for (const shot of runtime?.screenshots ?? []) {
    assert.equal(shot.scale, factors.get(shot.lightingLevel), "Gate C web level mismatch.");
    if (Number.isFinite(baselineEnvironment)) {
      assert.ok(Math.abs(shot.roomEnvironmentIntensity - baselineEnvironment * shot.scale) < 0.001,
        "Gate C web did not apply the captured environment factor.");
    }
  }
  await sheet("gate-c-cycles-comparison.jpg", "Gate C / Environment lighting study",
    "Blender Cycles / AgX / fixed STANDBY practicals and fixed exposure", [stages("blender")]);
  const web = stages("web");
  const hasWeb = (await Promise.all(web.rows.flatMap(({ images }) =>
    images.map((path) => stat(path).then(() => true, (error) => {
      if (error.code !== "ENOENT") throw error;
      return false;
    })),
  ))).some(Boolean);
  if (hasWeb || values.partial) await sheet("gate-c-web-comparison.jpg", "Gate C / Environment lighting in /venue",
    "Authenticated web review / fixed framing and stage cue / runtime environment adjustment", [web]);
}
if (state.missing.length && values.partial) console.log(state.missing.map((path) => "Pending: " + relative(input, path)).join("\n"));
