import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { mkdir, writeFile } from "node:fs/promises";
import path from "node:path";
import { setTimeout as pause } from "node:timers/promises";
import { chromium } from "playwright";
import {
  browserTestBase,
  requireIsolatedShowcaseOrigin,
} from "./showcase-browser-fixture.mjs";

const base = browserTestBase(process.argv[2]);
requireIsolatedShowcaseOrigin(base);
assert.equal(process.env.KC_RELEASE_WORLD_TEST_ORIGIN, base.origin);
const output = process.env.KC_RELEASE_WORLD_EVIDENCE;
assert.ok(output, "Set KC_RELEASE_WORLD_EVIDENCE to the isolated evidence directory.");
await mkdir(output, { recursive: true });

const viewport = { width: 1450, height: 760 };
const fixedScales = [0.5, 0.65, 0.75, 0.85, 1];
const fixedPresets = [
  { name: "high", scale: 1, maxDpr: 1.5 },
  { name: "balanced", scale: 0.65, maxDpr: 1 },
  { name: "low", scale: 0.5, maxDpr: 1 },
];
const localUrl = (pathname) => new URL(pathname, base).href;
const canvas = (page) => page.getByTestId("world-play-canvas");
const browsers = [];
const pageErrors = [];
const offOrigin = new Set();
const evidence = {
  status: "FAIL",
  viewport,
  browser: {},
  forcedHighGeometry: {},
  actualPresetsDpr1: {},
  actualPresetsDpr2: {},
  checks: [],
};

async function browserContext(browser, deviceScaleFactor, storageState) {
  const context = await browser.newContext({
    viewport,
    deviceScaleFactor,
    storageState,
    serviceWorkers: "block",
  });
  await context.route("**/*", (route) => {
    const target = new URL(route.request().url());
    if (target.origin === base.origin || ["data:", "blob:"].includes(target.protocol)) {
      return route.continue();
    }
    offOrigin.add(target.origin);
    return route.abort();
  });
  await context.routeWebSocket(/.*/, (socket) => {
    const target = new URL(socket.url());
    if (target.host === base.host) socket.connectToServer();
    else {
      offOrigin.add(target.origin);
      socket.close();
    }
  });
  return context;
}

async function startPage(context) {
  const page = await context.newPage();
  page.setDefaultTimeout(18_000);
  page.on("pageerror", (error) => pageErrors.push(error.message));
  await page.goto(localUrl("/venue?worldDiagnostics=1"), {
    waitUntil: "domcontentloaded",
  });
  return page;
}

async function openParticipant(key, channel, displayName) {
  const browser = await chromium.launch({ channel });
  browsers.push(browser);
  const context = await browserContext(browser, 1);
  const fixture = randomUUID();
  const signup = await context.request.post(localUrl("/api/auth/sign-up/email"), {
    headers: { Origin: base.origin },
    data: {
      name: displayName,
      email: `quality-${fixture}@example.test`,
      password: `LocalQuality!${fixture}`,
    },
  });
  assert.equal(
    signup.status(),
    200,
    "Sign up a fresh test user on the isolated data store.",
  );
  const response = await context.request.get(localUrl("/api/venue/identity"));
  assert.equal(response.status(), 200);
  const identity = await response.json();
  assert.equal(identity.mode, "local");
  assert.deepEqual(identity.iceServers, []);
  assert.equal(identity.identity.displayName, displayName);
  assert.equal(
    (await context.request.get(localUrl("/api/venue/world"))).status(),
    200,
    "The regular authenticated room route must work.",
  );
  return {
    key,
    browser,
    context,
    page: await startPage(context),
    id: identity.identity.publicId,
    version: browser.version(),
  };
}

async function ready(participants) {
  const ids = participants.map(({ id }) => id);
  await Promise.all(
    participants.map(async ({ page }) => {
      await canvas(page).waitFor({ timeout: 35_000 });
      await page.waitForFunction(
        (expected) => {
          const state = window.venueRenderSnapshot?.();
          return (
            state?.ready &&
            state.renderResolution &&
            state.frames >= 30 &&
            state.actors.length === expected.length &&
            expected.every((id) => state.actors.some((actor) => actor.id === id))
          );
        },
        ids,
        { timeout: 35_000 },
      );
      assert.equal(
        await page.evaluate(() => typeof window.setVenueRenderScale),
        "function",
      );
    }),
  );
}

