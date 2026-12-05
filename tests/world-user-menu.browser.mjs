import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { mkdir, writeFile } from "node:fs/promises";
import path from "node:path";
import { setTimeout as pause } from "node:timers/promises";
import { chromium, expect } from "playwright/test";
import sharp from "sharp";
import {
  browserTestBase,
  requireIsolatedShowcaseOrigin,
  seedActiveShowcase,
  showcaseAudioSelector,
} from "./showcase-browser-fixture.mjs";

const base = browserTestBase(process.argv[2]);
requireIsolatedShowcaseOrigin(base);
const directory = process.env.KC_WORLD_USER_MENU_EVIDENCE;
assert.ok(directory, "Use a dedicated local evidence directory.");
await mkdir(directory, { recursive: true });
const baseline = process.argv.includes("--baseline");
const viewport = { width: 1450, height: 760 };
const displayName = "Stage Guest";
const url = (route) => new URL(route, base).href;
const canvas = (page) => page.getByTestId("world-play-canvas");
const menu = (page) => page.getByTestId("world-user-menu");
const label = (page, id) =>
  page.locator(`[data-testid="world-avatar-label"][data-guest-id="${id}"]`);
const guest = (page, id) => page.locator(`[data-guest-id="${id}"][data-local]`);
const clients = [];
const offOrigin = new Set();
const pageErrors = [];
const evidence = { status: "FAIL", baseline, viewport, checks: [], performance: {} };

async function session(channel, fixture) {
  const browser = await chromium.launch({ channel });
  const client = { browser, channel, version: browser.version() };
  clients.push(client);
  const context = await browser.newContext({
    viewport,
    deviceScaleFactor: 1,
    serviceWorkers: "block",
  });
  await context.route("**/*", (route) => {
    const target = new URL(route.request().url());
    if (target.origin === base.origin || ["data:", "blob:"].includes(target.protocol))
      return route.continue();
    offOrigin.add(target.origin);
    return route.abort();
  });
  await context.routeWebSocket(/.*/, (socket) => {
    const target = new URL(socket.url());
    if (target.host === base.host) return socket.connectToServer();
    offOrigin.add(target.origin);
    socket.close();
  });
  const token = randomUUID();
  const email = `world-user-menu-${token}@example.test`;
  const signup = await context.request.post(url("/api/auth/sign-up/email"), {
    headers: { Origin: base.origin },
    data: { name: displayName, email, password: `LocalMenu!${token}` },
    timeout: 45_000,
  });
  assert.equal(signup.status(), 200);
  if (!baseline) {
    const profile = await context.request.put(url("/api/profile"), {
      headers: { Origin: base.origin },
      data: { displayName, ...fixture, timeZone: "Asia/Seoul", preferredLocale: "en" },
      timeout: 45_000,
    });
    assert.equal(profile.status(), 200);
  }
  const response = await context.request.get(url("/api/venue/identity"));
  assert.equal(response.status(), 200);
  const profile = await response.json();
  assert.equal(profile.mode, "local");
  assert.equal(profile.identity.displayName, displayName);
  const page = await context.newPage();
  page.setDefaultTimeout(18_000);
  page.on("pageerror", (error) => pageErrors.push(error.message));
  Object.assign(client, {
    context,
    page,
    id: profile.identity.publicId,
    email,
    fixture,
  });
  return client;
}

const artworkPath = (id) => `/api/media/artist-avatar/${id}`;

async function uploadArtwork(client) {
  const art =
    Buffer.from(`<svg xmlns="http://www.w3.org/2000/svg" width="600" height="600" viewBox="0 0 100 100">
    <defs><radialGradient id="halo"><stop stop-color="#9777e0"/><stop offset="1" stop-color="#202b49"/></radialGradient></defs>
    <rect width="100" height="100" fill="url(#halo)"/>
    <circle cx="50" cy="51" r="35" fill="none" stroke="#b7f3ea" stroke-opacity=".55"/>
    <circle cx="50" cy="42" r="15" fill="#e5cec9"/>
    <path d="M19 92c0-21 11-36 31-36s31 15 31 36" fill="#253143"/>
  </svg>`);
  const buffer = await sharp(art).png().toBuffer();
  const response = await client.context.request.put(url(artworkPath(client.id)), {
    headers: { Origin: base.origin },
    multipart: {
      crop: JSON.stringify({ x: 0, y: 0, width: 600, height: 600 }),
      rightsConfirmed: "true",
      file: { name: "menu-avatar.png", mimeType: "image/png", buffer },
    },
    timeout: 45_000,
  });
  assert.ok(response.ok(), `Could not prepare public image: ${response.status()}`);
}

