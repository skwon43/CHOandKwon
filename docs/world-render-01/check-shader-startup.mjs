import assert from "node:assert/strict";
import { createHash, randomUUID } from "node:crypto";
import { mkdir, readFile, writeFile } from "node:fs/promises";
import { dirname, join, resolve } from "node:path";
import { parseArgs } from "node:util";
import { chromium, request } from "playwright";
import sharp from "sharp";
import { browserTestBase } from "../../tests/showcase-browser-fixture.mjs";
import { installVenueProfiler } from "../world-polish-01/browser-review.mjs";

const { values } = parseArgs({ options: {
  origin: { type: "string" },
  manifest: { type: "string" },
  output: { type: "string" },
} });
const base = browserTestBase(values.origin);
const manifest = await readFile(resolve(values.manifest));
const authHeaders = { Origin: base.origin };
const route = "/venue?worldDiagnostics=1";
const output = resolve(values.output);
const viewport = { width: 1440, height: 960 };
const hash = (data) => createHash("sha256").update(data).digest("hex");

// Restrict the probe to a fresh browser session and to the venue's WebGL canvas.
// Check LINK_STATUS on first use. Failed links still take Three's diagnostic path.
function installLinkFirstProbe() {
  const proto = WebGL2RenderingContext.prototype;
  const getProgramLog = proto.getProgramInfoLog;
  const getShaderLog = proto.getShaderInfoLog;
  const getParam = proto.getProgramParameter;
  const stats = { successfulLinks: 0, failedLinks: 0, skippedShaderLogs: 0 };
  const successful = new WeakSet();
  const skipped = new WeakMap();
  window.venueLinkProbe = stats;
  const venueCanvas = (gl) => gl.canvas.dataset?.testid === "world-play-canvas";
  proto.getProgramInfoLog = function (program) {
    if (!venueCanvas(this)) return getProgramLog.call(this, program);
    if (getParam.call(this, program, this.LINK_STATUS) !== true) {
      skipped.delete(this);
      stats.failedLinks++;
      return getProgramLog.call(this, program);
    }
    successful.add(program);
    skipped.set(this, 2);
    stats.successfulLinks++;
    return "";
  };
  proto.getShaderInfoLog = function (shader) {
    const pending = skipped.get(this);
    if (pending) {
      skipped.set(this, pending - 1);
      stats.skippedShaderLogs++;
      return "";
    }
    return getShaderLog.call(this, shader);
  };
  proto.getProgramParameter = function (program, param) {
    if (param === this.LINK_STATUS && successful.has(program)) return true;
    return getParam.call(this, program, param);
  };
  const linkProgram = proto.linkProgram;
  proto.linkProgram = function (program) {
    successful.delete(program);
    return linkProgram.call(this, program);
  };
}

await mkdir(output, { recursive: true });
const manifestResponse = await fetch(new URL("/world/art-03/manifest.json", base));
assert.equal(manifestResponse.status, 200);
assert.deepEqual(Buffer.from(await manifestResponse.arrayBuffer()), manifest);

const evidence = {
  status: "FAIL",
  origin: base.origin, route, manifestSha256: hash(manifest), viewport, dpr: 1,
  method: "Alternating paired fresh Chrome processes and profiles with the same local account, matched entry and 46 reported frames. Probe checks LINK_STATUS and skips diagnostics strings for successful links on the venue canvas. A failed link still retrieves logs. Operating system GPU cache is not cleared.",
  trials: [],
};
const progressPath = join(output, "shader-startup.json");
const checkpoint = () => writeFile(progressPath, JSON.stringify(evidence, null, 2) + "\n");

