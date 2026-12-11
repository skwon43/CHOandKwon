import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { mkdir, writeFile } from "node:fs/promises";
import path from "node:path";
import { setTimeout as pause } from "node:timers/promises";
import { chromium, expect } from "playwright/test";
import sharp from "sharp";
import {
  assertIdleAudio,
  browserTestBase,
  confirmWorldVenueDeparture,
  requireIsolatedShowcaseOrigin,
  showcaseAudioSelector,
} from "./showcase-browser-fixture.mjs";

const base = browserTestBase(process.argv[2]);
requireIsolatedShowcaseOrigin(base);
const publicViewOnly = process.argv.includes("--public-view-only");
const directory = process.env.KC_WORLD_MUSIC_PROFILE_EVIDENCE;
assert.ok(directory, "Use a dedicated local evidence directory.");
await mkdir(directory, { recursive: true });

const viewport = { width: 1450, height: 820 };
const mobile = { width: 390, height: 844 };
const headers = { Origin: base.origin };
const displayName = "Midnight Guest";
const trackTitle = "Signals after Midnight";
const privateTrackTitle = "Private Sketch 2049";
const stageTitle = "Sublevel Soundcheck";
const errors = [];
const offOrigin = new Set();
const accounts = [];
const evidence = { status: "FAIL", checks: [], viewport, mobile, publicViewOnly };
const url = (route) => new URL(route, base).href;
const canvas = (page) => page.getByTestId("world-play-canvas");
const quickMenu = (page) => page.getByTestId("world-user-menu");
const panel = (page) => page.getByTestId("world-floating-window");
const profile = (page) => page.getByTestId("world-music-profile");
const control = (page, name) => page.getByTestId(`world-window-${name}`);
const profileEndpoint = (id) => url(`/api/profiles/${id}?view=venue`);
const storageKey = (id) => `world-music-profile-position:${id}`;

function originalTone(seconds, frequency) {
  const rate = 8_000;
  const size = seconds * rate * 2;
  const audio = Buffer.alloc(44 + size);
  audio.write("RIFF", 0);
  audio.writeUInt32LE(36 + size, 4);
  audio.write("WAVEfmt ", 8);
  audio.writeUInt32LE(16, 16);
  audio.writeUInt16LE(1, 20);
  audio.writeUInt16LE(1, 22);
  audio.writeUInt32LE(rate, 24);
  audio.writeUInt32LE(rate * 2, 28);
  audio.writeUInt16LE(2, 32);
  audio.writeUInt16LE(16, 34);
  audio.write("data", 36);
  audio.writeUInt32LE(size, 40);
  for (let sample = 0; sample < size / 2; sample++) {
    audio.writeInt16LE(
      Math.round(500 * Math.sin((sample * 2 * Math.PI * frequency) / rate)),
      44 + sample * 2,
    );
  }
  return audio;
}

async function checked(response, status, action) {
  assert.equal(response.status(), status, action);
  return response.json();
}

async function register(browser, key, artistName, { lite = false } = {}) {
  const context = await browser.newContext({
    viewport,
    serviceWorkers: "block",
    reducedMotion: lite ? "reduce" : "no-preference",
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
    if (target.host === base.host) return socket.connectToServer();
    offOrigin.add(target.origin);
    socket.close();
  });
  const token = randomUUID();
  const email = `world-music-profile-${key}-${token}@example.test`;
  const request = context.request;
  const { user } = await checked(
    await request.post(url("/api/auth/sign-up/email"), {
      headers,
      data: { name: displayName, email, password: `LocalMusicProfile!${token}` },
      timeout: 45_000,
    }),
    200,
    `Register ${key}`,
  );
  const bio = {
    artist: "I make late-night music with warm keys and grainy field recordings.",
    audience: "I come to Sublevel for the shared listening sessions.",
    stage: "I am the soundcheck guest from the first performance.",
  }[key];
  const location = `Private location marker for ${key}`;
  const timeZone = "Pacific/Chatham";
  const saved = await checked(
    await request.put(url("/api/profile"), {
      headers,
      data: { displayName, artistName, bio, location, timeZone, preferredLocale: "en" },
      timeout: 45_000,
    }),
    200,
    `Save ${key} profile`,
  );
  assert.ok(user.id && saved.publicId);
  assert.equal(saved.bio, bio);
  const identity = await checked(
    await request.get(url("/api/venue/identity")),
    200,
    "Read local venue identity",
  );
  assert.equal(identity.mode, "local");
  assert.equal(identity.identity.publicId, saved.publicId);
  const page = await context.newPage();
  page.setDefaultTimeout(18_000);
  page.on("pageerror", (error) => errors.push(error.message));
  const account = {
    context,
    page,
    request,
    id: saved.publicId,
    privateValues: [email, user.id, location, timeZone],
    bio,
    artistName,
  };
  accounts.push(account);
  return account;
}