async function ready(page, participants = 2) {
  await canvas(page).waitFor({ timeout: 45_000 });
  await page.waitForFunction(
    (count) => {
      const state = window.venueRenderSnapshot?.();
      return state?.ready && state.frames > 10 && state.actors.length === count;
    },
    participants,
    { timeout: 60_000 },
  );
}

async function balanced(page) {
  await page.getByTestId("world-panel-settings").click();
  await page.getByTestId("world-quality").selectOption("balanced");
  await page.getByTestId("world-dock-close").click();
  await page.waitForFunction(
    () => window.venueRenderSnapshot().renderResolution?.scale === 0.65,
  );
}

function sampleFrames(page) {
  return page.evaluate(
    () =>
      new Promise((resolve) => {
        const start = performance.now();
        const stamps = [];
        let frames = -1;
        let actors = 2;
        function sample(time) {
          const state = window.venueRenderSnapshot();
          if (state.frames !== frames) stamps.push(time);
          frames = state.frames;
          actors = Math.min(actors, state.actors.length);
          if (time - start < 3_500) {
            requestAnimationFrame(sample);
            return;
          }
          const intervals = stamps
            .slice(1)
            .map((stamp, index) => stamp - stamps[index])
            .sort((a, b) => a - b);
          resolve({
            fps: (intervals.length * 1_000) / (stamps.at(-1) - stamps[0]),
            frameP95Ms: intervals[Math.ceil(intervals.length * 0.95) - 1],
            frames: stamps.length,
            actors,
            buffer: state.drawingBuffer,
            drawCalls: state.drawCalls,
            triangles: state.triangles,
          });
        }
        requestAnimationFrame(sample);
      }),
  );
}

async function benchmark(records) {
  const reads = [[], []];
  const rejected = [];
  for (let run = 0; run < 6 && reads[0].length < 3; run++) {
    await Promise.all(clients.map(({ page }) => ready(page)));
    const pair = await Promise.all(clients.map(({ page }) => sampleFrames(page)));
    if (!pair.every(({ actors, frames }) => actors === 2 && frames > 10)) {
      rejected.push(pair);
      continue;
    }
    for (const [index, metrics] of pair.entries()) reads[index].push(metrics);
  }
  assert.equal(
    reads[0].length,
    3,
    `Need three valid two-actor runs: ${JSON.stringify(rejected)}`,
  );
  const median = (readings, metric) =>
    readings.map((reading) => reading[metric]).sort((a, b) => a - b)[1];
  for (const [index, client] of clients.entries()) {
    const samples = reads[index];
    const gpu = await canvas(client.page).evaluate((element) => {
      const gl = element.getContext("webgl2");
      const debug = gl.getExtension("WEBGL_debug_renderer_info");
      return gl.getParameter(debug?.UNMASKED_RENDERER_WEBGL ?? gl.RENDERER);
    });
    records[client.channel] = {
      browser: client.version,
      gpu,
      medianFps: median(samples, "fps"),
      medianFrameP95Ms: median(samples, "frameP95Ms"),
      samples,
    };
  }
}

const state = (page) => page.evaluate(() => window.venueRenderSnapshot());

async function move(page, key, duration) {
  await canvas(page).focus();
  await page.keyboard.down(key);
  try {
    await pause(duration);
  } finally {
    await page.keyboard.up(key);
  }
}

async function anchor(page, id) {
  const result = await page.waitForFunction(
    (publicId) => {
      const point = window
        .venueRenderSnapshot(true)
        .actors.find((actor) => actor.id === publicId)?.pickAnchor;
      const element = point && document.elementFromPoint(point.x, point.y);
      return element?.matches('[data-testid="world-play-canvas"]') ? point : null;
    },
    id,
    { timeout: 10_000 },
  );
  return result.jsonValue();
}

async function clickMovingLabel(page, id) {
  const result = await page.waitForFunction((publicId) => {
    const element = document.querySelector(
      `[data-testid="world-avatar-label"][data-guest-id="${publicId}"]`,
    );
    if (!(element instanceof HTMLButtonElement) || element.hidden) return null;
    const box = element.getBoundingClientRect();
    const point = { x: box.x + box.width / 2, y: box.y + box.height / 2 };
    return document.elementFromPoint(point.x, point.y) === element ? point : null;
  }, id);
  const point = await result.jsonValue();
  await page.mouse.click(point.x, point.y);
}

