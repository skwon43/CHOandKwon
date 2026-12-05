import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { mkdir, readFile, writeFile } from "node:fs/promises";
import path from "node:path";
import { setTimeout as pause } from "node:timers/promises";
import { chromium } from "playwright";
import {
  browserTestBase,
  requireIsolatedShowcaseOrigin,
  showcaseAudioSelector,
} from "./showcase-browser-fixture.mjs";

const base = browserTestBase(process.argv[2]);
requireIsolatedShowcaseOrigin(base);
assert.equal(process.env.KC_RELEASE_WORLD_TEST_ORIGIN, base.origin);
const directory = process.env.KC_RELEASE_WORLD_EVIDENCE;
assert.ok(directory, "Use a dedicated local evidence directory.");
await mkdir(directory, { recursive: true });

const baselineOnly = process.env.KC_WORLD_UI_BASELINE_ONLY === "1";
const presenceOnly = process.env.KC_WORLD_UI_PRESENCE_ONLY === "1";
assert.ok(!(baselineOnly && presenceOnly), "Select one test mode.");
const viewport = { width: 1450, height: 760 };
const url = (pathname) => new URL(pathname, base).href;
const diagnosticsPage = url("/venue?worldDiagnostics=1");
const canvas = (page) => page.getByTestId("world-play-canvas");
const world = (page) => page.locator('[data-world-preview="true"]');
const button = (page, panel) => page.getByTestId(`world-panel-${panel}`);
const dock = (page) => page.getByTestId("world-dock");
const browsers = [];
const offOrigin = new Set();
const pageErrors = [];
const evidence = {
  status: "FAIL",
  viewport,
  baselineOnly,
  checks: [],
  sampleWindows: {},
};

async function openBrowser(browserChannel, nickname) {
  const browser = await chromium.launch({ channel: browserChannel });
  browsers.push(browser);
  const context = await browser.newContext({
    viewport,
    deviceScaleFactor: 1,
    serviceWorkers: "block",
  });
  await context.route("**/*", async (route) => {
    const target = new URL(route.request().url());
    if (target.origin === base.origin || ["data:", "blob:"].includes(target.protocol)) {
      await route.continue();
      return;
    }
    offOrigin.add(target.origin);
    await route.abort();
  });
  await context.routeWebSocket(/.*/, (socket) => {
    const target = new URL(socket.url());
    if (target.host === base.host) socket.connectToServer();
    else {
      offOrigin.add(target.origin);
      socket.close();
    }
  });
  const id = randomUUID();
  const signup = await context.request.post(url("/api/auth/sign-up/email"), {
    headers: { Origin: base.origin },
    data: {
      name: nickname,
      email: `world-ui-${id}@example.test`,
      password: `LocalWorldUi!${id}`,
    },
  });
  assert.equal(
    signup.status(),
    200,
    "Register the account in the isolated local fixture.",
  );
  const identity = await context.request.get(url("/api/venue/identity"));
  assert.equal(identity.status(), 200);
  const profile = await identity.json();
  assert.equal(profile.mode, "local");
  assert.deepEqual(profile.iceServers, []);
  assert.equal(profile.identity.displayName, nickname);
  const bootstrap = await context.request.get(url("/api/venue/world"));
  assert.equal(bootstrap.status(), 200);
  assert.deepEqual(await bootstrap.json(), { realtime: null });
  const page = await context.newPage();
  page.setDefaultTimeout(18_000);
  page.on("pageerror", (error) => pageErrors.push(error.message));
  return { id: profile.identity.publicId, page, version: browser.version() };
}

async function ready(page) {
  await canvas(page).waitFor({ timeout: 35_000 });
  await page.waitForFunction(
    () => {
      const state = window.venueRenderSnapshot?.();
      return state?.ready && state.frames > 0 && state.actors.length === 2;
    },
    null,
    { timeout: 35_000 },
  );
}

async function renderSize(page) {
  return canvas(page).evaluate((element) => {
    const bounds = element.getBoundingClientRect();
    return {
      css: [bounds.width, bounds.height],
      buffer: [element.width, element.height],
      viewport: [innerWidth, innerHeight],
      body: [
        document.documentElement.scrollWidth,
        document.documentElement.scrollHeight,
      ],
      fullscreen: Boolean(document.fullscreenElement?.contains(element)),
      webgl2: Boolean(element.getContext("webgl2")),
    };
  });
}