async function uploadRecording(account, title, seconds, frequency) {
  const { publicId } = await checked(
    await account.request.post(url("/api/tracks"), {
      headers,
      multipart: {
        title,
        contentType: "human",
        rightsConfirmed: "true",
        file: {
          name: "generated-music-profile-tone.wav",
          mimeType: "audio/wav",
          buffer: originalTone(seconds, frequency),
        },
      },
      timeout: 45_000,
    }),
    201,
    `Upload the original tone ${title}`,
  );
  return publicId;
}

async function uploadArtwork(artist, kind) {
  const width = kind === "artist-banner" ? 1600 : 560;
  const height = kind === "artist-banner" ? 600 : 560;
  const source =
    Buffer.from(`<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${height}" viewBox="0 0 160 100" preserveAspectRatio="xMidYMid slice">
  <defs><linearGradient id="base" x2="1" y2="1"><stop stop-color="#15162f"/><stop offset=".43" stop-color="#483578"/><stop offset="1" stop-color="#186563"/></linearGradient><radialGradient id="orb"><stop stop-color="#d8c8ff"/><stop offset=".32" stop-color="#7f66c6"/><stop offset="1" stop-color="#233059"/></radialGradient></defs>
  <rect width="160" height="100" fill="url(#base)"/><circle cx="88" cy="50" r="34" fill="url(#orb)"/><g fill="none" stroke="#c4ebf3" stroke-opacity=".4"><path d="M-18 73Q56 51 185 17m-207 62Q94 35 188 40M-23 92Q57 87 185 55"/><ellipse cx="88" cy="50" rx="61" ry="18" transform="rotate(-17 88 50)"/></g>
  <g fill="#e7ddff" opacity=".8"><circle cx="38" cy="27" r="1.4"/><circle cx="110" cy="24" r="1.1"/><circle cx="132" cy="74" r="1.4"/><circle cx="23" cy="69" r="1"/></g></svg>`);
  const buffer = await sharp(source).png().toBuffer();
  const response = await artist.request.put(url(`/api/media/${kind}/${artist.id}`), {
    headers,
    multipart: {
      crop: JSON.stringify({ x: 0, y: 0, width, height }),
      rightsConfirmed: "true",
      file: { name: "generated-sublevel-art.png", mimeType: "image/png", buffer },
    },
    timeout: 45_000,
  });
  assert.ok(response.ok(), `Upload ${kind} (${response.status()})`);
}

