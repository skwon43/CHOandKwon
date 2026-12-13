import assert from "node:assert/strict";
import { execFile } from "node:child_process";
import { createHash } from "node:crypto";
import { access, readFile, writeFile } from "node:fs/promises";
import { createRequire } from "node:module";
import os from "node:os";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { parseArgs, promisify } from "node:util";

const here = dirname(fileURLToPath(import.meta.url));
const { values } = parseArgs({
  options: {
    root: { type: "string" },
    dependencies: { type: "string" },
    output: { type: "string" },
    "baseline-only": { type: "boolean" },
    quick: { type: "boolean" },
  },
});
const root = resolve(values.root ?? join(here, "../.."));
const fixtureDocs = join(root, "docs", "world-art-03");
try {
  await access(join(fixtureDocs, "club-plan-candidate.json"));
} catch (error) {
  if (error.code !== "ENOENT") throw error;
  throw new Error(
    "Historical ART-03 fixture missing. Export Git revision " +
    "54416fbafa57c8a7d549c2ae56b937e995716313 and pass --root <archive>. " +
    "For the connected local /venue, use check-venue-integration.mjs."
  );
}
const dependencies = resolve(values.dependencies ?? root);
const require = createRequire(join(dependencies, "package.json"));
const { chromium } = require("playwright");
const { build } = await import(pathToFileURL(require.resolve("vite")).href);
const densities = [0, 2, 10, 30, 50];
const variants = values["baseline-only"] ? ["baseline"] : ["baseline", "candidate"];
const repetitions = values.quick ? 1 : 3;
const warmFrames = values.quick ? 8 : 30;
const frameSamples = values.quick ? 15 : 90;
const gpuSamples = values.quick ? 8 : 45;
const viewport = { width: 1440, height: 960 };
const expectedBuffer = [732, 470];
const flags = ["--enable-unsafe-swiftshader", "--disable-background-networking"];
const rounded = (value) => Number(value.toFixed(3));
const sum = (numbers) => numbers.reduce((total, number) => total + number, 0);
const execute = promisify(execFile);
const sha = (bytes) => createHash("sha256").update(bytes).digest("hex");

function p95(values) {
  const sorted = [...values].sort((a, b) => a - b);
  return sorted.length ? rounded(sorted[Math.ceil(sorted.length * 0.95) - 1]) : null;
}

function median(values) {
  const sorted = values.filter(Number.isFinite).sort((a, b) => a - b);
  if (!sorted.length) return null;
  const middle = (sorted.length - 1) / 2;
  return rounded((sorted[Math.floor(middle)] + sorted[Math.ceil(middle)]) / 2);
}

function glbInfo(bytes) {
  assert.equal(bytes.subarray(0, 4).toString(), "glTF");
  assert.equal(bytes.readUInt32LE(4), 2);
  assert.equal(bytes.readUInt32LE(8), bytes.length);
  const gltf = JSON.parse(bytes.subarray(20, 20 + bytes.readUInt32LE(12)));
  const images = new Set(gltf.images?.map((image) => image.bufferView) ?? []);
  assert.ok(!images.has(undefined), "Expected image bytes in GLB buffer views.");
  return {
    meshes: gltf.meshes.length,
    images: images.size,
    encodedTextureBytes: sum([...images].map((index) => gltf.bufferViews[index].byteLength)),
  };
}

const mime = {
  glb: "model/gltf-binary", json: "application/json", png: "image/png",
  html: "text/html; charset=utf-8", js: "text/javascript; charset=utf-8",
};
const assets = new Map();
async function register(relativePath, publicName = relativePath.split("/").at(-1)) {
  const path = `/world/${publicName}`;
  const bytes = await readFile(join(root, relativePath));
  const type = publicName.split(".").at(-1);
  const info = { url: path, bytes: bytes.length, sha256: sha(bytes) };
  assets.set(path, { bytes, type, info, ...(type === "glb" ? glbInfo(bytes) : {}) });
  return info;
}

const baselineManifest = JSON.parse(await readFile(join(root, "public/world/manifest.json"), "utf8"));
const baselineManifestBytes = await readFile(join(root, "public/world/manifest.json"));
for (const original of [...Object.values(baselineManifest.venue), baselineManifest.avatar.model]) {
  const source = await register(`public${original.url}`);
  assert.deepEqual(source, original, `Production manifest evidence mismatch for ${original.url}.`);
}
const plan = JSON.parse(assets.get(baselineManifest.venue.plan.url).bytes);
const manifests = { baseline: baselineManifestBytes };
if (variants.includes("candidate")) {
  const candidate = structuredClone(baselineManifest);
  candidate.venue.model = await register("public/world/underground_club_art_03.glb");
  candidate.venue.plan = await register("docs/world-art-03/club-plan-candidate.json");
  candidate.venue.lightmapManifest = await register("docs/world-art-03/house-bake-candidate.json");
  manifests.candidate = Buffer.from(JSON.stringify(candidate));
}

