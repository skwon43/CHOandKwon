import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { copyFile, mkdir, readFile, writeFile } from "node:fs/promises";
import { dirname, join, relative, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { parseArgs } from "node:util";
import sharp from "sharp";

const directory = dirname(fileURLToPath(import.meta.url));
const root = resolve(directory, "../..");
const { values } = parseArgs({ options: {
  input: { type: "string", default: join(root, ".data/world-blender-01/finishing") },
  output: { type: "string", default: join(directory, "evidence/finishing") },
  "cycles-dir": { type: "string" },
  "overview-only": { type: "boolean" },
}});
const input = resolve(values.input);
const [before, after] = ["before", "after"].map((name) => join(input, name));
const refs = join(root, "docs/world-visual-01/references");
const output = resolve(values.output);
const size = { width: 450, height: 253 };
const gutter = 14;
const margin = 18;
const background = "#121416";
const sha = (bytes) => createHash("sha256").update(bytes).digest("hex");
const json = (path) => readFile(path, "utf8").then(JSON.parse);
const png = (folder, id) => join(folder, id + ".png");
const names = new Map();
sharp.concurrency(1);

const reference = await json(join(refs, "manifest.json"));
for (const { id, file, sha256 } of reference.references) names.set(join(refs, file), { id, sha256 });
const manifests = [];
for (const dir of [before, after]) {
  const meta = await json(join(dir, "capture.json"));
  assert.deepEqual(meta.shaderErrors, []);
  assert.equal(meta.quality, "high");
  assert.equal(meta.environmentScale, .8);
  assert.equal(meta.frozenStagePhase, true);
  assert.deepEqual(meta.stage, { preset: "STANDBY", pattern: "Energy Flow", sampleSeconds: 3.2 });
  assert.deepEqual(meta.viewport, { width: 1536, height: 864 });
  for (const node of meta.screenshots) {
    assert.equal(node.environmentScale, .8);
    assert.ok(Math.abs(node.roomEnvironmentIntensity - .1792) < .00001);
    names.set(join(dir, node.image), node);
  }
  manifests.push(meta);
}
const [prior, current] = manifests;
const exactStage = manifests.every((meta) => meta.screenshots.every(({ stageElapsedSeconds }) =>
  stageElapsedSeconds?.length === 2 && stageElapsedSeconds.every((phase) => phase === 3.2)));
assert.ok(exactStage || values["overview-only"], "Final native web images must be frozen at 3.2 seconds.");
assert.equal(prior.cameraConfigSha256, current.cameraConfigSha256);
assert.equal(prior.extraCameraConfigSha256, current.extraCameraConfigSha256);
for (const { image } of prior.screenshots) {
  const from = names.get(join(before, image));
  const to = names.get(join(after, image));
  for (const field of ["position", "target", "fov", "buffer"]) assert.deepEqual(from[field], to[field], image);
}
function svgText(x, y, label, points, bold = false) {
  return '<text x="' + x + '" y="' + y + '" fill="#f1ebdf" font-family="Arial,sans-serif" font-size="' + points
    + '" font-weight="' + (bold ? 700 : 400) + '">' + label.replaceAll("&", "&amp;").replaceAll("<", "&lt;") + "</text>";
}

async function sheet(file, title, context, blocks) {
  const columns = Math.max(...blocks.map(({ heads }) => heads.length));
  const width = margin * 2 + size.width * columns + gutter * (columns - 1);
  const elements = [svgText(margin, 31, title, 25, true), svgText(margin, 57, context, 15)];
  const tiles = [];
  let top = 70;
  for (const { heads, rows } of blocks) {
    heads.forEach((head, index) => elements.push(svgText(margin + index * (size.width + gutter), top + 15, head, 15)));
    top += 30;
    for (const row of rows) {
      if (row.label) {
        elements.push(svgText(margin, top + 13, row.label, 14, true));
        top += 23;
      }
      for (const [index, path] of row.images.entries()) {
        const data = await readFile(path);
        const expected = names.get(path)?.sha256;
        if (expected) assert.equal(sha(data), expected, path);
        const image = await sharp(data).resize({ ...size, fit: "contain", background }).toBuffer();
        tiles.push({ input: image, left: margin + index * (size.width + gutter), top });
      }
      top += size.height + 18;
    }
  }
  const height = top + 4;
  tiles.push({ input: Buffer.from('<svg width="' + width + '" height="' + height
    + '" xmlns="http://www.w3.org/2000/svg">' + elements.join("") + "</svg>"), left: 0, top: 0 });
  await sharp({ create: { width, height, channels: 3, background } }).composite(tiles)
    .jpeg({ quality: 91, chromaSubsampling: "4:4:4" }).toFile(join(output, file));
  console.log(file);
}

const pair = (id, label) => ({ label: id + " / " + label, images: [png(before, id), png(after, id)] });
const group = (entries) => ({
  heads: entries.map(([, name]) => name),
  rows: [{ images: entries.map(([id]) => png(after, id)) }],
});

await mkdir(output, { recursive: true });
const cycles = values["cycles-dir"] ? resolve(values["cycles-dir"]) : null;
if (cycles) {
  const audit = await json(join(cycles, "render-audit.json"));
  assert.equal(audit.engine, "CYCLES");
  assert.equal(audit.environment, .8);
  assert.equal(audit.modelSha256, current.verifiedAssets.find(({ url }) => url.endsWith("/" + audit.model))?.sha256);
  assert.deepEqual(audit.masterCameras, reference.references.map(({ id }) => id));
  for (const view of audit.views) names.set(png(cycles, view.id), view);
}
await sheet(exactStage ? "finish-overview.jpg" : "finish-overview-timed.jpg", "SUBLEVEL 01 / Eight fixed venue views",
  "B 80% / matched cameras and lenses / authenticated web HIGH in STANDBY / " + (exactStage ? "3.2 s fixed" : "timed phase"), [
    { heads: ["Figma master", "6114c2b /venue", ...(cycles ? ["Blender Cycles / static review"] : []), "Finishing /venue"],
      rows: reference.references.map(({ id, file }) => ({
        label: id + " / " + names.get(png(before, id)).view,
        images: [join(refs, file), png(before, id), ...(cycles ? [png(cycles, id)] : []), png(after, id)],
      })) },
  ]);
if (values["overview-only"]) process.exit(0);

const seats = await Promise.all([before, after].map((dir) =>
  json(join(dir, "west-sofa-seat.json")).catch((error) => {
    if (error.code === "ENOENT") return null;
    throw error;
  })));
const pairedNativeSeat = seats.every(Boolean);
for (const [index, seat] of seats.entries()) {
  if (!seat) continue;
  assert.equal(seat.seatId, "WestSofa3-01");
  assert.deepEqual(seat.serverPhases, ["sitting", "seated", "standing", "released"]);
  for (const node of [seat.capture, seat.capture.seatedPov]) {
    assert.equal(node.environmentScale, .8);
    assert.ok(Math.abs(node.roomEnvironmentIntensity - .1792) < .00001);
    names.set(join([before, after][index], node.image), node);
  }
}
const diagnostics = await json(join(after, "finish-diagnostics.json"));
assert.equal(diagnostics.verifiedManifestSha256, current.verifiedManifestSha256);
assert.deepEqual(diagnostics.shaderErrors, []);
for (const shot of diagnostics.screenshots) names.set(join(after, shot.image), shot);

const past = join(root, ".data/world-blender-01/refine/after");
const pastDiagnostic = await json(join(past, "refine-full.json")).catch((error) => {
  if (error.code === "ENOENT") return null;
  throw error;
});
let previousLive;
let previousFloor;
if (pastDiagnostic?.verifiedManifestSha256 === prior.verifiedManifestSha256) {
  const live = pastDiagnostic.screenshots.find(({ image }) => image === "DJ-Live.png");
  if (live && live.settings.environment === .8 && live.stageElapsedSeconds.every((seconds) => seconds === 3.2)) {
    previousLive = join(past, live.image);
    names.set(previousLive, live);
    const pixels = await json(join(directory, "evidence/refine/refine-dj-pixels.json"));
    const { nearWhiteMinRgb: rgbMin, ...crop } = diagnostics.floorRegion;
    assert.deepEqual(pixels.sourceClipRegion, { ...crop, rgbMin });
    previousFloor = pixels.pixels["candidate-live"];
  }
}

await sheet("finish-details.jpg", "SUBLEVEL 01 / Detail and native seating",
  pairedNativeSeat
    ? "Matched fixed eye points at B 80% / same seat verified through authenticated WASD and E in both builds"
    : "Matched fixed eye points at B 80% / paired native seated proof unavailable", [
    { heads: ["6114c2b /venue", "Finishing /venue"], rows: [
      pair("Lounge-Cushions", "Leather cushions and stitching"), pair("Lounge-Table", "Table and practical"),
      pair("Bar-Detail", "Bar counter and bottle shelf"), pair("Ceiling-Fixture", "Ceiling finish and truss edge"),
      pair("Floor-Highlights", "Stage highlights and floor"),
      ...(pairedNativeSeat ? [pair("Lounge-Seated", "B-03 seated third-person"), pair("Lounge-Seated-POV", "Seated view")] : []),
    ] },
  ]);
await sheet("finish-dj-phases.jpg", "SUBLEVEL 01 / DJ highlight phase and layer checks",
  "REF-07 / B 80% / exact controlled Energy Flow frames; percentages are the central floor ROI", [
    ...(previousLive ? [{ heads: ["6114c2b / frozen LIVE 3.2 s", "Finishing / frozen LIVE 3.2 s"],
      rows: [{ images: [previousLive, png(after, "DJ-Live-3.2")] }] }] : []),
    group([["DJ-Standby", "STANDBY at 3.2 s"], ["DJ-Peak", "PEAK at 3.2 s"], ["Hall-Live", "LIVE LED from center hall"]]),
    ...[diagnostics.phases.slice(0, 3), diagnostics.phases.slice(3)].map((variants) => group(variants.map((phase) => {
      const id = "DJ-Live-" + phase.toFixed(1);
      const clip = names.get(png(after, id)).floorRegion.nearWhitePercent;
      return [id, "LIVE " + phase.toFixed(1) + " s / near-white " + clip.toFixed(2) + "%"];
    }))),
    group([["DJ-Live-3.2", "LIVE 3.2 s, complete"], ["DJ-NoShafts", "Shafts off"], ["DJ-NoReflection", "LED floor reflection off"]]),
    group([["DJ-NoPools", "Projected pools off"], ["DJ-NoPhysicalSpots", "Physical spots off"], ["DJ-NoProceduralLED", "LED animation off"]]),
  ]);
await sheet("finish-render-layers.jpg", "SUBLEVEL 01 / Lounge material and light layers",
  "Same Lounge-Table camera, B 80%, fixed STANDBY, authenticated WebGL preview passes", [
    group([["Lounge-Composite", "Normal composite"], ["Lounge-BaseColor", "Base color only"], ["Lounge-RawAtlas", "Raw UV1 atlas"]]),
    group([["Lounge-BakedMaterial", "Baked material only"], ["Lounge-MinusLightmap", "Without lightmap"], ["Lounge-MinusEnvironment", "Without environment"]]),
    group([["Lounge-EnvironmentDiffuse", "Environment diffuse"], ["Lounge-EnvironmentSpecular", "Environment specular"], ["Lounge-MinusDirectLight", "Without direct lights"]]),
    group([["Lounge-MinusEmissive", "Without emissive"], ["Lounge-MinusTransparent", "Without transparent props"], ["Lounge-MinusToneMapping", "Without tone mapping"]]),
    group([["Lounge-MinusAvatars", "Without avatar pass"]]),
  ]);
const floors = {
  crop: diagnostics.floorRegion,
  ...(previousLive ? { baselineLive: { image: relative(root, previousLive).replaceAll("\\", "/"), ...previousFloor } } : {}),
  finishing: diagnostics.screenshots.filter(({ floorRegion }) => floorRegion)
    .map(({ image, floorRegion, stage, settings }) => ({
      image, phase: stage.elapsedSeconds, preset: stage.preset, ...floorRegion, settings,
    })),
};
await writeFile(join(output, "finish-dj-pixels.json"), JSON.stringify(floors, null, 2) + "\n");

const video = await json(join(after, "stage-motion.json"));
assert.equal(video.environmentScale, .8);
assert.ok(Math.abs(video.roomEnvironmentIntensity - .1792) < .00001);
assert.deepEqual(video.observed.map(({ preset }) => preset), ["STANDBY", "LIVE", "LIVE", "PEAK"]);
assert.equal(sha(await readFile(join(after, video.image))), video.sha256);
for (const [folder, name, target] of [
  [before, "capture.json", "before-capture.json"],
  [after, "capture.json", "after-capture.json"],
  ...(seats[0] ? [[before, "west-sofa-seat.json", "before-west-sofa-seat.json"]] : []),
  ...(seats[1] ? [[after, "west-sofa-seat.json", "after-west-sofa-seat.json"]] : []),
  [after, "finish-diagnostics.json", "finish-diagnostics.json"],
  [after, "stage-motion.json", "stage-motion.json"],
  [after, video.image, video.image],
]) await copyFile(join(folder, name), join(output, target));

const functionalDir = join(input, "functional-final");
const functionalPath = join(functionalDir, "functional.json");
const functional = await json(functionalPath).catch((error) => {
  if (error.code === "ENOENT") return null;
  throw error;
});
if (functional) {
  assert.equal(functional.manifestSha256, current.verifiedManifestSha256);
  await copyFile(functionalPath, join(output, "finish-functional.json"));
  if (functional.checks.traversalCollisionAndSeat?.pass) {
    await sheet("finish-traversal.jpg", "SUBLEVEL 01 / Native traversal and shared seating",
      "Two authenticated browsers on /venue / native WASD and E / remote ground heights match the server", [{
        heads: ["West lounge upper landing", "East lounge upper landing", "FrontLoungeRear-05 seated"],
        rows: [{ images: ["traversal-west-hall", "traversal-east-stage-side", "seated-sofa"].map((id) => png(functionalDir, id)) }],
      }]);
  }
}
const audio = await json(join(input, "functional/functional.json")).catch((error) => {
  if (error.code === "ENOENT") return null;
  throw error;
});
if (audio?.checks.sharedAudioAndStage?.pass) {
  assert.equal(audio.manifestSha256, current.verifiedManifestSha256);
  const { origin, manifestSha256, browsers, checks: { sharedAudioAndStage } } = audio;
  await writeFile(join(output, "finish-shared-audio.json"), JSON.stringify({
    origin, manifestSha256, browsers, sharedAudioAndStage,
  }, null, 2) + "\n");
}
await copyFile(join(input, "chat-final/world-chat-ui-timing.json"), join(output, "finish-chat-delivery.json")).catch((error) => {
  if (error.code !== "ENOENT") throw error;
});