async function preparePublicMusic(artist, stage) {
  const track = await uploadRecording(artist, trackTitle, 32, 291);
  const privateTrack = await uploadRecording(artist, privateTrackTitle, 8, 176);
  await checked(
    await artist.request.put(url(`/api/tracks/${privateTrack}`), {
      headers,
      data: {
        title: privateTrackTitle,
        description: "Private music material for the local fixture only",
        contentType: "human",
        rightsConfirmed: true,
        active: false,
      },
      timeout: 45_000,
    }),
    200,
    "Make the private recording unavailable",
  );
  await uploadArtwork(artist, "artist-avatar");
  await uploadArtwork(artist, "artist-banner");
  const liveTrack = await uploadRecording(stage, stageTitle, 420, 220);
  for (const [account, trackPublicId] of [
    [stage, liveTrack],
    [artist, track],
  ]) {
    await checked(
      await account.request.post(url("/api/showcase/queue"), {
        headers,
        data: { trackPublicId },
        timeout: 45_000,
      }),
      201,
      "Queue real Open Stage audio",
    );
  }
  const details = await checked(
    await artist.request.get(url(`/api/discovery/artists/${artist.id}`)),
    200,
    "Read artist's public discovery data",
  );
  assert.deepEqual(
    details.tracks.items.map((item) => item.publicId),
    [track],
  );
  const schedule = await checked(
    await artist.request.get(url(`/api/showcase/schedule?artist=${artist.id}`)),
    200,
    "Read artist's public schedule",
  );
  assert.equal(schedule.items.length, 1);
  assert.equal(schedule.items[0].status, "scheduled");
  assert.equal(schedule.items[0].title, trackTitle);
  const session = await checked(
    await artist.request.get(url("/api/showcase/session")),
    200,
    "Read live stage audio",
  );
  assert.equal(session.track.title, stageTitle);
  return url(session.track.src);
}

async function enter(account) {
  await account.page.goto(url("/venue?worldDiagnostics=1"), {
    waitUntil: "domcontentloaded",
  });
  await account.page.locator('[data-world-connection="connected"]').waitFor({
    timeout: 45_000,
  });
}

async function ready(page, count = 2) {
  await canvas(page).waitFor({ timeout: 45_000 });
  await page.waitForFunction(
    (expected) => {
      const render = window.venueRenderSnapshot?.();
      return render?.ready && render.frames > 10 && render.actors.length === expected;
    },
    count,
    { timeout: 60_000 },
  );
}

async function selectFromRoster(page, target) {
  const roster = page.getByTestId("world-panel-roster");
  if ((await roster.getAttribute("aria-expanded")) !== "true") await roster.click();
  await page
    .locator(`[data-guest-id="${target.id}"]`)
    .getByTestId("world-roster-user")
    .click();
  await expect(quickMenu(page)).toHaveAttribute("data-user-id", target.id);
}

async function openDetails(page, target) {
  await quickMenu(page)
    .getByRole("button", { name: "View profile", exact: true })
    .click();
  await expect(panel(page)).toHaveCount(1);
  await expect(profile(page)).toHaveAttribute("data-user-id", target.id);
  await expect(quickMenu(page)).toHaveCount(0);
}

async function openFromRoster(page, target) {
  await selectFromRoster(page, target);
  await openDetails(page, target);
}

async function closeRoster(page) {
  const button = page.getByTestId("world-panel-roster");
  if ((await button.getAttribute("aria-expanded")) === "true") await button.click();
}

function inspectWindow(page) {
  return panel(page).evaluate((element) => {
    const rect = element.getBoundingClientRect();
    return {
      x: rect.x,
      y: rect.y,
      right: rect.right,
      bottom: rect.bottom,
      width: rect.width,
      height: rect.height,
      viewportWidth: innerWidth,
      viewportHeight: innerHeight,
    };
  });
}

function assertBounded(box) {
  assert.ok(
    box.x >= -1 &&
      box.y >= -1 &&
      box.right <= box.viewportWidth + 1 &&
      box.bottom <= box.viewportHeight + 1,
    `Window exceeds viewport: ${JSON.stringify(box)}`,
  );
}

async function expectPosition(page, reference) {
  await expect
    .poll(async () => {
      const current = await inspectWindow(page);
      return Math.hypot(current.x - reference.x, current.y - reference.y);
    })
    .toBeLessThanOrEqual(2);
}

function camera(page) {
  return page.evaluate(() => {
    const view = window.venueRenderSnapshot().camera;
    return {
      yaw: view.yaw,
      pitch: view.pitch,
      requestedDistance: view.requestedDistance,
    };
  });
}

