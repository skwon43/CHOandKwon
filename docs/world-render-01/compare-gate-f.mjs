import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { copyFile, mkdir, readFile, writeFile } from "node:fs/promises";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { parseArgs } from "node:util";
import sharp from "sharp";
import { floorMeasure, floorRegion } from "../world-blender-01/finish-diagnostics.mjs";
import { verifyMatchedModel } from "./verify-matched-model.mjs";

const here = dirname(fileURLToPath(import.meta.url));
const root = resolve(here, "../..");
const { values } = parseArgs({ options: {
  input: { type: "string", default: join(root, ".data/world-render-01/gate-f") },
  output: { type: "string", default: join(here, "evidence/gate-f") },
  "candidate-manifest": { type: "string" },
  cycles: { type: "string" },
  "cycles-model": { type: "string" },
  "runtime-model": { type: "string" },
  "functional-only": { type: "boolean" },
} });
assert.ok(values["candidate-manifest"], "Pass the exact Gate F manifest used by the local app.");
const input = resolve(values.input);
const output = resolve(values.output);
const base = { dir: join(input, "baseline/captures"), output: "baseline-capture.json" };
const final = { dir: join(input, "candidate/captures"), output: "candidate-capture.json" };
const baselineCommit = "8cadd46e2bb65c96eb2416479754bda237460ba9";
const presets = ["STANDBY", "LIVE"];
const views = Array.from({ length: 8 }, (_, index) => "REF-0" + (index + 1));
const hash = (bytes) => createHash("sha256").update(bytes).digest("hex");
const json = (path) => readFile(path, "utf8").then(JSON.parse);
const optionalJson = (path) => json(path).catch((error) => {
  if (error.code !== "ENOENT") throw error;
  return null;
});
const shotKey = (preset, view) => preset + "-" + view;
for (const build of [base, final]) {
  build.capture = await json(join(build.dir, "capture.json"));
  const evidence = build.capture;
  assert.deepEqual(evidence.stagePresets, presets);
  assert.deepEqual(evidence.stage, { preset: "STANDBY", pattern: "Energy Flow", sampleSeconds: 3.2 });
  assert.equal(evidence.frozenStagePhase, true);
  assert.equal(evidence.quality, "high");
  assert.equal(evidence.environmentScale, 0.8);
  assert.deepEqual(evidence.viewport, { width: 1536, height: 864 });
  assert.deepEqual(evidence.shaderErrors, []);
  build.pictures = new Map(evidence.screenshots.map((shot) => [shotKey(shot.stagePreset, shot.id), shot]));
  assert.equal(build.pictures.size, evidence.screenshots.length);
  for (const item of evidence.screenshots) {
    assert.ok(presets.includes(item.stagePreset));
    assert.equal(item.image, shotKey(item.stagePreset, item.id) + ".png");
    assert.deepEqual(item.stageElapsedSeconds, [3.2, 3.2]);
    assert.deepEqual(item.buffer, [1536, 864]);
    assert.ok(Math.abs(item.roomEnvironmentIntensity - 0.1792) < 0.00001);
  }
}
const oldProof = await json(join(here, "evidence/c-capture.json"));
assert.equal(base.capture.expectedCommit, baselineCommit);
assert.equal(base.capture.verifiedManifestSha256, oldProof.verifiedManifestSha256);
assert.equal(base.capture.loadedBundlesSha256, oldProof.loadedBundlesSha256);
assert.equal(final.capture.verifiedManifestSha256, hash(await readFile(values["candidate-manifest"])));
assert.equal(final.capture.cameraConfigSha256, base.capture.cameraConfigSha256);
assert.equal(final.capture.extraCameraConfigSha256, base.capture.extraCameraConfigSha256);
assert.equal(final.capture.gpu, base.capture.gpu);
const protectedAssets = ["/world/art-03/club_plan.json", "/world/art-03/seat-anchors.json", "/world/art-03/stage-controls.json", "/world/b03.glb"];
const protectedHashes = Object.fromEntries(protectedAssets.map((url) => {
  const before = base.capture.verifiedAssets.find((item) => item.url === url);
  const after = final.capture.verifiedAssets.find((item) => item.url === url);
  assert.ok(before, url);
  assert.deepEqual(after, before, url);
  return [url, before.sha256];
}));

async function readShot(build, preset, view) {
  const key = shotKey(preset, view);
  const item = build.pictures.get(key);
  const reference = base.pictures.get(shotKey("STANDBY", view));
  assert.ok(item && reference, key);
  for (const field of ["position", "target", "fov"]) assert.deepEqual(item[field], reference[field], key);
  const bytes = await readFile(join(build.dir, item.image));
  assert.equal(hash(bytes), item.sha256, key);
  return bytes;
}