async function gpu(page) {
  return canvas(page).evaluate((canvasElement) => {
    const gl = canvasElement.getContext("webgl2");
    if (!gl) return null;
    const debug = gl.getExtension("WEBGL_debug_renderer_info");
    return {
      driver: gl.getParameter(gl.VERSION),
      vendor: gl.getParameter(debug?.UNMASKED_VENDOR_WEBGL ?? gl.VENDOR),
      renderer: gl.getParameter(debug?.UNMASKED_RENDERER_WEBGL ?? gl.RENDERER),
      unmasked: Boolean(debug),
    };
  });
}

async function setPreset(page, name) {
  await page.getByTestId("world-header-settings").click();
  const select = page.getByTestId("world-quality");
  await select.selectOption(name);
  assert.equal(await select.inputValue(), name);
  const readout = page.getByTestId("world-render-resolution");
  await readout.waitFor();
  await page.waitForFunction((quality) => {
    const snapshot = window.venueRenderSnapshot?.();
    if (snapshot?.quality !== quality || !snapshot.renderResolution) return false;
    const percent = new Intl.NumberFormat(document.documentElement.lang, {
      style: "percent",
    }).format(snapshot.renderResolution.scale);
    return document
      .querySelector('[data-testid="world-render-resolution"]')
      ?.textContent?.includes(percent);
  }, name);
  const text = await readout.textContent();
  await page.getByTestId("world-dock-close").click();
  return text?.trim();
}

async function waitResolution(page, scale, maxDpr, deviceDpr) {
  return page
    .waitForFunction(
      ({ scale, maxDpr, deviceDpr }) => {
        const r = window.venueRenderSnapshot?.().renderResolution;
        if (!r || r.nativeDpr !== deviceDpr || Math.abs(r.scale - scale) > 0.001)
          return false;
        const ratio = Math.min(deviceDpr, maxDpr) * scale;
        return (
          Math.abs(r.pixelRatio - ratio) < 0.002 &&
          Math.abs(r.width - r.cssWidth * ratio) <= 1 &&
          Math.abs(r.height - r.cssHeight * ratio) <= 1 &&
          r.cssWidth === innerWidth &&
          r.cssHeight === innerHeight &&
          r
        );
      },
      { scale, maxDpr, deviceDpr },
    )
    .then((handle) => handle.jsonValue());
}

async function sample(page) {
  return page.evaluate(
    () =>
      new Promise((resolve, reject) => {
        const frames = [];
        const start = performance.now();
        let last = -1;
        let minimumActors = 2;
        const scales = new Set();
        function read(time) {
          const state = window.venueRenderSnapshot?.();
          if (!state?.ready)
            return reject(new Error("World renderer stopped during sampling."));
          if (state.frames !== last) {
            frames.push(time);
            last = state.frames;
            minimumActors = Math.min(minimumActors, state.actors.length);
            scales.add(state.renderResolution.scale);
          }
          if (time - start < 3700) {
            requestAnimationFrame(read);
            return;
          }
          const intervals = frames
            .slice(1)
            .map((value, i) => value - frames[i])
            .sort((a, b) => a - b);
          resolve({
            frames: frames.length,
            fps: (1000 * intervals.length) / (frames.at(-1) - frames[0]),
            frameP95Ms: intervals[Math.ceil(intervals.length * 0.95) - 1],
            minimumActors,
            geometryQuality: state.quality,
            render: state.renderResolution,
            scaleSamples: [...scales],
            drawCalls: state.drawCalls,
            triangles: state.triangles,
          });
        }
        requestAnimationFrame(read);
      }),
  );
}

async function metrics(participants, label) {
  for (let attempt = 1; attempt <= 4; attempt += 1) {
    await ready(participants);
    const samples = await Promise.all(participants.map(({ page }) => sample(page)));
    if (
      samples.every(({ frames, minimumActors }) => frames > 14 && minimumActors === 2)
    ) {
      return Object.fromEntries(
        participants.map(({ key }, i) => [key, { ...samples[i], attempt }]),
      );
    }
  }
  assert.fail(
    label +
      " could not sustain two authenticated rendered avatars for a complete sample.",
  );
}