async function drag(page, x, y) {
  const handle = await control(page, "drag").boundingBox();
  assert.ok(handle && handle.width > 0 && handle.height > 0);
  await page.mouse.move(
    handle.x + Math.min(handle.width / 2, 72),
    handle.y + handle.height / 2,
  );
  await page.mouse.down();
  try {
    await page.mouse.move(x, y, { steps: 12 });
  } finally {
    await page.mouse.up();
  }
}

async function pressClose(page) {
  await control(page, "close").click();
  await expect(panel(page)).toHaveCount(0);
}

async function verifyPublicView(audience, artist) {
  const { page } = audience;
  await selectFromRoster(page, artist);
  const [publicOnly] = await Promise.all([
    page.waitForResponse((response) => response.url() === profileEndpoint(artist.id)),
    openDetails(page, artist),
  ]);
  const payload = await checked(publicOnly, 200, "Read the venue profile allowlist");
  assert.deepEqual(Object.keys(payload).sort(), [
    "artistName",
    "bio",
    "displayName",
    "publicId",
  ]);
  assert.equal(payload.publicId, artist.id);
  await expect(panel(page)).toBeFocused();
  await closeRoster(page);
  await expect(profile(page)).toHaveAttribute("data-profile-kind", "artist");
  await expect(profile(page)).toHaveAttribute("data-presence", "online");
  await expect(profile(page)).toContainText(artist.bio);
  await expect(profile(page)).toContainText(artist.artistName);
  await expect(profile(page)).toContainText(displayName);
  await expect(profile(page).getByText("Audience", { exact: true })).toBeVisible();
  await expect(page.getByTestId("world-profile-tracks")).toContainText(trackTitle);
  await expect(page.getByTestId("world-profile-upcoming")).toContainText(trackTitle);
  await expect(
    profile(page).getByRole("link", { name: "Open artist page" }),
  ).toHaveAttribute("href", `/discover/artists/${artist.id}`);
  const followPath = `/api/engagement/follows/${artist.id}`;
  for (const [label, method, following] of [
    ["Follow artist", "PUT", true],
    ["Unfollow artist", "DELETE", false],
  ]) {
    const [response] = await Promise.all([
      page.waitForResponse(
        (candidate) =>
          new URL(candidate.url()).pathname === followPath &&
          candidate.request().method() === method,
      ),
      profile(page).getByRole("button", { name: label, exact: true }).click(),
    ]);
    assert.deepEqual(await checked(response, 200, label), { following });
    const stored = await page.request.get(followPath);
    assert.deepEqual(await checked(stored, 200, "Read stored follow"), { following });
    await expect(profile(page)).toHaveAttribute("data-user-id", artist.id);
  }
  evidence.checks.push("Following and unfollowing the artist persists without closing the venue profile.");
  for (const kind of ["artist", "banner"]) {
    const artwork = profile(page).locator(
      `.service-artwork[data-kind="${kind}"] img[data-artwork-state="ready"]`,
    );
    await expect(artwork).toBeVisible();
    assert.ok(await artwork.evaluate((image) => image.naturalWidth > 0));
  }
  for (const value of [
    ...artist.privateValues,
    ...audience.privateValues,
    privateTrackTitle,
  ]) {
    await expect(panel(page)).not.toContainText(value);
  }
  await assertIdleAudio(page);

  const initial = await inspectWindow(page);
  assertBounded(initial);
  assert.ok(initial.width >= 360 && initial.width <= 400);
  assert.ok(initial.x > viewport.width / 2, "Desktop profile opens on the right");
  evidence.desktop = initial;
  await page.screenshot({
    path: path.join(directory, "world-music-profile-desktop.png"),
    scale: "css",
  });

  const other = artist.page;
  await openFromRoster(other, audience);
  await expect(profile(other)).toHaveAttribute("data-profile-kind", "audience");
  await expect(profile(other)).toContainText(audience.bio);
  await expect(other.getByTestId("world-profile-tracks")).toHaveCount(0);
  await expect(other.getByTestId("world-profile-upcoming")).toHaveCount(0);
  await expect(
    profile(other).getByRole("link", { name: "Open artist page" }),
  ).toHaveCount(0);
  await expect(profile(other).getByRole("button", { name: "Follow artist" })).toHaveCount(0);
  for (const value of audience.privateValues)
    await expect(panel(other)).not.toContainText(value);
  await pressClose(other);
  await closeRoster(other);
  evidence.checks.push(
    "Two authenticated same-name accounts render the correct public artist and audience data, real artwork, one public recording and its upcoming appearance. Private fields and the hidden recording remain out of the profile.",
  );
  return initial;
}