const threeRoot = dirname(dirname(require.resolve("three")));
const bundle = await build({
  root,
  configFile: false,
  envDir: false,
  publicDir: false,
  logLevel: "warn",
  resolve: {
    alias: [
      { find: "@benchmark-scene", replacement: join(root, "src/venue/preview-scene.ts") },
      { find: "@benchmark-motion", replacement: join(root, "src/venue/studio-motion.ts") },
      { find: /^three\/addons\//, replacement: `${threeRoot.replaceAll("\\", "/")}/examples/jsm/` },
      { find: /^three$/, replacement: join(threeRoot, "build/three.module.js") },
    ],
  },
  build: {
    write: false,
    minify: false,
    target: "es2022",
    chunkSizeWarningLimit: 2048,
    lib: { entry: join(fixtureDocs, "benchmark-client.mjs"), name: "worldArtBenchmark", formats: ["es"] },
  },
});
const chunks = (Array.isArray(bundle) ? bundle : [bundle]).flatMap(({ output }) => output);
assert.equal(chunks.length, 1);
const bundleBytes = Buffer.from(chunks[0].code);

const html = (count) => Buffer.from(`<!doctype html>
<meta charset="utf-8"><title>SUBLEVEL 01 render benchmark</title>
<style>
  body { margin: 0; background: #15141a; }
  main { position: relative; width: 1127px; height: 724px; margin: 0 auto; }
  .label { position: absolute; top: var(--world-actor-y); transform: translate(-50%, -100%);
    color: #eee; background: #17151d; font: 12px system-ui; padding: 2px 6px; }
</style>
<main></main>
<script>window.worldArtBenchmarkFixture = ${JSON.stringify({ count, plan })};</script>
<script type="module" src="/benchmark.js"></script>`);

const origin = "http://127.0.0.1:4313";

const report = {
  method: {
    kind: "synthetic-client-only",
    productionRenderer: "createWorldVenueScene",
    actualAuthenticatedMultiplayer: "not exercised by this harness",
    densities, quality: "balanced", repetitions, warmFrames, frameSamples, gpuSamples,
    setup: "Production follow camera, fixed 1127x724 CSS canvas, DPR 1, same B-03 avatar, placement, quality and inputs. New Chromium context and no-store locally fulfilled responses for each trial.",
    load: "Elapsed from scene creation to assets ready and to completion of the first CPU render callback, including local manifest, GLB, plan and bake resources. Browser bundle, navigation, and real network latency excluded.",
    frame: "Production requestAnimationFrame timestamps, with nearest-rank p95.",
    cpu: "Production draw callback elapsed wall time and Chrome CPU core equivalents from process CPU seconds over the same trial wall clock window.",
    gpu: "Separate trials with EXT_disjoint_timer_query_webgl2 elapsed time around production draw. Disjoint and unavailable results stay unmeasured.",
    memory: "Chromium CDP JavaScript heap and Windows browser-process working set after each warm trial. The working-set sum can count shared pages more than once. GPU/decoded texture memory is unavailable.",
  },
  environment: { platform: os.platform(), release: os.release(), arch: os.arch(), cpu: os.cpus()[0].model, viewport, flags },
  assets: Object.fromEntries([...assets].map(([path, { bytes: _, ...value }]) => {
    const { info, type: _type, ...gltf } = value;
    return [path, { ...info, ...gltf }];
  })),
  trials: [],
};

let browser;
let browserCdp;
let failure;
try {
  browser = await chromium.launch({ channel: "chrome", headless: true, args: flags });
  report.environment.browser = browser.version();
  browserCdp = await browser.newBrowserCDPSession();

  async function cpuCounters() {
    const { processInfo } = await browserCdp.send("SystemInfo.getProcessInfo");
    return new Map(processInfo.map(({ id, cpuTime }) => [id, cpuTime]));
  }

  async function browserWorkingSet(processIds) {
    if (process.platform !== "win32") return null;
    const ids = [...processIds].filter((id) => Number.isSafeInteger(id) && id > 0);
    if (!ids.length) return null;
    try {
      const { stdout } = await execute("powershell.exe", [
        "-NoProfile", "-NonInteractive", "-Command",
        `[long]((Get-Process -Id ${ids.join(",")} -ErrorAction SilentlyContinue | Measure-Object WorkingSet64 -Sum).Sum)`,
      ], { windowsHide: true, timeout: 5000 });
      const bytes = Number(stdout.trim());
      return bytes > 0 ? bytes : null;
    } catch {
      return null;
    }
  }

  async function trial(variant, count, repeat, kind) {
    const context = await browser.newContext({
      viewport, deviceScaleFactor: 1, serviceWorkers: "block",
    });
    try {
      const unexpected = [];
      await context.route("**/*", (route) => {
        const url = new URL(route.request().url());
        if (url.origin !== origin) {
          unexpected.push(url.origin);
          return route.abort();
        }
        let bytes;
        let type;
        if (url.pathname === "/") {
          bytes = html(count);
          type = "html";
        } else if (url.pathname === "/benchmark.js") {
          bytes = bundleBytes;
          type = "js";
        } else if (url.pathname === "/world/manifest.json") {
          bytes = manifests[variant];
          type = "json";
        } else if (url.pathname === "/favicon.ico") {
          return route.fulfill({ status: 204 });
        } else {
          ({ bytes, type } = assets.get(url.pathname) ?? {});
        }
        if (!bytes) {
          unexpected.push(url.pathname);
          return route.abort();
        }
        return route.fulfill({
          status: 200,
          contentType: mime[type],
          headers: { "content-length": String(bytes.length), "cache-control": "no-store" },
          body: bytes,
        });
      });
      const page = await context.newPage();
      const errors = [];
      page.on("pageerror", (error) => errors.push(error.message));
      page.on("response", (response) => {
        if (!response.ok()) errors.push(`HTTP ${response.status()} for ${new URL(response.url()).pathname}`);
      });
      const cdp = await context.newCDPSession(page);
      await cdp.send("Performance.enable");
      await page.goto(`${origin}/?count=${count}`);
      await page.waitForFunction(
        () => window.worldArtBenchmark?.firstFrame().firstFrameMs !== undefined
          || window.worldArtBenchmark?.firstFrame().startupFailed,
        undefined, { timeout: 30_000 },
      );
      const first = await page.evaluate(() => window.worldArtBenchmark.firstFrame());
      assert.equal(first.startupFailed, false, JSON.stringify(await page.evaluate(() => window.venueRenderSnapshot?.())));
      const waitUntil = await page.evaluate(() => window.venueRenderSnapshot().frames) + warmFrames;
      await page.waitForFunction((end) => window.venueRenderSnapshot().frames >= end, waitUntil);
      const state = await page.evaluate(() => window.venueRenderSnapshot());
      assert.equal(state.actors.length, count);
      assert.equal(state.quality, "balanced");
      assert.deepEqual(state.drawingBuffer, expectedBuffer);
      assert.ok(state.lightmap.receivers > 0 && state.drawCalls > 0 && state.triangles > 0);

      const gpu = await page.evaluate(() => window.worldArtBenchmark.gpu());
      report.environment.gpu ??= gpu;
      assert.deepEqual(report.environment.gpu, gpu);
      const camera = { position: state.camera.position, target: state.camera.target };
      report.environment.camera ??= camera;
      assert.deepEqual(report.environment.camera, camera);
      report.environment.drawingBuffer = state.drawingBuffer;

      if (kind === "capture") {
        const file = `performance-${variant}-2.png`;
        const screenshot = await page.locator("canvas").screenshot({ path: join(fixtureDocs, file) });
        assert.deepEqual(errors, []);
        assert.deepEqual(unexpected, []);
        (report.captures ??= {})[variant] = {
          file, sha256: sha(screenshot), count, camera, drawingBuffer: state.drawingBuffer,
        };
        return;
      }

      let before;
      let started;
      if (kind === "frame") {
        before = await cpuCounters();
        started = performance.now();
      }
      const measured = await page.evaluate(({ kind, sampleFrames }) =>
        window.worldArtBenchmark.sample(kind, sampleFrames), {
        kind, sampleFrames: kind === "frame" ? frameSamples : gpuSamples,
      });
      let cpuCoreEquivalents = null;
      let jsHeapUsedBytes = null;
      let jsHeapTotalBytes = null;
      let workingSetBytes = null;
      if (kind === "frame") {
        const after = await cpuCounters();
        const elapsedSeconds = (performance.now() - started) / 1000;
        cpuCoreEquivalents = rounded(sum([...after]
          .filter(([id]) => before.has(id))
          .map(([id, seconds]) => seconds - before.get(id))) / elapsedSeconds);
        const { metrics } = await cdp.send("Performance.getMetrics");
        jsHeapUsedBytes = metrics.find(({ name }) => name === "JSHeapUsedSize")?.value ?? null;
        jsHeapTotalBytes = metrics.find(({ name }) => name === "JSHeapTotalSize")?.value ?? null;
        workingSetBytes = await browserWorkingSet(after.keys());
      }
      const resources = await page.evaluate(() => window.worldArtBenchmark.resources());
      const expectedManifest = JSON.parse(manifests[variant]);
      for (const file of [...Object.values(expectedManifest.venue), expectedManifest.avatar.model]) {
        assert.ok(resources.some(({ path, bytes }) => path === file.url && bytes === file.bytes), `Missing resource ${file.url}.`);
      }
      assert.deepEqual(errors, []);
      assert.deepEqual(unexpected, []);
      const { frameMs, cpuCallbackMs, gpuMs } = measured;
      const record = {
        variant, count, repeat, kind, camera, drawingBuffer: state.drawingBuffer, lightmap: state.lightmap,
        loadReadyMs: rounded(first.readyMs), firstFrameMs: rounded(first.firstFrameMs),
        drawCalls: state.drawCalls, triangles: state.triangles,
        resources,
      };
      if (kind === "frame") {
        assert.equal(frameMs.length, frameSamples);
        Object.assign(record, {
          fps: rounded(frameMs.length * 1000 / sum(frameMs)),
          frameP95Ms: p95(frameMs), cpuCallbackP95Ms: p95(cpuCallbackMs),
          cpuCoreEquivalents, jsHeapUsedBytes, jsHeapTotalBytes, workingSetBytes,
          samples: { frameMs: frameMs.map(rounded), cpuCallbackMs: cpuCallbackMs.map(rounded) },
        });
      } else {
        Object.assign(record, {
          gpuStatus: measured.disjoint ? "disjoint" : !measured.supported ? "unsupported"
            : gpuMs.length ? "measured" : "no-samples",
          gpuSampleCount: gpuMs.length, gpuP95Ms: p95(gpuMs), samples: { gpuMs: gpuMs.map(rounded) },
        });
      }
      report.trials.push(record);
      console.log(`${kind} / ${variant} / ${count} / ${repeat}: ${record.fps ?? record.gpuP95Ms}`);
    } finally {
      await context.close();
    }
  }

  for (let repeat = 1; repeat <= repetitions; repeat += 1) {
    for (const [index, count] of (repeat % 2 === 1 ? densities : [...densities].reverse()).entries()) {
      const order = (index + repeat) % 2 ? variants : [...variants].reverse();
      for (const variant of order) await trial(variant, count, repeat, "frame");
    }
  }
  for (const [index, count] of densities.entries()) {
    const order = index % 2 ? variants : [...variants].reverse();
    for (const variant of order) await trial(variant, count, 1, "gpu");
  }
  if (!values.quick && variants.length === 2) {
    for (const variant of variants) await trial(variant, 2, 0, "capture");
  }
  const metrics = ["loadReadyMs", "firstFrameMs", "fps", "frameP95Ms", "cpuCallbackP95Ms",
    "cpuCoreEquivalents", "jsHeapUsedBytes", "jsHeapTotalBytes", "workingSetBytes", "drawCalls", "triangles"];
  report.summary = densities.flatMap((count) => variants.map((variant) => {
    const group = report.trials.filter((trial) => trial.count === count && trial.variant === variant);
    const frames = group.filter(({ kind }) => kind === "frame");
    const gpu = group.find(({ kind }) => kind === "gpu");
    return {
      count, variant,
      ...Object.fromEntries(metrics.map((metric) => [metric, median(frames.map((item) => item[metric]))])),
      fpsRange: [Math.min(...frames.map(({ fps }) => fps)), Math.max(...frames.map(({ fps }) => fps))],
      gpuStatus: gpu.gpuStatus, gpuP95Ms: gpu.gpuP95Ms, gpuSampleCount: gpu.gpuSampleCount,
    };
  }));
} catch (error) {
  failure = error;
  report.failure = error.message;
} finally {
  await browserCdp?.detach();
  await browser?.close();
  const output = values.output ?? join(fixtureDocs, "performance-evidence.json");
  await writeFile(output, `${JSON.stringify(report, null, 2)}\n`);
  console.log(`Wrote ${output}.`);
}
if (failure) throw failure;