async function layout(page) {
  return page.evaluate(() => {
    const box = (element) => {
      const { x, y, width, height } = element.getBoundingClientRect();
      return [x, y, width, height];
    };
    const header = document.querySelector("[data-world-hud] header");
    const worldCanvas = document.querySelector('[data-testid="world-play-canvas"]');
    const labels = [...document.querySelectorAll('[data-testid="world-avatar-label"]')]
      .filter((label) => !label.hidden)
      .map((label) => ({ name: label.textContent, rect: box(label) }))
      .sort((a, b) => a.name.localeCompare(b.name));
    const state = window.venueRenderSnapshot();
    const dock = document.querySelector('[data-testid="world-dock"]');
    return {
      canvas: box(worldCanvas),
      header: box(header),
      labels,
      camera: state.camera,
      actors: state.actors.map(({ displayName, x, y, floor, clip }) => ({
        displayName,
        x,
        y,
        floor,
        clip,
      })),
      dockClosed: dock?.hidden === true,
    };
  });
}

async function forceScale(participants, scale) {
  await Promise.all(
    participants.map(({ page }) =>
      page.evaluate((next) => {
        window.setVenueRenderScale(next);
      }, scale),
    ),
  );
}

async function validatePresets(participants, deviceScaleFactor) {
  const result = {};
  for (const preset of fixedPresets) {
    const readouts = await Promise.all(
      participants.map(({ page }) => setPreset(page, preset.name)),
    );
    const sizes = await Promise.all(
      participants.map(({ page }) =>
        waitResolution(page, preset.scale, preset.maxDpr, deviceScaleFactor),
      ),
    );
    result[preset.name] = Object.fromEntries(
      participants.map(({ key }, index) => [
        key,
        {
          readout: readouts[index],
          render: sizes[index],
        },
      ]),
    );
    if (deviceScaleFactor === 1) {
      const byBrowser = await metrics(participants, `preset-${preset.name}`);
      for (const { key } of participants)
        Object.assign(result[preset.name][key], byBrowser[key]);
    }
  }
  return result;
}

async function sampleAuto(participants, deviceScaleFactor, ms) {
  const readouts = await Promise.all(
    participants.map(({ page }) => setPreset(page, "auto")),
  );
  const observed = await Promise.all(
    participants.map(async ({ page }) => {
      const readings = [];
      const start = performance.now();
      do {
        const state = await page.evaluate(() => {
          const value = window.venueRenderSnapshot?.();
          return {
            render: value?.renderResolution,
            frames: value?.frames,
            actors: value?.actors.length,
          };
        });
        readings.push({ elapsedMs: Math.round(performance.now() - start), ...state });
        await pause(450);
      } while (performance.now() - start < ms);
      for (const { render } of readings) {
        assert.ok(
          fixedScales.includes(render.scale),
          "AUTO selects a discrete render scale.",
        );
        assert.equal(render.nativeDpr, deviceScaleFactor);
        assert.ok(render.pixelRatio <= 1.001, "AUTO caps effective DPR at 1.");
        assert.ok(Math.abs(render.pixelRatio - render.scale) < 0.002);
        assert.ok(Math.abs(render.width - viewport.width * render.pixelRatio) <= 1);
        assert.ok(Math.abs(render.height - viewport.height * render.pixelRatio) <= 1);
      }
      return readings;
    }),
  );
  return Object.fromEntries(
    participants.map(({ key }, index) => [
      key,
      {
        readout: readouts[index],
        samples: observed[index],
      },
    ]),
  );
}