async function verifyWindow(audience, artist, initial) {
  const { page } = audience;
  const initialCamera = await camera(page);
  await drag(page, 2, 2);
  const corner = await inspectWindow(page);
  assertBounded(corner);
  assert.ok(corner.x < initial.x - 100 && corner.y < initial.y + 1);
  assert.deepEqual(await camera(page), initialCamera);

  await control(page, "reset").click();
  await expectPosition(page, initial);
  await control(page, "drag").focus();
  await expect(control(page, "drag")).toBeFocused();
  await page.keyboard.press("ArrowLeft");
  await expect
    .poll(async () => (await inspectWindow(page)).x)
    .toBeLessThan(initial.x - 1);
  assert.deepEqual(await camera(page), initialCamera);

  await control(page, "minimize").click();
  await expect(panel(page)).toHaveAttribute("data-minimized", "true");
  await expect(profile(page)).toBeHidden();
  assert.ok((await inspectWindow(page)).height < initial.height);
  await control(page, "minimize").click();
  await expect(panel(page)).toHaveAttribute("data-minimized", "false");
  await expect(profile(page)).toBeVisible();

  await drag(page, 620, 205);
  const persisted = await inspectWindow(page);
  assertBounded(persisted);
  assert.ok(persisted.x < initial.x - 100);
  const position = await page.evaluate(
    ({ viewer, selected }) => ({
      saved: JSON.parse(localStorage.getItem(viewer)),
      selected: localStorage.getItem(selected),
    }),
    { viewer: storageKey(audience.id), selected: storageKey(artist.id) },
  );
  assert.ok(
    Math.hypot(position.saved.x - persisted.x, position.saved.y - persisted.y) <= 2,
  );
  assert.equal(position.selected, null);
  await control(page, "close").focus();
  await page.keyboard.press("Escape");
  await expect(panel(page)).toHaveCount(0);

  await page.reload({ waitUntil: "domcontentloaded" });
  await ready(page);
  await openFromRoster(page, artist);
  await expect(profile(page)).toHaveAttribute("data-profile-kind", "artist");
  await expectPosition(page, persisted);

  await page.setViewportSize({ width: 840, height: 660 });
  await expect
    .poll(async () => {
      const box = await inspectWindow(page);
      return box.right <= box.viewportWidth + 1 && box.bottom <= box.viewportHeight + 1;
    })
    .toBe(true);
  const resized = await inspectWindow(page);
  assertBounded(resized);
  assert.ok(resized.x < persisted.x);
  await page.setViewportSize(viewport);
  await control(page, "reset").click();
  await expectPosition(page, initial);
  await pressClose(page);
  await closeRoster(page);
  evidence.checks.push(
    "Header dragging clamps to the screen and preserves camera angles. Keyboard movement and Escape, minimize/restore, reset, persisted position across reload, and resize clamping passed.",
  );
}

async function sendChat(account, viewer, text) {
  for (const { page } of [account, viewer]) {
    const button = page.getByTestId("world-panel-chat");
    if ((await button.getAttribute("aria-expanded")) !== "true") await button.click();
    await expect(page.getByTestId("world-chat")).toBeVisible();
  }
  await account.page.getByTestId("world-chat-input").fill(text);
  await account.page.getByTestId("world-chat-send").click();
  const message = viewer.page
    .locator(`[data-world-chat-message][data-sender-id="${account.id}"]`)
    .filter({ hasText: text });
  await message.waitFor();
  return message.getByTestId("world-chat-sender");
}