async function expectSelection(page, id) {
  await expect(menu(page)).toHaveCount(1);
  await expect(menu(page)).toHaveAttribute("data-user-id", id);
  await expect(menu(page)).toBeVisible();
  await expect(menu(page)).toContainText(displayName);
  await expect(menu(page)).toContainText("Audience");
  await expect(menu(page)).toContainText("Online in SUBLEVEL 01");
  await page.waitForFunction(
    (publicId) => window.venueRenderSnapshot().selection?.selectedId === publicId,
    id,
  );
}

async function noSelection(page) {
  await expect(menu(page)).toHaveCount(0);
  await page.waitForFunction(() => {
    const selection = window.venueRenderSnapshot().selection;
    return selection?.selectedId === null && !selection.ringVisible;
  });
}

async function expectPlacement(page) {
  return menu(page)
    .evaluate((element) => {
      const box = element.getBoundingClientRect();
      const overlaps = [
        ...document.querySelectorAll("[data-world-user-menu-avoid]"),
      ].flatMap((obstacle) => {
        const rect = obstacle.getBoundingClientRect();
        if (
          !rect.width ||
          !rect.height ||
          !obstacle.getClientRects().length ||
          getComputedStyle(obstacle).visibility === "hidden"
        )
          return [];
        const width = Math.min(box.right, rect.right) - Math.max(box.left, rect.left);
        const height = Math.min(box.bottom, rect.bottom) - Math.max(box.top, rect.top);
        if (width <= 1 || height <= 1) return [];
        return [
          {
            tag: obstacle.tagName,
            testId: obstacle.getAttribute("data-testid"),
            width,
            height,
          },
        ];
      });
      return { box: box.toJSON(), width: innerWidth, height: innerHeight, overlaps };
    })
    .then((geometry) => {
      const { box, width, height, overlaps } = geometry;
      assert.ok(
        box.left >= 0 &&
          box.top >= 0 &&
          box.right <= width + 1 &&
          box.bottom <= height + 1,
        JSON.stringify(geometry),
      );
      assert.deepEqual(overlaps, []);
      return geometry;
    });
}

async function cameraDrag(page) {
  const before = (await state(page)).camera.yaw;
  await page.mouse.move(845, 450);
  await page.mouse.down();
  try {
    await page.mouse.move(868, 450, { steps: 5 });
  } finally {
    await page.mouse.up();
  }
  await page.waitForFunction(
    (yaw) => Math.abs(window.venueRenderSnapshot().camera.yaw - yaw) > 0.07,
    before,
  );
}

async function noMenuAt(page, point) {
  const before = (await state(page)).camera.yaw;
  await page.mouse.click(point.x, point.y, { button: "right" });
  await noSelection(page);
  assert.equal((await state(page)).camera.yaw, before);
}