const background = "#121416";
const tile = { width: 420, height: 236 };
const edge = 16;
const gap = 12;
const columnLeft = (index) => edge + index * (tile.width + gap);
const label = (x, y, words, size, bold = false) => `<text x="${x}" y="${y}" font-family="Arial,sans-serif" font-size="${size}" font-weight="${bold ? 700 : 400}" fill="#f1eee7">${words.replaceAll("&", "&amp;").replaceAll("<", "&lt;")}</text>`;
sharp.concurrency(1);
await mkdir(output, { recursive: true });
async function sheet({ file, title, subtitle, columns, rows, readRow }) {
  const width = 2 * edge + columns.length * tile.width + (columns.length - 1) * gap;
  const labels = [label(edge, 30, title, 24, true), label(edge, 54, subtitle, 14)];
  columns.forEach((heading, index) => labels.push(label(columnLeft(index), 81, heading, 14, true)));
  let top = 100;
  const images = [];
  for (const row of rows) {
    labels.push(label(edge, top + 13, row.label, 14, true));
    top += 22;
    for (const [index, bytes] of (await readRow(row.id)).entries()) {
      const fitted = await sharp(bytes).resize({ ...tile, fit: "contain", background }).toBuffer();
      images.push({ input: fitted, top, left: columnLeft(index) });
    }
    top += tile.height + 14;
  }
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${top}">${labels.join("")}</svg>`;
  images.push({ input: Buffer.from(svg), top: 0, left: 0 });
  await sharp({ create: { width, height: top, channels: 3, background } }).composite(images)
    .jpeg({ quality: 91, chromaSubsampling: "4:4:4" }).toFile(join(output, file));
  console.log(file);
}

if (values["functional-only"]) {
  await publishFunctional();
  process.exit(0);
}

const rows = views.map((id) => ({ id, label: id + " / " + base.pictures.get(shotKey("STANDBY", id)).view }));
const dj = [];
await sheet({ file: "paired-eight-views.jpg", title: "SUBLEVEL 01 / Gate F paired cameras",
  subtitle: "Authenticated WebGL / HIGH / B 80% / Energy Flow fixed at 3.2 s in both presets",
  columns: ["Gate D / STANDBY", "Gate F / STANDBY", "Gate D / LIVE", "Gate F / LIVE"], rows,
  async readRow(id) {
    const images = [];
    for (const preset of presets) {
      for (const [index, build] of [base, final].entries()) {
        const bytes = await readShot(build, preset, id);
        if (id === "REF-07") dj.push({ preset, build: index ? "Gate F" : "Gate D", ...await floorMeasure(bytes) });
        images.push(bytes);
      }
    }
    return images;
  },
});

let cyclesEvidence;
if (values.cycles) {
  const dir = resolve(values.cycles);
  const metadata = await json(join(dir, "cycles-review.json"));
  assert.equal(metadata.engine, "Cycles CPU");
  assert.equal(metadata.phaseSeconds, 3.2);
  assert.equal(metadata.pattern, "Energy Flow");
  assert.equal(metadata.nominalWebEnvironmentScale, 0.8);
  const runtimeModelSha256 = final.capture.verifiedAssets.find(({ url }) => url === "/world/underground_club_art_03.glb")?.sha256;
  const matchedNodes = await verifyMatchedModel(
    values["cycles-model"] ?? join(input, "bar-check/underground_club_art_03.glb"), metadata.modelSha256,
    values["runtime-model"] ?? join(input, "runtime/public/world/underground_club_art_03.glb"), runtimeModelSha256,
  );
  cyclesEvidence = { authoredModelSha256: metadata.modelSha256, runtimeModelSha256, matchedHierarchyTransformsAndMeshPositions: matchedNodes };
  async function cycleFrame(preset, id) {
    const shot = metadata.presets[preset].frames[id];
    assert.equal(shot.file, preset.toLowerCase() + "/" + id + ".png");
    const matchingCamera = final.pictures.get(shotKey(preset, id));
    for (const field of ["position", "target", "fov"]) assert.deepEqual(shot.camera[field], matchingCamera[field], id);
    const bytes = await readFile(join(dir, shot.file));
    assert.equal(hash(bytes), shot.sha256);
    return bytes;
  }
  await sheet({ file: "cycles-web-eight-views.jpg", title: "SUBLEVEL 01 / Gate F Cycles and WebGL",
    subtitle: `Matched camera and cue / Cycles ${metadata.resolution.join("x")} AgX / WebGL 1536x864 ACES, B 80%`,
    columns: ["Cycles / STANDBY", "WebGL / STANDBY", "Cycles / LIVE", "WebGL / LIVE"], rows,
    readRow: (id) => Promise.all(presets.flatMap((preset) => [cycleFrame(preset, id), readShot(final, preset, id)])),
  });
  await copyFile(join(dir, "cycles-review.json"), join(output, "cycles-review.json"));
}