async function selectFromChat(sender, page) {
  await sender.click();
  await expect(quickMenu(page)).toBeVisible();
}

async function verifyFullscreenAndMobile(audience, artist) {
  const { page } = audience;
  const fullscreen = page.getByTestId("world-toggle-fullscreen");
  await fullscreen.click();
  await page.waitForFunction(() => document.fullscreenElement?.querySelector("canvas"));
  await openFromRoster(page, artist);
  await expect(profile(page)).toHaveAttribute("data-profile-kind", "artist");
  assertBounded(await inspectWindow(page));
  assert.ok(
    await panel(page).evaluate((element) =>
      document.fullscreenElement?.contains(element),
    ),
  );
  await pressClose(page);
  await closeRoster(page);
  await fullscreen.click();
  await page.waitForFunction(() => !document.fullscreenElement);

  await page.setViewportSize(mobile);
  const touch = await audience.context.newCDPSession(page);
  await touch.send("Emulation.setTouchEmulationEnabled", {
    enabled: true,
    maxTouchPoints: 1,
  });
  try {
    await openFromRoster(page, artist);
    await expect(profile(page)).toHaveAttribute("data-profile-kind", "artist");
    await expect(
      profile(page).locator(
        '.service-artwork[data-kind="banner"] img[data-artwork-state="ready"]',
      ),
    ).toBeVisible();
    await expect(page.getByTestId("world-profile-upcoming")).toContainText(trackTitle);
    const box = await inspectWindow(page);
    assertBounded(box);
    assert.equal(box.viewportWidth, mobile.width);
    assert.ok(box.width > 320 && box.y >= 0);
    assert.ok(
      box.bottom >= mobile.height - 180,
      "Mobile profile stays near the bottom dock",
    );
    await expect(control(page, "drag")).toBeHidden();
    evidence.mobileWindow = box;
    await page.screenshot({
      path: path.join(directory, "world-music-profile-mobile.png"),
      scale: "css",
    });
    const close = await control(page, "close").boundingBox();
    assert.ok(close);
    await page.evaluate(() => {
      document.addEventListener(
        "pointerup",
        (event) => {
          window.musicProfileTouch = {
            type: event.pointerType,
            trusted: event.isTrusted,
          };
        },
        { capture: true, once: true },
      );
    });
    await touch.send("Input.dispatchTouchEvent", {
      type: "touchStart",
      touchPoints: [{ x: close.x + close.width / 2, y: close.y + close.height / 2 }],
    });
    await touch.send("Input.dispatchTouchEvent", { type: "touchEnd", touchPoints: [] });
    await expect(panel(page)).toHaveCount(0);
    const pointer = await page.evaluate(() => window.musicProfileTouch);
    assert.deepEqual(pointer, { type: "touch", trusted: true });
    evidence.mobilePointer = pointer;
    await closeRoster(page);
  } finally {
    await touch.send("Emulation.setTouchEmulationEnabled", { enabled: false });
    await touch.detach();
    await page.setViewportSize(viewport);
  }
  evidence.checks.push(
    "The profile stays within the native fullscreen element. The narrow layout fits 390px and closes with a trusted touch event.",
  );
}

async function checkAudio(page, source) {
  await page.waitForFunction(
    ({ selector, expected }) => {
      const audio = document.querySelector(selector);
      return (
        audio && audio.currentSrc === expected && !audio.paused && audio.currentTime > 0
      );
    },
    { selector: showcaseAudioSelector, expected: source },
    { timeout: 30_000 },
  );
  return page.locator(showcaseAudioSelector).evaluate((audio) => ({
    paused: audio.paused,
    time: audio.currentTime,
    original: window.originalMusicProfileAudio === audio,
  }));
}

