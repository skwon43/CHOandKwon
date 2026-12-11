import assert from "node:assert/strict";
import { createHash, randomUUID } from "node:crypto";
import { mkdir, writeFile } from "node:fs/promises";
import path from "node:path";
import { chromium } from "playwright";
import {
  browserTestBase,
  requireIsolatedShowcaseOrigin,
  showcaseAudioSelector,
} from "./showcase-browser-fixture.mjs";

const origin = browserTestBase(process.argv[2]);
requireIsolatedShowcaseOrigin(origin);
assert.equal(process.env.KC_RELEASE_WORLD_TEST_ORIGIN, origin.origin);
const folder = process.env.KC_WORLD_UI_03_EVIDENCE;
assert.ok(folder, "Set a dedicated local evidence directory.");
const phase = process.argv[3] ?? "after";
const capturesOnly = process.argv.includes("--captures-only");
const exercise = phase === "after" && !capturesOnly;
assert.ok(["before", "after"].includes(phase));
await mkdir(folder, { recursive: true });

const desktop = { width: 1440, height: 900 };
const mobile = { width: 390, height: 844 };
const pageErrors = [];
const offOrigin = new Set();
const evidence = { status: "FAIL", phase, desktop, mobile, checks: [], captures: {} };
const url = (route) => new URL(route, origin).href;
const viewportPath = url("/venue?worldDiagnostics=1");
const item = (page, id) => page.getByTestId(id);
const leave = (page) => item(page, "world-header-leave");
const dialog = (page) => page.getByRole("dialog", { name: "Leave the venue?" });
const escapePressed = (page) => page.keyboard.press("Escape");
const player = (page) => page.locator('[data-player="showcase"]');
const stage = (page) => page.getByRole("region", { name: "Now on stage" });
const browsers = [];

async function contextFor(browser, options) {
  const context = await browser.newContext({
    deviceScaleFactor: 1,
    serviceWorkers: "block",
    ...options,
  });
  await context.route("**/*", async (route) => {
    const target = new URL(route.request().url());
    if (
      target.origin === origin.origin ||
      ["data:", "blob:"].includes(target.protocol)
    ) {
      await route.continue();
      return;
    }
    offOrigin.add(target.origin);
    await route.abort();
  });
  await context.routeWebSocket(/.*/, (socket) => {
    if (new URL(socket.url()).host === origin.host) socket.connectToServer();
    else {
      offOrigin.add(new URL(socket.url()).origin);
      socket.close();
    }
  });
  return context;
}

async function signUp(context, name) {
  const id = randomUUID();
  const response = await context.request.post(url("/api/auth/sign-up/email"), {
    headers: { Origin: origin.origin },
    data: {
      name,
      email: `world-ui-03-${id}@example.test`,
      password: `WorldUiLocal!${id}`,
    },
  });
  assert.equal(response.status(), 200);
  const identity = await context.request.get(url("/api/venue/identity"));
  assert.equal(identity.status(), 200);
  const info = await identity.json();
  assert.equal(info.mode, "local");
  assert.deepEqual(info.iceServers, []);
  assert.equal(info.identity.displayName, name);
  const bootstrap = await context.request.get(url("/api/venue/world"));
  assert.deepEqual(await bootstrap.json(), { realtime: null });
  return info.identity.publicId;
}

async function newPage(context) {
  const page = await context.newPage();
  page.setDefaultTimeout(16_000);
  page.on("pageerror", (error) => pageErrors.push(error.message));
  await page.goto(viewportPath, { waitUntil: "domcontentloaded" });
  assert.equal(new URL(page.url()).pathname, "/venue");
  return page;
}

async function ready(page, actors) {
  await item(page, "world-play-canvas").waitFor({ timeout: 45_000 });
  await page.waitForFunction(
    (count) => {
      const scene = window.venueRenderSnapshot?.();
      return (
        scene?.ready &&
        scene.frames > 12 &&
        scene.actors.length === count &&
        document.querySelector('[data-world-connection="connected"]')
      );
    },
    actors,
    { timeout: 45_000 },
  );
  await player(page).waitFor();
  assert.equal(await page.locator(showcaseAudioSelector).count(), 1);
}