async function verifyPointerAndMove(sender, observer) {
  const { page } = sender;
  const pointerAttempts = [];
  evidence.pointerAttempts = pointerAttempts;
  const to = {
    x: Math.ceil(viewport.width / 2) + 25,
    y: Math.ceil(viewport.height / 2),
  };
  await page.evaluate(({ x, y }) => {
    const describe = (element) =>
      element instanceof HTMLElement
        ? { tag: element.tagName, testid: element.dataset.testid }
        : null;
    const trace = [{ event: "hit", target: describe(document.elementFromPoint(x, y)) }];
    window.worldUiPointerTrace = trace;
    for (const event of [
      "pointerdown",
      "pointermove",
      "pointerup",
      "pointercancel",
      "focusin",
      "blur",
    ]) {
      window.addEventListener(
        event,
        (detail) => {
          if (trace.length < 80)
            trace.push({
              event,
              target: describe(detail.target),
              x: detail.clientX,
              y: detail.clientY,
              yaw: window.venueRenderSnapshot()?.camera?.yaw,
            });
        },
        { capture: true },
      );
    }
  }, to);
  let turned = false;
  for (let attempt = 0; attempt < 3 && !turned; attempt += 1) {
    await ready([sender, observer]);
    await page.bringToFront();
    await pause(360);
    const before = await page.evaluate(() => window.venueRenderSnapshot().camera.yaw);
    await page.mouse.move(to.x, to.y);
    await page.mouse.down();
    try {
      await page.mouse.move(to.x + 85, to.y + 16, { steps: 8 });
      await page.waitForFunction(
        (yaw) => Math.abs(window.venueRenderSnapshot().camera.yaw - yaw) > 0.1,
        before,
        { timeout: 2600 },
      );
      turned = true;
    } catch (error) {
      if (error.name !== "TimeoutError") throw error;
    } finally {
      await page.mouse.up();
    }
    pointerAttempts.push({
      turned,
      before,
      after: await page.evaluate(() => window.venueRenderSnapshot().camera.yaw),
      focused: await canvas(page).evaluate(
        (element) => element === document.activeElement,
      ),
    });
  }
  evidence.pointerTrace = await page.evaluate(() => window.worldUiPointerTrace);
  assert.ok(
    turned && pointerAttempts.at(-1)?.focused,
    "50% buffer accepts a trusted canvas drag.",
  );

  const position = (client, id) =>
    client.page.evaluate(
      (actorId) =>
        window.venueRenderSnapshot().actors.find((actor) => actor.id === actorId),
      id,
    );
  const initial = await position(observer, sender.id);
  for (const key of [initial.x > 0 ? "a" : "d", "w"]) {
    await ready([sender, observer]);
    const before = await position(observer, sender.id);
    await canvas(page).focus();
    await page.keyboard.down(key);
    try {
      await pause(720);
    } finally {
      await page.keyboard.up(key);
    }
    try {
      await observer.page.waitForFunction(
        ({ id, x, y }) => {
          const actor = window
            .venueRenderSnapshot()
            ?.actors.find((candidate) => candidate.id === id);
          return actor && Math.hypot(actor.x - x, actor.y - y) > 0.22;
        },
        { id: sender.id, x: before.x, y: before.y },
        { timeout: 3500 },
      );
      return;
    } catch (error) {
      if (error.name !== "TimeoutError") throw error;
    }
  }
  assert.fail("50% buffer must preserve remote movement.");
}