async function verifyProfileWithPlayback(audience, artist, source) {
  const { page } = audience;
  const peer = artist.page;
  const sender = await sendChat(
    artist,
    audience,
    "Keeping the profile next to shared music",
  );
  await Promise.all(
    [page, peer].map((p) =>
      p.getByRole("button", { name: "Join listening", exact: true }).click(),
    ),
  );
  await Promise.all(
    [page, peer].map(async (p) => {
      await checkAudio(p, source);
      await p.locator(showcaseAudioSelector).evaluate((audio) => {
        window.originalMusicProfileAudio = audio;
      });
    }),
  );
  await selectFromChat(sender, page);
  await openDetails(page, artist);
  const previous = await page.evaluate(() => window.venueRenderSnapshot().player);
  await canvas(page).focus();
  await page.keyboard.down("w");
  try {
    await pause(420);
  } finally {
    await page.keyboard.up("w");
  }
  await page.waitForFunction(({ x, y }) => {
    const actor = window.venueRenderSnapshot().player;
    return Math.hypot(actor.x - x, actor.y - y) > 0.18;
  }, previous);
  await expect(profile(page)).toHaveAttribute("data-user-id", artist.id);
  const [left, right] = await Promise.all(
    [page, peer].map((p) => checkAudio(p, source)),
  );
  const syncMs = Math.round(Math.abs(left.time - right.time) * 1_000);
  assert.ok(syncMs < 1_000, `Shared playback gap ${syncMs} ms`);
  assert.ok(left.original && right.original);
  await page.getByRole("button", { name: "Pause listening", exact: true }).click();
  assert.equal(
    await page.locator(showcaseAudioSelector).evaluate((audio) => audio.paused),
    true,
  );
  assert.equal(
    await peer.locator(showcaseAudioSelector).evaluate((audio) => audio.paused),
    false,
  );
  await page.getByRole("button", { name: "Resume listening", exact: true }).click();
  const resumed = await checkAudio(page, source);
  assert.ok(resumed.original);
  await pressClose(page);
  evidence.audioSyncMs = syncMs;
  evidence.checks.push(
    "Global Chat opens the same profile while WASD, the shared audio timeline and individual pause/resume remain functional.",
  );
  return sender;
}

async function verifyStaleResponse(audience, artist, stage, artistSender) {
  const { page } = audience;
  await enter(stage);
  const stageSender = await sendChat(
    stage,
    audience,
    "This is the other user with the same nickname",
  );
  const endpoint = profileEndpoint(artist.id);
  const waiting = Promise.withResolvers();
  const release = Promise.withResolvers();
  const settled = Promise.withResolvers();
  let intercepted = false;
  let originalRequestState;
  function observeResponse(response) {
    if (response.url() === endpoint) originalRequestState = "response";
  }
  function observeFailure(request) {
    if (request.url() === endpoint) originalRequestState = "aborted";
  }
  const holdResponse = async (route) => {
    const response = await route.fetch();
    assert.equal(response.status(), 200);
    intercepted = true;
    waiting.resolve();
    await release.promise;
    try {
      await route.fulfill({ response });
    } catch (error) {
      // The old request can be aborted by the client when it switches targets.
      if (!/aborted|disposed|closed|invalid interception/i.test(error.message))
        throw error;
    } finally {
      settled.resolve();
    }
  };
  page.on("response", observeResponse);
  page.on("requestfailed", observeFailure);
  await page.route(endpoint, holdResponse);
  try {
    await selectFromChat(artistSender, page);
    await openDetails(page, artist);
    await expect.poll(() => intercepted, { timeout: 15_000 }).toBe(true);
    await waiting.promise;
    await selectFromChat(stageSender, page);
    await openDetails(page, stage);
    await expect(profile(page)).toContainText(stage.bio);
    release.resolve();
    await settled.promise;
    await expect.poll(() => originalRequestState).toMatch(/^(response|aborted)$/);
    await page.evaluate(
      () =>
        new Promise((resolve) => {
          requestAnimationFrame(() => requestAnimationFrame(resolve));
        }),
    );
    evidence.staleProfileRequest = originalRequestState;
    await expect(profile(page)).toHaveAttribute("data-user-id", stage.id);
    await expect(profile(page)).toContainText(stage.bio);
    await expect(profile(page)).not.toContainText(artist.bio);
    await expect(panel(page)).toHaveCount(1);
    evidence.checks.push(
      "A held real response for a same-nickname artist cannot overwrite the newer selected account's public content in the single detail window.",
    );
    await confirmWorldVenueDeparture(stage.page);
    await expect(profile(page)).toHaveAttribute("data-presence", "offline", {
      timeout: 25_000,
    });
    await expect(profile(page)).toHaveAttribute("data-user-id", stage.id);
    await expect(profile(page)).toContainText(stage.bio);
    evidence.checks.push(
      "A guest departure updates the existing window's presence while keeping that account's public profile.",
    );
  } finally {
    release.resolve();
    page.off("response", observeResponse);
    page.off("requestfailed", observeFailure);
    await page.unroute(endpoint, holdResponse);
  }
}