async function verifyDesktop(first, second) {
  const { page } = first;
  await Promise.all([move(page, "w", 1_250), move(second.page, "w", 1_850)]);
  const positions = await state(page);
  const own = positions.actors.find(({ id }) => id === first.id);
  const peer = positions.actors.find(({ id }) => id === second.id);
  assert.ok(Math.hypot(own.x - peer.x, own.y - peer.y) > 0.3);
  await cameraDrag(page);
  await noMenuAt(page, await anchor(page, first.id));
  await noMenuAt(page, { x: 730, y: 185 });
  const point = await anchor(page, second.id);
  await page.mouse.move(point.x, point.y);
  await page.waitForFunction(
    (id) => window.venueRenderSnapshot().selection?.hoveredId === id,
    second.id,
  );
  assert.equal(
    await canvas(page).evaluate((element) => getComputedStyle(element).cursor),
    "pointer",
  );
  const appearance = () =>
    canvas(page).evaluate((element) => {
      const style = getComputedStyle(element);
      return { opacity: style.opacity, filter: style.filter };
    });
  const beforeAppearance = await appearance();
  const hoverPerformance = await sampleFrames(page);
  const yaw = (await state(page)).camera.yaw;
  await page.mouse.click(point.x, point.y, { button: "right" });
  await expectSelection(page, second.id);
  assert.equal((await state(page)).camera.yaw, yaw);
  await page.waitForFunction(() => window.venueRenderSnapshot().selection?.ringVisible);
  const image = menu(page).locator('img[data-artwork-state="ready"]');
  await image.waitFor();
  const source = await image.evaluate((element) => ({
    url: element.currentSrc,
    width: element.naturalWidth,
  }));
  assert.equal(source.url, url(artworkPath(second.id)));
  assert.equal(source.width, 512);
  assert.deepEqual(await appearance(), beforeAppearance);
  evidence.selectedRingPerformance = {
    hover: hoverPerformance,
    selected: await sampleFrames(page),
  };
  evidence.desktop = await expectPlacement(page);
  assert.ok(evidence.desktop.box.width >= 240 && evidence.desktop.box.width <= 260);
  assert.ok(evidence.desktop.box.height >= 180 && evidence.desktop.box.height <= 220);
  await page.screenshot({
    path: path.join(directory, "world-user-menu-desktop.png"),
    scale: "css",
  });
  const peerBefore = (await state(page)).actors.find(({ id }) => id === second.id);
  await move(second.page, "a", 220);
  await page.waitForFunction(({ x, y, id }) => {
    const actor = window.venueRenderSnapshot().actors.find((item) => item.id === id);
    return actor && Math.hypot(actor.x - x, actor.y - y) > 0.2;
  }, peerBefore);
  const fixed = await menu(page).boundingBox();
  assert.ok(
    Math.abs(fixed.x - evidence.desktop.box.x) < 1 &&
      Math.abs(fixed.y - evidence.desktop.box.y) < 1,
  );
  assert.equal((await state(page)).selection.ringVisible, true);
  await page.keyboard.press("Escape");
  await noSelection(page);

  await clickMovingLabel(page, second.id);
  await expectSelection(page, second.id);
  await page.mouse.click(805, 145);
  await noSelection(page);
  await page.getByTestId("world-panel-roster").click();
  await expect(guest(page, first.id).getByTestId("world-roster-user")).toHaveCount(0);
  await guest(page, second.id).getByTestId("world-roster-user").click();
  await expectSelection(page, second.id);
  evidence.participantPanel = await expectPlacement(page);
  await verifyPublicProfile(first, second);
  await page.getByTestId("world-window-close").click();
  await noSelection(page);
  await page.getByTestId("world-dock-close").click();

  await second.page.getByTestId("world-panel-roster").click();
  await guest(second.page, first.id).getByTestId("world-roster-user").click();
  await expectSelection(second.page, first.id);
  await expect(menu(second.page).locator(".service-artwork span")).toHaveText("SG");
  await expect(
    menu(second.page).locator('img[data-artwork-state="ready"]'),
  ).toHaveCount(0);
  await second.page.keyboard.press("Escape");
  await noSelection(second.page);
  await second.page.getByTestId("world-dock-close").click();

  evidence.checks.push(
    "Desktop selection, hover, ring, self/background rejection, moving target, fixed menu, Escape/outside close, nickname and participant list use the remote public ID.",
  );
  evidence.checks.push(
    "A real public profile portrait renders through the existing same-origin media API and initials cover an absent portrait.",
  );
}

async function verifyPublicProfile(viewer, target) {
  const { page } = viewer;
  const publicUrl = url(`/api/profiles/${target.id}?view=venue`);
  const [response] = await Promise.all([
    page.waitForResponse((result) => result.url() === publicUrl),
    menu(page).getByRole("button", { name: "View profile", exact: true }).click(),
  ]);
  assert.equal(response.status(), 200);
  const profile = await response.json();
  assert.equal(profile.publicId, target.id);
  assert.deepEqual(Object.keys(profile).sort(), [
    "artistName",
    "bio",
    "displayName",
    "publicId",
  ]);
  const detail = page.getByTestId("world-music-profile");
  await expect(menu(page)).toHaveCount(0);
  await expect(detail).toHaveAttribute("data-user-id", target.id);
  await expect(detail).toContainText(target.fixture.artistName);
  await expect(detail).toContainText(target.fixture.bio);
  for (const privateValue of [
    target.email,
    viewer.email,
    "Asia/Seoul",
    target.fixture.location,
    viewer.fixture.bio,
  ]) {
    await expect(detail).not.toContainText(privateValue);
  }
  for (const futureAction of ["Friend", "Whisper", "Block", "Report"]) {
    await expect(detail.getByRole("button", { name: futureAction })).toHaveCount(0);
  }
  evidence.checks.push(
    "Same-name accounts remain distinct and public API data matches the selected ID without exposing email or account identifiers.",
  );
}