async function frameMetrics(page) {
  return page.evaluate(
    () =>
      new Promise((resolve, reject) => {
        const beginning = performance.now();
        const received = [];
        let previousFrame = -1;
        let actors = 2;
        function sample(timestamp) {
          const state = window.venueRenderSnapshot?.();
          if (!state?.ready) return reject(new Error("The world renderer stopped."));
          if (previousFrame !== state.frames) {
            received.push(timestamp);
            previousFrame = state.frames;
            actors = Math.min(actors, state.actors.length);
          }
          if (timestamp - beginning < 3500) {
            requestAnimationFrame(sample);
            return;
          }
          const intervals = received
            .slice(1)
            .map((time, index) => time - received[index]);
          intervals.sort((a, b) => a - b);
          resolve({
            frames: received.length,
            fps: (intervals.length * 1000) / (received.at(-1) - received[0]),
            frameP95Ms: intervals[Math.ceil(intervals.length * 0.95) - 1],
            drawCalls: state.drawCalls,
            triangles: state.triangles,
            actors,
            buffer: state.drawingBuffer,
          });
        }
        requestAnimationFrame(sample);
      }),
  );
}

async function measurePair(pages, label) {
  const windows = [];
  evidence.sampleWindows[label] = windows;
  for (let attempt = 0; attempt < 4; attempt += 1) {
    await Promise.all(pages.map(ready));
    const measurements = await Promise.all(pages.map(frameMetrics));
    windows.push(measurements);
    if (measurements.every(({ actors, frames }) => actors === 2 && frames >= 15)) {
      return measurements;
    }
  }
  assert.fail(`${label} could not hold two rendered actors for a full 3.5 s sample`);
}

async function fitDrawingBuffer(page, target) {
  for (let attempt = 0; attempt < 3; attempt += 1) {
    const size = await renderSize(page);
    if (size.buffer.every((dimension, index) => dimension === target[index])) break;
    await page.setViewportSize({
      width: Math.max(360, Math.round(size.viewport[0] + target[0] - size.buffer[0])),
      height: Math.max(320, Math.round(size.viewport[1] + target[1] - size.buffer[1])),
    });
    await pause(300);
  }
}

async function assertClosed(page) {
  await dock(page).waitFor({ state: "hidden" });
  for (const panel of ["roster", "schedule", "settings", "chat"]) {
    assert.equal(await button(page, panel).getAttribute("aria-expanded"), "false");
  }
}

async function closePanel(page, name) {
  await page.getByTestId("world-dock-close").click();
  await assertClosed(page);
  assert.equal(
    await button(page, name).evaluate((element) => element === document.activeElement),
    true,
  );
}

async function actor(page, id) {
  const found = await page.evaluate(
    (publicId) =>
      window
        .venueRenderSnapshot?.()
        .actors.find(({ id: actorId }) => actorId === publicId),
    id,
  );
  assert.ok(found, "The renderer must retain both actors.");
  return found;
}

const distance = (from, to) => Math.hypot(from.x - to.x, from.y - to.y);

async function hold(page, key, milliseconds) {
  await page.keyboard.down(key);
  try {
    await pause(milliseconds);
  } finally {
    await page.keyboard.up(key);
  }
}

async function verifyRemoteMove(sender, receiver, id) {
  await canvas(sender).focus();
  const before = await actor(receiver, id);
  const local = await actor(sender, id);
  await hold(sender, local.x > 0 ? "a" : "d", 650);
  await receiver.waitForFunction(
    ({ id, x, y, heading }) => {
      const guest = window
        .venueRenderSnapshot?.()
        .actors.find((entry) => entry.id === id);
      if (!guest?.target) return false;
      const change = (a, b) => Math.abs(Math.atan2(Math.sin(a - b), Math.cos(a - b)));
      return (
        Math.hypot(guest.x - x, guest.y - y) > 0.25 &&
        change(guest.target.heading, heading) > 0.35 &&
        change(guest.heading, heading) > 0.35 &&
        change(guest.heading, guest.target.heading) < 0.3
      );
    },
    { id, x: before.x, y: before.y, heading: before.heading },
  );
  const after = await actor(receiver, id);
  evidence.remoteMove = {
    distanceMeters: distance(before, after),
    headingBefore: before.heading,
    renderedHeadingAfter: after.heading,
    authoritativeHeadingAfter: after.target.heading,
  };
  evidence.checks.push(
    "Rendered peer movement and rotation converge to the authoritative update",
  );
}