async function capture(page, name) {
  const file = `${phase}-${name}.png`;
  const png = await page.screenshot({
    path: path.join(folder, file),
    animations: "disabled",
  });
  evidence.captures[name] = {
    file,
    sha256: createHash("sha256").update(png).digest("hex"),
  };
}

async function dimensions(page) {
  return page.evaluate(() => {
    const rect = (element) => {
      const value = element.getBoundingClientRect();
      return {
        x: value.x,
        y: value.y,
        width: value.width,
        height: value.height,
        area: value.width * value.height,
      };
    };
    const hud = document.querySelector("[data-world-hud]");
    const header = hud.querySelector("header");
    const card = hud.querySelector('section[aria-label="Now on stage"]');
    const scene = window.venueRenderSnapshot();
    const groups = ["world-hud-brand", "world-hud-status", "world-hud-actions"]
      .map((id) => hud.querySelector(`[data-testid="${id}"]`))
      .filter(Boolean)
      .map(rect);
    const root = getComputedStyle(header);
    return {
      viewport: { width: innerWidth, height: innerHeight },
      scroll: {
        width: document.documentElement.scrollWidth,
        height: document.documentElement.scrollHeight,
      },
      header: rect(header),
      headerPaint: {
        background: root.backgroundColor,
        image: root.backgroundImage,
        filter: root.backdropFilter,
      },
      stage: { ...rect(card), title: card.querySelector("h2").textContent.trim() },
      groups,
      actors: scene.actors.length,
      drawingBuffer: scene.drawingBuffer,
      camera: scene.camera,
    };
  });
}

function overlaps(a, b) {
  return (
    a.x < b.x + b.width - 0.5 &&
    b.x < a.x + a.width - 0.5 &&
    a.y < b.y + b.height - 0.5 &&
    b.y < a.y + a.height - 0.5
  );
}

async function verifyLayout(page, targets, centerStatus = false) {
  const layout = await dimensions(page);
  assert.equal(
    layout.groups.length,
    3,
    "The header visibly separates into three groups.",
  );
  assert.equal(layout.headerPaint.background, "rgba(0, 0, 0, 0)");
  assert.equal(layout.headerPaint.image, "none");
  assert.equal(layout.headerPaint.filter, "none");
  assert.equal(layout.scroll.width, layout.viewport.width);
  assert.equal(layout.scroll.height, layout.viewport.height);
  for (const [index, group] of layout.groups.entries()) {
    assert.ok(
      group.x >= -0.2 &&
        group.y >= -0.2 &&
        group.x + group.width <= layout.viewport.width + 0.2,
    );
    assert.ok(!overlaps(group, layout.stage));
    for (const other of layout.groups.slice(index + 1)) {
      assert.ok(!overlaps(group, other), "Header groups cannot overlap.");
    }
  }
  if (centerStatus) {
    const status = layout.groups[1];
    assert.ok(Math.abs(status.x + status.width / 2 - layout.viewport.width / 2) <= 1);
    const [brand] = layout.groups;
    const x = (brand.x + brand.width + status.x) / 2;
    const y = Math.max(brand.y, status.y) + 8;
    assert.equal(
      await page.evaluate(
        ([px, py]) => Boolean(document.elementFromPoint(px, py)?.closest("header")),
        [x, y],
      ),
      false,
    );
  }
  for (const target of targets) {
    const count = await target.count();
    assert.equal(count, 1);
    const hit = await target.boundingBox();
    assert.ok(
      hit?.width >= 44 && hit.height >= 44,
      "Icon controls must retain a 44 by 44 CSS pixel hit area.",
    );
    assert.ok(
      await target.getAttribute("aria-label"),
      "Icon controls have accessible names.",
    );
    if (centerStatus) {
      await target.hover();
      const label = await target.getAttribute("aria-label");
      await target.evaluate((button, expected) => {
        const tip = button.nextElementSibling;
        if (
          tip?.textContent.trim() !== expected ||
          getComputedStyle(tip).visibility !== "visible"
        ) {
          throw new Error(
            "Hover should show the tooltip matching the accessible name.",
          );
        }
      }, label);
    }
  }
  return layout;
}