async function joinAudio(page, track) {
  await page.getByRole("button", { name: "Join listening", exact: true }).click();
  await page.waitForFunction(
    ({ selector, source }) => {
      const audio = document.querySelector(selector);
      return (
        audio?.currentSrc === source &&
        !audio.paused &&
        audio.currentTime > 0 &&
        audio.readyState >= 3
      );
    },
    { selector: showcaseAudioSelector, source: track.src },
    { timeout: 25_000 },
  );
  await page.locator(showcaseAudioSelector).evaluate((audio) => {
    window.originalMenuTestAudio = audio;
  });
}

function audioState(page) {
  return page.locator(showcaseAudioSelector).evaluate((audio) => ({
    sameNode: window.originalMenuTestAudio === audio,
    position: audio.currentTime,
    source: audio.currentSrc,
    paused: audio.paused,
  }));
}

async function verifyChatAndAudio(first, second) {
  const peer = second.page;
  const { page } = first;
  const track = await seedActiveShowcase(first.browser, base, {
    navigationTimeoutMs: 40_000,
  });
  await Promise.all([joinAudio(page, track), joinAudio(peer, track)]);
  const before = await Promise.all([audioState(page), audioState(peer)]);
  const syncMs = Math.abs(before[0].position - before[1].position) * 1_000;
  assert.ok(syncMs < 1_000, `Shared playback gap ${syncMs} ms`);
  const text = `Chat from this account ${randomUUID().slice(0, 6)}`;
  await peer.getByTestId("world-chat-input").fill(text);
  await peer.getByTestId("world-chat-send").click();
  const message = page
    .locator(`[data-world-chat-message][data-sender-id="${second.id}"]`)
    .filter({ hasText: text });
  await message.waitFor();
  await page
    .locator(`[data-world-chat-bubble][data-sender-id="${second.id}"]`)
    .filter({ hasText: text })
    .waitFor({ timeout: 4_000 });
  await message.getByTestId("world-chat-sender").click();
  await expectSelection(page, second.id);
  evidence.chat = await expectPlacement(page);
  const after = await Promise.all([audioState(page), audioState(peer)]);
  for (const [index, audio] of after.entries()) {
    assert.ok(
      audio.sameNode &&
        audio.source === track.src &&
        !audio.paused &&
        audio.position > before[index].position,
    );
  }
  await page.keyboard.press("Escape");
  await noSelection(page);
  await page.getByRole("button", { name: "Pause listening", exact: true }).click();
  const alone = await Promise.all([audioState(page), audioState(peer)]);
  assert.ok(alone[0].paused && !alone[1].paused);
  await page.getByRole("button", { name: "Resume listening", exact: true }).click();
  await page.waitForFunction(
    (selector) => !document.querySelector(selector)?.paused,
    showcaseAudioSelector,
  );
  const resumed = await Promise.all([audioState(page), audioState(peer)]);
  assert.ok(resumed.every((audio) => audio.sameNode));
  assert.ok(Math.abs(resumed[0].position - resumed[1].position) < 1);
  evidence.audioSyncMs = Math.round(syncMs);
  evidence.checks.push(
    "Chat nickname opens the same menu while the bubble and original synchronized audio remain active. Personal pause and resume stay local.",
  );
}