async function run(pair, mode, storageState) {
  const browser = await chromium.launch({
    channel: "chrome", headless: true, args: ["--disable-background-networking"],
  });
  try {
    const context = await browser.newContext({ viewport, deviceScaleFactor: 1, serviceWorkers: "block", storageState });
    const external = [];
    await context.route("**/*", (request) => {
      const url = new URL(request.request().url());
      if (url.origin === base.origin || ["blob:", "data:"].includes(url.protocol)) return request.continue();
      external.push(url.origin);
      return request.abort();
    });
    const profiler = `(${installVenueProfiler.toString()})({ traceCold: true });`;
    const probe = mode === "link-first" ? `(${installLinkFirstProbe.toString()})();` : "";
    await context.addInitScript({ content: profiler + probe });
    const page = await context.newPage();
    const failures = [];
    page.on("pageerror", (error) => failures.push(error.message));
    page.on("console", (message) => {
      if (message.type() === "error" && /webgl|shader|link program/i.test(message.text())) failures.push(message.text());
    });
    assert.equal((await page.goto(new URL(route, base).href)).status(), 200);
    await page.waitForFunction(() => {
      const state = window.venueRenderSnapshot?.();
      return state?.frames >= 46 && state.player?.id && state.quality === "auto" && state.actors.length === 1;
    }, null, { timeout: 45_000 });
    const canvas = page.getByTestId("world-play-canvas");
    const entry = await canvas.evaluate((element) => {
      const state = window.venueRenderSnapshot();
      const gl = element.getContext("webgl2");
      const adapter = gl.getExtension("WEBGL_debug_renderer_info");
      return { ...window.worldProfile.entry(), startup: state.startup, shaderWarmupMs: state.shaderWarmupMs,
        glError: gl.getError(), parallelShaderCompile: Boolean(gl.getExtension("KHR_parallel_shader_compile")),
        gpu: gl.getParameter(adapter?.UNMASKED_RENDERER_WEBGL ?? gl.RENDERER), stage: state.stage,
        probe: window.venueLinkProbe ?? null, drawCalls: state.drawCalls, triangles: state.triangles };
    });
    assert.deepEqual(entry.firstBuffer, [936, 624]);
    assert.ok(entry.navigationToFirstSceneFrameMs > 0 && entry.startup?.firstCallbackCpuMs > 0);
    assert.equal(entry.stage.preset, "STANDBY");
    assert.equal(entry.glError, 0);
    assert.deepEqual(external, []);
    assert.deepEqual(failures, []);
    if (mode === "link-first") {
      assert.ok(entry.probe.successfulLinks > 0);
      assert.equal(entry.probe.failedLinks, 0);
      assert.equal(entry.probe.skippedShaderLogs, entry.probe.successfulLinks * 2);
    } else {
      assert.ok(entry.coldGl.getProgramInfoLog?.calls > 0);
    }
    let screenshot;
    if (pair === 3) {
      await page.evaluate(() => {
        window.setVenueStagePreview("STANDBY", "Energy Flow", 3.2);
        window.setVenueRenderReview({ freezeAnimations: true });
        window.setVenueRenderScale(0.65);
      });
      const start = await page.evaluate(() => window.venueRenderSnapshot().frames);
      await page.waitForFunction((frame) => window.venueRenderSnapshot().frames > frame + 3, start);
      const name = mode + ".png";
      const bytes = await canvas.screenshot({ path: join(output, name) });
      screenshot = { name, sha256: hash(bytes) };
    }
    return { pair, mode, chrome: browser.version(), screenshot, ...entry };
  } finally {
    await browser.close();
  }
}

try {
  const auth = await request.newContext({ baseURL: base.origin, extraHTTPHeaders: authHeaders });
  let storageState;
  try {
    const account = await auth.post("/api/auth/sign-up/email", {
      data: { name: "Local shader startup", email: "shader-" + randomUUID() + "@example.test", password: "LocalShader!" + randomUUID() },
    });
    assert.equal(account.status(), 200);
    storageState = await auth.storageState();
  } finally {
    await auth.dispose();
  }
  for (let pair = 1; pair <= 3; pair++) {
    for (const mode of pair % 2 ? ["stock", "link-first"] : ["link-first", "stock"]) {
      const trial = await run(pair, mode, storageState);
      evidence.trials.push(trial);
      await checkpoint();
      console.log(pair, mode, "first frame", trial.navigationToFirstSceneFrameMs, "first interval", trial.firstIntervalsMs[0]);
    }
  }
  const images = await Promise.all(["stock", "link-first"].map((mode) =>
    sharp(join(output, mode + ".png")).removeAlpha().raw().toBuffer({ resolveWithObject: true })));
  assert.equal(new Set(evidence.trials.map(({ gpu }) => gpu)).size, 1);
  assert.deepEqual(images[0].info, images[1].info);
  const { width, height } = images[0].info;
  const delta = images[0].data.reduce((sum, channel, index) => sum + Math.abs(channel - images[1].data[index]), 0);
  evidence.visual = { width, height, averageChannelDifference: delta / images[0].data.length, range: [0, 255] };
  evidence.status = "PASS";
} catch (error) {
  evidence.error = error.stack;
  throw error;
} finally {
  await checkpoint();
}