const samplingDir = join(input, "candidate/sampling");
const samplingFile = join(samplingDir, "sampling-review.json");
const sampling = await optionalJson(samplingFile);
if (sampling) {
  assert.equal(sampling.verifiedManifestSha256, final.capture.verifiedManifestSha256);
  assert.deepEqual(sampling.shaderErrors, []);
  assert.deepEqual(sampling.stage, { preset: "STANDBY", pattern: "Energy Flow", elapsedSeconds: 3.2 });
  assert.equal(sampling.cameraConfigSha256, final.capture.cameraConfigSha256);
  assert.equal(sampling.extraCameraConfigSha256, final.capture.extraCameraConfigSha256);
  assert.deepEqual(sampling.cases.map(({ id }) => id), ["default", "linear", "nearest", "no-direct"]);
  for (const condition of sampling.cases) assert.equal(condition.atlas.sampling, condition.sampling);
  await sheet({ file: "lightmap-sampling.jpg", title: "SUBLEVEL 01 / Lightmap filtering and direct-light isolation",
    subtitle: "Capture from the same Gate F build / HIGH, B 80%, STANDBY / each requested atlas state verified",
    columns: ["Default", "Forced linear", "Forced nearest", "Default / direct lights off"],
    rows: sampling.views.map((id) => ({ id, label: id + " / " + sampling.cases[0].screenshots.find(({ camera }) => camera.id === id).camera.view })),
    readRow: (id) => Promise.all(sampling.cases.map(async (condition) => {
      const shot = condition.screenshots.find(({ camera }) => camera.id === id);
      assert.equal(shot.image, condition.id + "-" + id + ".png");
      const bytes = await readFile(join(samplingDir, shot.image));
      assert.equal(hash(bytes), shot.sha256);
      return bytes;
    })),
  });
  await copyFile(samplingFile, join(output, "sampling-review.json"));

  const earlyDir = join(input, "candidate/sampling-v1");
  const earlyFile = join(earlyDir, "sampling-review.json");
  const early = await optionalJson(earlyFile);
  if (early && early.verifiedManifestSha256 !== sampling.verifiedManifestSha256) {
    assert.equal(early.loadedBundlesSha256, sampling.loadedBundlesSha256);
    assert.deepEqual(early.stage, sampling.stage);
    assert.deepEqual(early.views, sampling.views);
    await sheet({ file: "lounge-atlas-revision.jpg", title: "SUBLEVEL 01 / Lounge lightmap refinement",
      subtitle: "Same live shader build / default atlas sampling / fixed STANDBY at 3.2 s",
      columns: ["Initial Gate F atlas", "Refined Gate F atlas"],
      rows: sampling.views.map((id) => ({ id, label: id + " / " + sampling.cases[0].screenshots.find(({ camera }) => camera.id === id).camera.view })),
      readRow: (id) => Promise.all([[early, earlyDir], [sampling, samplingDir]].map(async ([proof, dir]) => {
        const shot = proof.cases[0].screenshots.find(({ camera }) => camera.id === id);
        const current = sampling.cases[0].screenshots.find(({ camera }) => camera.id === id);
        assert.equal(shot.image, "default-" + id + ".png");
        assert.deepEqual(shot.camera, current.camera);
        const bytes = await readFile(join(dir, shot.image));
        assert.equal(hash(bytes), shot.sha256);
        return bytes;
      })),
    });
    await copyFile(earlyFile, join(output, "sampling-v1.json"));
  }
}

for (const build of [base, final]) await copyFile(join(build.dir, "capture.json"), join(output, build.output));
for (const name of ["stage-motion", "seated-motion"]) {
  const movie = await optionalJson(join(final.dir, name + ".json"));
  if (!movie) continue;
  assert.equal(movie.image, name + ".webm");
  assert.equal(hash(await readFile(join(final.dir, movie.image))), movie.sha256);
  if (name === "stage-motion") {
    assert.deepEqual(movie.observed.map(({ preset }) => preset), ["STANDBY", "LIVE", "LIVE", "PEAK"]);
  } else {
    assert.deepEqual(movie.serverPhases, ["sitting", "seated", "standing", "released"]);
  }
  await copyFile(join(final.dir, name + ".json"), join(output, name + ".json"));
  await copyFile(join(final.dir, movie.image), join(output, movie.image));
}
const seatSource = join(final.dir, "west-sofa-seat.json");
const seat = await optionalJson(seatSource);
if (seat) {
  assert.deepEqual(seat.serverPhases, ["sitting", "seated", "standing", "released"]);
  for (const view of [seat.capture, seat.capture.seatedPov]) {
    assert.equal(view.stageElapsedSeconds, 3.2);
    assert.equal(view.sha256, hash(await readFile(join(final.dir, view.image))));
    await copyFile(join(final.dir, view.image), join(output, view.image));
  }
  await copyFile(seatSource, join(output, "west-sofa-seat.json"));
}