async function verifyFullscreenAndMobile(first, second) {
  const { page } = first;
  const fullscreen = page.getByTestId("world-toggle-fullscreen");
  await fullscreen.click();
  await page.waitForFunction(() => document.fullscreenElement?.querySelector("canvas"));
  const fullscreenTarget = await anchor(page, second.id);
  await page.mouse.click(fullscreenTarget.x, fullscreenTarget.y, { button: "right" });
  await expectSelection(page, second.id);
  evidence.fullscreen = await expectPlacement(page);
  assert.ok(
    await menu(page).evaluate((element) =>
      document.fullscreenElement?.contains(element),
    ),
  );
  await menu(page).getByRole("button", { name: "Close user profile" }).click();
  await fullscreen.click();
  await page.waitForFunction(() => !document.fullscreenElement);
  const actors = await page.evaluate(() => window.venueRenderSnapshot(true).actors);
  const viewer = actors.find(({ id }) => id === first.id);
  const peer = actors.find(({ id }) => id === second.id);
  const horizontalGap = peer.pickAnchor.x - viewer.pickAnchor.x;
  if (Math.abs(horizontalGap) < 70 || Math.abs(horizontalGap) > 150) {
    const moveRight =
      Math.abs(horizontalGap) < 70 ? horizontalGap >= 0 : horizontalGap < 0;
    await move(second.page, moveRight ? "d" : "a", 365);
    await page.waitForFunction(
      ({ id, x }) => {
        const following = window
          .venueRenderSnapshot()
          .actors.find((actor) => actor.id === id);
        return following && Math.abs(following.x - x) > 0.55;
      },
      { id: peer.id, x: peer.x },
    );
  }
  await page.setViewportSize({ width: 430, height: 760 });
  await page.waitForFunction((id) => {
    const render = window.venueRenderSnapshot();
    const remote = render.actors.find((actor) => actor.id === id);
    return (
      render.renderResolution?.cssWidth === 430 &&
      remote?.target.clip === "Idle" &&
      Math.hypot(remote.x - remote.target.x, remote.y - remote.target.y) < 0.015
    );
  }, second.id);
  await page.waitForFunction(
    ({ viewer, peer }) => {
      const actors = window.venueRenderSnapshot(true).actors;
      const ownAnchor = actors.find(({ id }) => id === viewer)?.pickAnchor;
      const peerAnchor = actors.find(({ id }) => id === peer)?.pickAnchor;
      return ownAnchor && peerAnchor && Math.abs(ownAnchor.x - peerAnchor.x) > 65;
    },
    { viewer: first.id, peer: second.id },
    { timeout: 10_000 },
  );
  const point = await anchor(page, second.id);
  await page.mouse.move(point.x, point.y);
  await page.waitForFunction(
    (id) => window.venueRenderSnapshot().selection?.hoveredId === id,
    second.id,
  );
  const touch = await first.context.newCDPSession(page);
  await touch.send("Emulation.setTouchEmulationEnabled", {
    enabled: true,
    maxTouchPoints: 1,
  });
  try {
    evidence.mobileTap = point;
    await page.evaluate(() => {
      document.addEventListener(
        "pointerup",
        (event) => {
          window.menuTestTouch = { type: event.pointerType, trusted: event.isTrusted };
        },
        { capture: true, once: true },
      );
    });
    await touch.send("Input.dispatchTouchEvent", {
      type: "touchStart",
      touchPoints: [point],
    });
    await touch.send("Input.dispatchTouchEvent", { type: "touchEnd", touchPoints: [] });
    evidence.mobilePointer = await page.evaluate(() => window.menuTestTouch);
    assert.deepEqual(evidence.mobilePointer, { type: "touch", trusted: true });
    await expectSelection(page, second.id);
    evidence.mobile = await expectPlacement(page);
    assert.equal(evidence.mobile.width, 430);
    await page.screenshot({
      path: path.join(directory, "world-user-menu-mobile.png"),
      scale: "css",
    });
    await menu(page).getByRole("button", { name: "Close user profile" }).click();
    await noSelection(page);
  } catch (error) {
    await page.screenshot({
      path: path.join(directory, "world-user-menu-failure-mobile.png"),
      scale: "css",
    });
    throw error;
  } finally {
    await touch.send("Emulation.setTouchEmulationEnabled", { enabled: false });
    await touch.detach();
    await page.setViewportSize(viewport);
  }
  evidence.checks.push(
    "Native fullscreen contains the user menu and a mobile touch on the avatar selects the same public ID without overlapping the music player.",
  );
}

async function verifyLeave(first, second) {
  const { page } = first;
  await page.getByTestId("world-panel-roster").click();
  await guest(page, second.id).getByTestId("world-roster-user").click();
  await expectSelection(page, second.id);
  await second.page.getByRole("link", { name: "Leave venue", exact: true }).click();
  await ready(page, 1);
  await noSelection(page);
  evidence.checks.push("Remote departure clears both the open menu and selected ring.");
}