const browser = await chromium.launch({ channel: "chrome" });
try {
  const audience = await register(browser, "audience", "");
  const artist = await register(browser, "artist", "Violet Night Signal");
  const stage = await register(browser, "stage", "", { lite: true });
  evidence.browser = browser.version();
  assert.notEqual(audience.id, artist.id);
  assert.equal(
    (await audience.request.get(url(`/api/discovery/artists/${audience.id}`))).status(),
    404,
  );
  const source = await preparePublicMusic(artist, stage);
  await Promise.all([enter(audience), enter(artist)]);
  await Promise.all([ready(audience.page), ready(artist.page)]);

  const profileMedia = new Set();
  function collectProfileRequests(request) {
    const target = new URL(request.url());
    if (
      /^\/api\/(?:profiles?|discovery|showcase\/(?:schedule|performances)|media|tracks)\b/.test(
        target.pathname,
      )
    ) {
      profileMedia.add(`${target.pathname}${target.search}`);
    }
  }
  audience.page.on("request", collectProfileRequests);
  const initial = await verifyPublicView(audience, artist);
  audience.page.off("request", collectProfileRequests);
  assert.ok(profileMedia.has(`/api/profiles/${artist.id}?view=venue`));
  assert.ok(profileMedia.has(`/api/discovery/artists/${artist.id}`));
  assert.ok(profileMedia.has(`/api/showcase/schedule?artist=${artist.id}`));
  assert.ok(
    [...profileMedia].every((route) =>
      /^\/api\/(?:profiles\/|discovery\/artists\/|showcase\/schedule\?artist=|media\/(?:artist-avatar|artist-banner|track-cover)\/)/.test(
        route,
      ),
    ),
  );
  evidence.profileRequests = [...profileMedia].sort();
  if (!publicViewOnly) {
    await verifyWindow(audience, artist, initial);
    await verifyFullscreenAndMobile(audience, artist);
    const sender = await verifyProfileWithPlayback(audience, artist, source);
    await verifyStaleResponse(audience, artist, stage, sender);
  }
  assert.deepEqual([...offOrigin], []);
  assert.deepEqual(errors, []);
  evidence.status = "PASS";
} catch (error) {
  evidence.error = error.message;
  await Promise.allSettled(
    accounts.map(({ page }, index) =>
      page.screenshot({
        path: path.join(directory, `world-music-profile-failure-${index + 1}.png`),
        scale: "css",
        timeout: 5_000,
      }),
    ),
  );
  throw error;
} finally {
  evidence.offOrigin = [...offOrigin];
  evidence.pageErrors = errors;
  await browser.close();
  await writeFile(
    path.join(directory, "world-music-profile-browser.json"),
    `${JSON.stringify(evidence, null, 2)}\n`,
  );
}