async function releaseAlias() {
  const relativeProof = "verification/capture-release-equivalence.json";
  const equivalence = await optionalJson(join(input, relativeProof));
  if (!equivalence) return null;
  assert.equal(equivalence.status, "PASS");
  assert.equal(equivalence.captured.manifest, final.capture.verifiedManifestSha256);
  const captured = await readFile(values["candidate-manifest"]);
  const release = await readFile(join(input, "runtime/public/world/art-03/manifest.json"));
  assert.equal(hash(release), equivalence.release.manifest);
  const capturedManifest = JSON.parse(captured);
  const releaseManifest = JSON.parse(release);
  assert.deepEqual(capturedManifest.venue.lightmapManifest, equivalence.captured.metadata);
  assert.deepEqual(releaseManifest.venue.lightmapManifest, equivalence.release.metadata);
  capturedManifest.venue.lightmapManifest = releaseManifest.venue.lightmapManifest;
  assert.deepEqual(capturedManifest, releaseManifest);
  const capturedBake = await readFile(join(input, "candidate/captured-house-bake.json"));
  const releasedBake = await readFile(join(input, "runtime/public/world/art-03/house-bake.json"));
  assert.equal(hash(capturedBake), equivalence.captured.metadata.sha256);
  assert.equal(hash(releasedBake), equivalence.release.metadata.sha256);
  assert.equal(capturedBake.toString("utf8").replaceAll("\r\n", "\n"), releasedBake.toString("utf8"));
  const file = "capture-release-equivalence.json";
  await copyFile(join(input, relativeProof), join(output, file));
  return { manifestSha256: equivalence.release.manifest, proof: file };
}

async function publishFunctional() {
  const release = await releaseAlias();
  const functionalSources = [
    ["functional", "functional-initial.json"],
    ["chat-retry", "functional-chat-retry.json"],
    ["role-retry", "functional-role-retry.json"],
    ["role-confirmation", "functional-role-confirmation.json"],
    ["chat-click-confirmation", "functional-chat-click-confirmation.json"],
  ];
  const attempts = [];
  const checks = {};
  let roleProofDir;
  for (const [folder, filename] of functionalSources) {
    const dir = join(input, "candidate", folder);
    const path = join(dir, "functional.json");
    const proof = await optionalJson(path);
    if (!proof) continue;
    assert.ok([final.capture.verifiedManifestSha256, release?.manifestSha256].filter(Boolean).includes(proof.manifestSha256), folder);
    attempts.push({ file: filename, origin: proof.origin, manifestSha256: proof.manifestSha256, status: proof.status,
      ...(proof.failure && { failure: proof.failure }) });
    for (const [name, observation] of Object.entries(proof.checks)) {
      if (!checks[name]?.pass) checks[name] = { ...observation, source: filename };
    }
    if (proof.checks.performerAccess?.pass) roleProofDir = dir;
    await copyFile(path, join(output, filename));
  }
  if (attempts.length) {
    const required = ["bidirectionalMovement", "chat", "traversalCollisionAndSeat", "sharedAudioAndStage", "performerAccess"];
    const unresolved = required.filter((name) => !checks[name]?.pass);
    await writeFile(join(output, "functional.json"), JSON.stringify({
      status: unresolved.length ? "INCOMPLETE" : attempts.length > 1 ? "PASS_AFTER_RETRIES" : "PASS",
      manifestSha256: final.capture.verifiedManifestSha256, release, unresolved, attempts, checks,
    }, null, 2) + "\n");
  }
  if (roleProofDir) {
    await sheet({ file: "stage-access.jpg", title: "SUBLEVEL 01 / Native stage access",
      subtitle: "Same west staircase / actual authority role and landing floor captured from local world responses",
      columns: ["Audience stopped by access boundary", "Active performer on the stage"],
      rows: [{ id: "stage", label: "Native WASD at the 0.75 m stage" }],
      readRow: () => Promise.all(["stage-audience-boundary.png", "stage-performer-access.png"]
        .map((file) => readFile(join(roleProofDir, file)))),
    });
  }
}
await publishFunctional();
await writeFile(join(output, "comparison-contract.json"), JSON.stringify({
  baselineCommit, baselineManifestSha256: base.capture.verifiedManifestSha256,
  candidateManifestSha256: final.capture.verifiedManifestSha256,
  browser: final.capture.browser, gpu: final.capture.gpu, cameras: views, presets,
  exposure: 0.8, exactStageSeconds: 3.2, match: protectedHashes, cycles: cyclesEvidence, djFloorRegion: floorRegion, dj,
}, null, 2) + "\n");
console.log("Generated 32 hash-verified WebGL frames in paired-eight-views.jpg");