async function verifyOccludedAvatar(first, second) {
  const { page } = first;
  const plan = await (
    await first.context.request.get(url("/world/club_plan.json"))
  ).json();
  const wall = plan.collision_boxes.find(({ id }) => id === "BackstageScreenWall");
  assert.ok(wall);
  const hiddenPose = { x: 3.25, y: wall.max[1] + 1.65, floor: 0 };
  const api = url("/api/venue/world");
  // Keep the real account, venue, and raycast. Feed only the viewing browser a
  // deterministic test position behind the physical stage screen.
  const placeBehindWall = async (route) => {
    if (route.request().method() !== "POST") return route.fallback();
    const response = await route.fetch();
    if (!response.ok()) return route.fulfill({ response });
    const snapshot = await response.json();
    const remote = snapshot.guests?.find(({ id }) => id === second.id);
    if (remote) Object.assign(remote, hiddenPose);
    await route.fulfill({ response, json: snapshot });
  };
  await page.route(api, placeBehindWall);
  try {
    await page.waitForFunction(
      ({ id, x, y }) => {
        const actor = window
          .venueRenderSnapshot()
          .actors.find((item) => item.id === id);
        return actor && Math.hypot(actor.x - x, actor.y - y) < 0.015;
      },
      { id: second.id, ...hiddenPose },
    );
    const [cameraX, cameraY, cameraZ] = (await state(page)).camera.position;
    const depth = (wall.min[1] - cameraY) / (hiddenPose.y - cameraY);
    const crossX = cameraX + (hiddenPose.x - cameraX) * depth;
    const crossZ = cameraZ + (1.12 - cameraZ) * depth;
    assert.ok(depth > 0 && depth < 1 && crossX > wall.min[0] && crossX < wall.max[0]);
    assert.ok(crossZ > wall.min[2] && crossZ < wall.max[2]);
    const hiddenAnchor = await anchor(page, second.id);
    const frame = (await state(page)).frames;
    await page.mouse.move(hiddenAnchor.x, hiddenAnchor.y);
    await page.waitForFunction(
      (previous) => window.venueRenderSnapshot().frames > previous + 1,
      frame,
    );
    assert.notEqual((await state(page)).selection.hoveredId, second.id);
    await noMenuAt(page, hiddenAnchor);
    await expect(label(page, second.id)).toBeHidden();
    evidence.occlusion = {
      obstacle: wall.id,
      camera: [cameraX, cameraY, cameraZ],
      hiddenPose,
      screen: hiddenAnchor,
    };
  } finally {
    await page.unroute(api, placeBehindWall);
  }
  await label(page, second.id).waitFor();
  evidence.checks.push(
    "A remote avatar behind the real stage screen is neither hovered nor selected and its nickname is hidden.",
  );
}

try {
  const [first, second] = await Promise.all([
    session("chrome", {
      artistName: "Violet Artist",
      location: "Violet City",
      bio: "Violet public profile.",
    }),
    session("msedge", {
      artistName: "Teal Artist",
      location: "Teal City",
      bio: "Teal public profile.",
    }),
  ]);
  assert.notEqual(first.id, second.id);
  if (!baseline) await uploadArtwork(second);
  await Promise.all(
    clients.map(async ({ page }) => {
      await page.goto(url("/venue?worldDiagnostics=1"), {
        waitUntil: "domcontentloaded",
      });
      await ready(page);
      await balanced(page);
    }),
  );
  await benchmark(evidence.performance);
  console.log("Measured both authenticated viewport sessions.");
  if (!baseline) {
    await verifyDesktop(first, second);
    console.log("Desktop selection, participant list, and public profiles passed.");
    await verifyFullscreenAndMobile(first, second);
    console.log("Native fullscreen and mobile touch passed.");
    await verifyOccludedAvatar(first, second);
    console.log("Wall occlusion passed.");
    await verifyChatAndAudio(first, second);
    console.log("Chat selection, bubbles, and shared audio passed.");
    await verifyLeave(first, second);
    console.log("Remote departure cleared selection.");
  }
  assert.deepEqual([...offOrigin], []);
  assert.deepEqual(pageErrors, []);
  evidence.status = "PASS";
} catch (error) {
  evidence.error = error.message;
  await Promise.allSettled(
    clients.map(({ page, channel }) =>
      page?.screenshot({
        path: path.join(directory, `world-user-menu-failure-${channel}.png`),
        scale: "css",
        timeout: 3_000,
      }),
    ),
  );
  throw error;
} finally {
  evidence.offOrigin = [...offOrigin];
  evidence.pageErrors = pageErrors;
  await Promise.allSettled(clients.map(({ browser }) => browser.close()));
  await writeFile(
    path.join(
      directory,
      baseline ? "world-user-menu-baseline.json" : "world-user-menu-browser.json",
    ),
    `${JSON.stringify(evidence, null, 2)}\n`,
  );
}