try {
  const anonymous = await fetch(localUrl("/api/venue/world"));
  assert.equal(anonymous.status, 401);
  const participants = await Promise.all([
    openParticipant("chrome", "chrome", "Violet Quality"),
    openParticipant("edge", "msedge", "Teal Quality"),
  ]);
  await ready(participants);
  for (const { key, page, version } of participants) {
    const renderer = await gpu(page);
    assert.ok(renderer, "The performance check needs a real WebGL 2 context.");
    evidence.browser[key] = { version, renderer };
    assert.ok(
      renderer.unmasked && /Intel.*Iris.*Xe.*Direct3D11/i.test(renderer.renderer),
      "This benchmark requires the actual Iris Xe D3D11 venue context.",
    );
    await page.getByTestId("world-header-settings").click();
    assert.equal(await page.getByTestId("world-quality").inputValue(), "auto");
    await page.getByTestId("world-dock-close").click();
  }
  evidence.checks.push(
    "Both normally authenticated browsers start in AUTO and use their recorded WebGL adapters",
  );

  await Promise.all(participants.map(({ page }) => setPreset(page, "high")));
  for (const scale of fixedScales) {
    await forceScale(participants, scale);
    await Promise.all(
      participants.map(({ page }) => waitResolution(page, scale, 1.5, 1)),
    );
    await pause(500);
    const byBrowser = await metrics(participants, `forced-scale-${scale}`);
    for (const { key, page } of participants) {
      assert.equal(byBrowser[key].geometryQuality, "high");
      assert.deepEqual(byBrowser[key].scaleSamples, [scale]);
      const placement = await layout(page);
      assert.deepEqual(placement.canvas, [0, 0, viewport.width, viewport.height]);
      assert.equal(placement.labels.length, 2);
      assert.equal(placement.dockClosed, true);
      assert.ok(
        placement.actors.length === 2 &&
          placement.actors.every(({ clip }) => clip === "Idle"),
      );
      assert.ok(placement.camera, "Record the idle camera for every resolution.");
      Object.assign(byBrowser[key], { layout: placement });
    }
    const percent = Math.round(scale * 100);
    evidence.forcedHighGeometry[percent] = byBrowser;
    await participants[0].page.screenshot({
      path: path.join(output, `world-render-high-geometry-${percent}.png`),
      scale: "css",
    });
    console.log(`Completed forced render scale ${percent}%`);
  }

  for (const { key } of participants) {
    const reference = evidence.forcedHighGeometry[100][key].layout;
    for (const level of Object.values(evidence.forcedHighGeometry)) {
      const layoutAtScale = level[key].layout;
      assert.deepEqual(layoutAtScale.header, reference.header);
      for (const axis of ["yaw", "pitch", "requestedDistance"]) {
        assert.equal(layoutAtScale.camera[axis], reference.camera[axis]);
      }
      for (const [index, label] of level[key].layout.labels.entries()) {
        const expected = reference.labels[index];
        assert.equal(label.name, expected.name);
        assert.ok(
          label.rect.every((value, axis) => Math.abs(value - expected.rect[axis]) <= 2),
        );
      }
    }
  }
  await forceScale(participants, 0.5);
  await Promise.all(participants.map(({ page }) => waitResolution(page, 0.5, 1.5, 1)));
  await verifyPointerAndMove(participants[0], participants[1]);
  evidence.checks.push(
    "HUD and projected names keep their CSS coordinates; pointer camera and peer movement work at 50%",
  );

  await forceScale(participants, null);
  evidence.actualPresetsDpr1 = await validatePresets(participants, 1);
  evidence.autoDpr1 = await sampleAuto(participants, 1, 20_500);
  evidence.actualAutoDpr1 = await metrics(participants, "preset-auto");
  console.log("Completed native DPR 1 presets and live AUTO observation");

  const sessions = await Promise.all(
    participants.map(({ context }) => context.storageState()),
  );
  await Promise.all(participants.map(({ context }) => context.close()));
  for (const [index, client] of participants.entries()) {
    client.context = await browserContext(client.browser, 2, sessions[index]);
  }
  await Promise.all(
    participants.map(async (client) => {
      client.page = await startPage(client.context);
    }),
  );
  await ready(participants);
  evidence.actualPresetsDpr2 = await validatePresets(participants, 2);
  evidence.autoDpr2 = await sampleAuto(participants, 2, 2200);
  evidence.checks.push(
    "High-DPR buffers follow preset caps; AUTO caps DPR at 1 while retaining the CSS viewport",
  );

  await participants[0].page.setViewportSize({ width: 980, height: 640 });
  const resized = await participants[0].page.waitForFunction(() => {
    const value = window.venueRenderSnapshot?.().renderResolution;
    return (
      value?.cssWidth === 980 &&
      value.cssHeight === 640 &&
      value.width > 0 &&
      value.height > 0 &&
      value
    );
  });
  evidence.resized = await resized.jsonValue();
  assert.ok(
    Math.abs(evidence.resized.width / evidence.resized.height - 980 / 640) < 0.01,
  );
  await participants[0].page.goto(localUrl("/venue"), {
    waitUntil: "domcontentloaded",
  });
  await canvas(participants[0].page).waitFor();
  assert.equal(
    await participants[0].page.evaluate(() => typeof window.setVenueRenderScale),
    "undefined",
  );
  evidence.checks.push(
    "Resize preserves buffer aspect; the ordinary authenticated venue has no diagnostic override",
  );
  assert.deepEqual(pageErrors, []);
  assert.deepEqual([...offOrigin], []);
  evidence.status = "PASS";
} catch (error) {
  evidence.error = error.message;
  throw error;
} finally {
  evidence.pageErrors = pageErrors;
  evidence.offOrigin = [...offOrigin];
  await Promise.allSettled(browsers.map((browser) => browser.close()));
  await writeFile(
    path.join(output, "world-render-resolution.json"),
    `${JSON.stringify(evidence, null, 2)}\n`,
  );
}