async function verifyLeaveRejoin(leaver, observer) {
  const rosterEntry = (page) => page.locator(`li[data-guest-id="${leaver.id}"]`);
  await leaver.page.getByRole("link", { name: "Leave venue", exact: true }).click();
  await leaver.page.waitForURL(url("/"));
  await observer.page.waitForFunction((leaverId) => {
    const world = window.venueRenderSnapshot?.();
    return (
      world?.actors.length === 1 && world.actors.every(({ id }) => id !== leaverId)
    );
  }, leaver.id);
  await rosterEntry(observer.page).waitFor({ state: "detached" });
  await leaver.page.goto(diagnosticsPage, { waitUntil: "domcontentloaded" });
  await Promise.all([ready(leaver.page), ready(observer.page)]);
  assert.equal(await rosterEntry(observer.page).count(), 1);
  assert.equal(await rosterEntry(leaver.page).getAttribute("data-local"), "true");
  evidence.checks.push(
    "Leave removes the peer; rejoining restores the same identity exactly once without a fresh login",
  );
}

try {
  const gated = await fetch(url("/api/venue/world"));
  assert.equal(gated.status, 401, "The isolated World API still requires a session.");
  const [left, right] = await Promise.all([
    openBrowser("chrome", "Violet UI"),
    openBrowser("msedge", "Teal UI"),
  ]);
  const pages = [left.page, right.page];
  evidence.browsers = { chrome: left.version, edge: right.version };
  await Promise.all(
    pages.map((page) => page.goto(diagnosticsPage, { waitUntil: "domcontentloaded" })),
  );
  await Promise.all(pages.map(ready));
  const fullCanvas = await Promise.all(pages.map(renderSize));
  evidence.fullCanvas = fullCanvas;
  const [chrome, edge] = pages;
  assert.ok(fullCanvas.every(({ webgl2 }) => webgl2));
  if (!presenceOnly) {
    const [chromeFps, edgeFps] = await measurePair(pages, "same-viewport");
    evidence.performance = { chrome: chromeFps, edge: edgeFps };
  }
  if (baselineOnly) {
    evidence.checks.push(
      "Two signed-in browser users rendered the baseline at the default high quality",
    );
  } else if (presenceOnly) {
    await verifyRemoteMove(chrome, edge, left.id);
    await verifyLeaveRejoin(left, right);
  } else {
    assert.ok(
      fullCanvas.every(
        ({ css, viewport: outer, webgl2 }) =>
          webgl2 && css.every((size, index) => size >= outer[index] * 0.95),
      ),
      "The default venue should be an immersive WebGL canvas.",
    );
    await Promise.all(pages.map(assertClosed));
    evidence.spawnLabels = await Promise.all(
      pages.map(async (page) => {
        await page.waitForFunction(() => {
          const header = document.querySelector("[data-world-hud] header");
          const labels = [
            ...document.querySelectorAll('[data-testid="world-avatar-label"]'),
          ];
          if (!header || labels.length !== 2) return false;
          const bottom = header.getBoundingClientRect().bottom;
          return labels.every((label) => {
            const rect = label.getBoundingClientRect();
            return rect.height > 0 && rect.top >= bottom - 0.5;
          });
        });
        return page.evaluate(() => ({
          headerBottom: document
            .querySelector("[data-world-hud] header")
            .getBoundingClientRect().bottom,
          labels: [
            ...document.querySelectorAll('[data-testid="world-avatar-label"]'),
          ].map((label) => ({
            name: label.textContent,
            top: label.getBoundingClientRect().top,
          })),
        }));
      }),
    );
    evidence.checks.push("Both projected nicknames clear the HUD header at spawn");
    const player = world(chrome).locator('[data-player="showcase"]');
    await player.waitFor();
    const audio = chrome.locator(showcaseAudioSelector);
    assert.equal(
      await audio.count(),
      1,
      "The immersive HUD uses the existing single audio engine.",
    );
    const originalAudio = await audio.elementHandle();
    assert.ok(originalAudio);
    assert.equal(
      await audio.evaluate((element) => element.paused && !element.currentSrc),
      true,
    );
    evidence.checks.push(
      "Default HUD panels are closed and the WebGL room is visible on both browsers",
    );
    await chrome.screenshot({ path: path.join(directory, "world-ui-default.png") });

    const baselineFile = process.env.KC_WORLD_UI_BASELINE_REPORT;
    if (baselineFile) {
      const { chrome: chromeFps, edge: edgeFps } = evidence.performance;
      const baseline = JSON.parse(await readFile(baselineFile, "utf8"));
      const historicalHigh = baseline.performance.high;
      const before = historicalHigh
        ? {
            chrome: {
              ...historicalHigh.chrome,
              buffer: historicalHigh.chromeRender.drawingBuffer,
            },
            edge: {
              ...historicalHigh.edge,
              buffer: historicalHigh.edgeRender.drawingBuffer,
            },
          }
        : baseline.performance;
      evidence.viewportComparison = {
        equalViewport: JSON.stringify(baseline.viewport) === JSON.stringify(viewport),
        chrome: { before: before.chrome, after: chromeFps },
        edge: { before: before.edge, after: edgeFps },
      };
      const target = [before.chrome.buffer, before.edge.buffer];
      await Promise.all(
        pages.map((page, index) => fitDrawingBuffer(page, target[index])),
      );
      const matched = await measurePair(pages, "same-drawing-buffer");
      evidence.matchedPerformance = {
        limitation: historicalHigh
          ? "Historical browser runs use the same renderer and quality, but can have different camera poses."
          : "The candidate viewport was resized to match the baseline drawing buffer at high quality.",
        chrome: {
          before: {
            fps: before.chrome.fps,
            frameP95Ms: before.chrome.frameP95Ms,
            buffer: target[0],
          },
          after: matched[0],
        },
        edge: {
          before: {
            fps: before.edge.fps,
            frameP95Ms: before.edge.frameP95Ms,
            buffer: target[1],
          },
          after: matched[1],
        },
      };
      await Promise.all(pages.map((page) => page.setViewportSize(viewport)));
    }
    console.log("Chrome and Edge FPS sampling complete");

    await button(chrome, "roster").click();
    await dock(chrome).getByText("Teal UI", { exact: true }).waitFor();
    assert.equal(await dock(chrome).locator("li[data-guest-id]").count(), 2);
    assert.equal(await button(chrome, "roster").getAttribute("aria-expanded"), "true");
    await chrome.screenshot({ path: path.join(directory, "world-ui-roster.png") });
    await closePanel(chrome, "roster");
    await button(chrome, "schedule").click();
    await dock(chrome)
      .getByRole("heading", { name: "Schedule", exact: true })
      .waitFor();
    await chrome.keyboard.press("Escape");
    await assertClosed(chrome);
    assert.equal(
      await button(chrome, "schedule").evaluate(
        (element) => element === document.activeElement,
      ),
      true,
    );
    await button(chrome, "chat").click();
    await dock(chrome)
      .getByText("Chat is unavailable in this preview.", { exact: true })
      .waitFor();
    assert.equal(await dock(chrome).getByRole("textbox").count(), 0);
    assert.equal(await dock(chrome).getByRole("button", { name: /send/i }).count(), 0);
    await closePanel(chrome, "chat");
    evidence.checks.push(
      "Roster and schedule toggle separately and chat shows a non-interactive placeholder",
    );

    await button(chrome, "settings").click();
    const quality = chrome.getByTestId("world-quality");
    await quality.waitFor();
    const before = await actor(chrome, left.id);
    await quality.focus();
    await hold(chrome, "w", 650);
    assert.ok(
      distance(before, await actor(chrome, left.id)) < 0.12,
      "WASD must not move the avatar while using HUD controls.",
    );
    await canvas(chrome).focus();
    await hold(chrome, "w", 650);
    assert.ok(
      distance(before, await actor(chrome, left.id)) < 0.12,
      "The open dock must suppress WASD even if focus reaches the canvas.",
    );
    await quality.selectOption("low");
    await chrome.waitForFunction(
      () => window.venueRenderSnapshot?.().quality === "low",
    );
    await chrome.getByTestId("world-toggle-lite").click();
    await world(chrome).locator('[data-venue-mode="lite"]').waitFor();
    assert.equal(await canvas(chrome).count(), 0);
    assert.equal(
      await world(chrome).getAttribute("data-world-connection"),
      "connected",
    );
    await chrome.getByTestId("world-toggle-lite").click();
    await ready(chrome);
    assert.equal(await quality.inputValue(), "low");
    await quality.selectOption("high");
    await chrome.waitForFunction(
      () => window.venueRenderSnapshot?.().quality === "high",
    );
    await closePanel(chrome, "settings");
    await verifyRemoteMove(chrome, edge, left.id);
    evidence.checks.push(
      "Focused HUD suppresses WASD, and focused 3D play syncs movement to Edge at the same room",
    );

    const fullscreen = chrome.getByTestId("world-toggle-fullscreen");
    await fullscreen.waitFor();
    if (await chrome.evaluate(() => document.fullscreenEnabled)) {
      await fullscreen.click();
      await chrome.waitForFunction(() =>
        document.fullscreenElement?.querySelector("canvas"),
      );
      evidence.fullscreen = await renderSize(chrome);
      assert.equal(evidence.fullscreen.fullscreen, true);
      assert.equal(
        await player.evaluate((element) =>
          document.fullscreenElement?.contains(element),
        ),
        true,
      );
      await fullscreen.click();
      await chrome.waitForFunction(() => !document.fullscreenElement);
      evidence.checks.push(
        "Native fullscreen contains the 3D canvas and exits cleanly",
      );
    } else {
      evidence.fullscreen = { unavailable: true };
    }

    await chrome.setViewportSize({ width: 390, height: 740 });
    await chrome.waitForFunction(() => {
      const element = document.querySelector('canvas[data-testid="world-play-canvas"]');
      return element && element.clientWidth <= 390 && element.height > element.width;
    });
    evidence.narrowCanvas = await renderSize(chrome);
    assert.equal(evidence.narrowCanvas.body[0], 390);
    const [bufferWidth, bufferHeight] = evidence.narrowCanvas.buffer;
    const [cssWidth, cssHeight] = evidence.narrowCanvas.css;
    assert.ok(Math.abs(bufferWidth / bufferHeight - cssWidth / cssHeight) < 0.04);
    await button(chrome, "settings").click();
    await chrome.screenshot({
      path: path.join(directory, "world-ui-narrow-settings.png"),
    });
    evidence.checks.push(
      "Narrow viewport resizes the canvas buffer without horizontal overflow",
    );
    assert.equal(
      await originalAudio.evaluate(
        (element, selector) => element === document.querySelector(selector),
        showcaseAudioSelector,
      ),
      true,
      "HUD, graphics and fullscreen transitions must keep the original audio element mounted.",
    );
    evidence.checks.push(
      "The existing audio engine remains mounted across HUD and fullscreen transitions",
    );
    await closePanel(chrome, "settings");
    await verifyLeaveRejoin(left, right);
  }
  assert.deepEqual([...offOrigin], []);
  assert.deepEqual(pageErrors, []);
  evidence.status = "PASS";
} catch (error) {
  evidence.error = error.message;
  throw error;
} finally {
  evidence.offOrigin = [...offOrigin];
  evidence.pageErrors = pageErrors;
  await Promise.allSettled(browsers.map((browser) => browser.close()));
  await writeFile(
    path.join(
      directory,
      baselineOnly
        ? "world-venue-baseline.json"
        : presenceOnly
          ? "world-venue-presence.json"
          : "world-venue-ui.json",
    ),
    `${JSON.stringify(evidence, null, 2)}\n`,
  );
}