async function verifySettings(page) {
  const control = item(page, "world-header-settings");
  await control.click();
  const quality = item(page, "world-quality");
  await quality.waitFor();
  const previous = await quality.inputValue();
  await quality.selectOption("low");
  await page.waitForFunction(() => window.venueRenderSnapshot().quality === "low");
  await quality.selectOption(previous);
  await escapePressed(page);
  await item(page, "world-dock").waitFor({ state: "hidden" });
  assert.ok(await control.evaluate((button) => button === document.activeElement));
}

async function openPeerProfile(page, peer) {
  const presence = item(page, "world-hud-status").getByRole("button");
  assert.equal((await presence.textContent()).trim(), "2");
  await presence.click();
  const list = item(page, "world-dock");
  await list.locator("li[data-guest-id]").first().waitFor();
  assert.equal(await list.locator("li[data-guest-id]").count(), 2);
  await list
    .locator(`li[data-guest-id="${peer}"]`)
    .getByTestId("world-roster-user")
    .click();
  const opened = item(page, "world-user-menu");
  await opened.waitFor();
  assert.equal(await opened.getAttribute("data-user-id"), peer);
  await opened.getByRole("button", { name: "View profile", exact: true }).click();
  const details = item(page, "world-music-profile");
  await details.waitFor();
  assert.equal(await details.getAttribute("data-user-id"), peer);
  return details;
}

async function verifyFullscreen(page, peerId) {
  const fullscreen = item(page, "world-toggle-fullscreen");
  assert.equal(await page.evaluate(() => document.fullscreenEnabled), true);
  await fullscreen.click();
  await page.waitForFunction(() =>
    Boolean(
      document.fullscreenElement?.querySelector(
        'canvas[data-testid="world-play-canvas"]',
      ),
    ),
  );
  assert.equal(await fullscreen.getAttribute("aria-pressed"), "true");
  await ready(page, 2);
  assert.ok(
    await player(page).evaluate((element) =>
      document.fullscreenElement.contains(element),
    ),
  );
  const details = await openPeerProfile(page, peerId);
  assert.ok(
    await details.evaluate((element) => document.fullscreenElement.contains(element)),
  );
  await capture(page, "fullscreen-profile");
  await item(page, "world-window-close").click();
  await item(page, "world-dock-close").click();
  await leave(page).click();
  await dialog(page).waitFor();
  await dialog(page).getByRole("button", { name: "Stay in venue" }).click();
  await dialog(page).waitFor({ state: "hidden" });
  assert.ok(
    await page.evaluate(() => Boolean(document.fullscreenElement)),
    "Canceling the leave dialog keeps the viewer in fullscreen.",
  );
  await fullscreen.click();
  await page.waitForFunction(() => !document.fullscreenElement);
  assert.equal(await fullscreen.getAttribute("aria-pressed"), "false");
}

async function assertConfirmedLeave(page, click) {
  const opener = leave(page);
  await opener[click]();
  await dialog(page).waitFor();
  assert.equal(new URL(page.url()).pathname, "/venue");
  const focusSafe = dialog(page).getByRole("button", { name: "Stay in venue" });
  await page.waitForFunction(
    () => document.activeElement?.textContent.trim() === "Stay in venue",
  );
  await focusSafe[click]();
  await dialog(page).waitFor({ state: "hidden" });
  assert.ok(await opener.evaluate((element) => element === document.activeElement));
  assert.equal(new URL(page.url()).pathname, "/venue");
}

const chrome = await chromium.launch({ channel: "chrome" });
browsers.push(chrome);
try {
  let second;
  const first = await contextFor(chrome, { viewport: desktop });
  const id = await signUp(first, "Violet UI");
  const page = await newPage(first);
  await ready(page, 1);
  evidence.browsers = { chrome: chrome.version() };

  const controls = (target) => [
    item(target, "world-header-settings"),
    item(target, "world-toggle-fullscreen"),
    target.getByRole("button", { name: "Leave venue", exact: true }),
  ];
  await stage(page)
    .getByRole("heading", { name: "Waiting for the next set", exact: true })
    .waitFor();
  evidence.desktopLayout =
    phase === "after"
      ? await verifyLayout(page, controls(page), true)
      : await dimensions(page);
  assert.equal(evidence.desktopLayout.actors, 1);
  await page.mouse.move(desktop.width / 2, desktop.height / 2);
  await capture(page, "desktop");
  console.log("Authenticated desktop comparison captured.");

  if (exercise) {
    const edge = await chromium.launch({ channel: "msedge" });
    browsers.push(edge);
    evidence.browsers.edge = edge.version();
    second = await contextFor(edge, { viewport: desktop });
    const peer = await signUp(second, "Teal UI");
    assert.notEqual(id, peer);
    const peerPage = await newPage(second);
    await Promise.all([ready(page, 2), ready(peerPage, 2)]);
    await verifySettings(page);
    await assertConfirmedLeave(page, "click");
    await leave(page).click();
    await dialog(page).waitFor();
    await escapePressed(page);
    await dialog(page).waitFor({ state: "hidden" });
    assert.equal(new URL(page.url()).pathname, "/venue");
    await verifyFullscreen(page, peer);
    await peerPage.close();
    evidence.checks.push(
      "Desktop settings, keyboard cancellation, fullscreen, and quick/detailed profiles.",
    );
  }
  // Both viewport pairs capture the idle showroom before the test track starts.
  const mobileSession = await contextFor(chrome, {
    viewport: mobile,
    isMobile: true,
    hasTouch: true,
    storageState: await first.storageState(),
  });
  await page.close();
  const touch = await newPage(mobileSession);
  await ready(touch, 1);
  await stage(touch)
    .getByRole("heading", { name: "Waiting for the next set", exact: true })
    .waitFor();
  evidence.mobileLayout =
    phase === "after"
      ? await verifyLayout(touch, controls(touch))
      : await dimensions(touch);
  assert.equal(evidence.mobileLayout.actors, 1);
  await capture(touch, "mobile");
  console.log("Authenticated mobile comparison captured.");

  if (exercise) {
    const peerPage = await newPage(second);
    await Promise.all([ready(touch, 2), ready(peerPage, 2)]);
    await touch.setViewportSize({ width: 320, height: 720 });
    await touch.waitForFunction(() => innerWidth === 320);
    evidence.narrowLayout = await verifyLayout(touch, controls(touch));
    await touch.setViewportSize({ width: 844, height: 390 });
    await touch.waitForFunction(() => innerWidth === 844 && innerHeight === 390);
    evidence.landscapeLayout = await verifyLayout(touch, controls(touch));
    await touch.setViewportSize(mobile);
    await assertConfirmedLeave(touch, "tap");
    await leave(touch).tap();
    await dialog(touch).getByRole("link", { name: "Leave venue", exact: true }).tap();
    await touch.waitForURL(url("/"));
    await ready(peerPage, 1);
    assert.equal(
      await peerPage.evaluate(
        (id) => window.venueRenderSnapshot().actors.some((actor) => actor.id === id),
        id,
      ),
      false,
    );
    evidence.checks.push(
      "Portrait and landscape sizing, 390px touch cancellation, confirmed departure and peer removal.",
    );
  }
  assert.deepEqual(pageErrors, []);
  assert.deepEqual([...offOrigin], []);
  evidence.status = "PASS";
} catch (error) {
  evidence.failure = String(error.stack ?? error).replaceAll(
    origin.origin,
    "<loopback>",
  );
  throw error;
} finally {
  await Promise.allSettled(browsers.map((browser) => browser.close()));
  evidence.pageErrors = pageErrors;
  evidence.offOrigin = [...offOrigin];
  await writeFile(
    path.join(folder, `${phase}-browser.json`),
    `${JSON.stringify(evidence, null, 2)}\n`,
  );
}
