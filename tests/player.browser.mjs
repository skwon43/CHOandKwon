import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { mkdir, writeFile } from "node:fs/promises";
import path from "node:path";
import { setTimeout as sleep } from "node:timers/promises";
import { chromium } from "playwright";
import sharp from "sharp";
import {
  browserTestBase,
  requireIsolatedShowcaseOrigin,
} from "./showcase-browser-fixture.mjs";

const base = browserTestBase(process.argv[2]);
requireIsolatedShowcaseOrigin(base);
assert.equal(
  process.env.KC_PLAYER_TEST_ORIGIN,
  base.origin,
  "Use a fresh isolated PLAYER-01 server.",
);
const directory = process.env.KC_PLAYER_SCREENSHOT_DIR;
const runId = randomUUID().slice(0, 8);
const url = (route) => new URL(route, base).href;
const sameOrigin = { headers: { Origin: base.origin }, maxRedirects: 0 };
const engine = '[data-playback-engine="showcase"]';
const receiver = '[data-playback-engine="voice"]';
const miniature = 'section[data-player="showcase"]';
const viewerTitle = "Private Studio Test Tone";
const testProbe = { "X-Player-01-Probe": "1" };
const channels = [];

async function launch(channel, microphone = false) {
  const browser = await chromium.launch({
    channel,
    ...(microphone
      ? {
          args: [
            "--use-fake-device-for-media-stream",
            "--use-fake-ui-for-media-stream",
          ],
        }
      : {}),
  });
  channels.push(browser);
  return browser;
}

async function json(client, route) {
  const response = await client.get(url(route));
  assert.equal(response.status(), 200, route);
  return response.json();
}

async function account(browser, name, role) {
  const context = await browser.newContext({ viewport: { width: 1440, height: 900 } });
  const response = await context.request.post(url("/api/auth/sign-up/email"), {
    ...sameOrigin,
    data: {
      email: `player-${role}-${runId}@example.test`,
      password: "LocalPlayer01!Test",
      name,
    },
  });
  assert.ok(response.ok(), `Register ${role}: ${response.status()}`);
  if (role !== "viewer") {
    const profile = await context.request.put(url("/api/profile"), {
      ...sameOrigin,
      data: {
        displayName: name,
        artistName: name,
        bio: "Original PLAYER-01 fixture.",
        location: "",
        timeZone: "UTC",
        preferredLocale: "en",
      },
    });
    assert.ok(profile.ok(), `Set ${role} profile: ${profile.status()}`);
  }
  const { publicId } = await json(context.request, "/api/profile");
  return { context, publicId, name };
}

function tone(seconds, frequency) {
  const samples = seconds * 8_000;
  const output = Buffer.alloc(44 + samples * 2);
  output.write("RIFF");
  output.writeUInt32LE(output.length - 8, 4);
  output.write("WAVEfmt ", 8);
  output.writeUInt32LE(16, 16);
  output.writeUInt16LE(1, 20);
  output.writeUInt16LE(1, 22);
  output.writeUInt32LE(8_000, 24);
  output.writeUInt32LE(16_000, 28);
  output.writeUInt16LE(2, 32);
  output.writeUInt16LE(16, 34);
  output.write("data", 36);
  output.writeUInt32LE(samples * 2, 40);
  for (let i = 0; i < samples; i++) {
    output.writeInt16LE(
      Math.round(300 * Math.sin((2 * Math.PI * frequency * i) / 8_000)),
      44 + i * 2,
    );
  }
  return output;
}

async function upload(owner, title, seconds, frequency) {
  const response = await owner.context.request.post(url("/api/tracks"), {
    ...sameOrigin,
    multipart: {
      title,
      description: "Synthetic audio fixture",
      contentType: "human",
      rightsConfirmed: "true",
      file: {
        name: "tone.wav",
        mimeType: "audio/wav",
        buffer: tone(seconds, frequency),
      },
    },
  });
  assert.equal(response.status(), 201, title);
  const { publicId } = await response.json();
  return { publicId, title };
}

async function artwork(owner, track) {
  const artwork = await sharp({
    create: { width: 1024, height: 1024, channels: 3, background: "#a45451" },
  })
    .png()
    .toBuffer();
  const response = await owner.context.request.put(
    url(`/api/media/track-cover/${track.publicId}`),
    {
      ...sameOrigin,
      multipart: {
        crop: JSON.stringify({ x: 0, y: 0, width: 1024, height: 1024 }),
        rightsConfirmed: "true",
        file: { name: "player-test.png", mimeType: "image/png", buffer: artwork },
      },
    },
  );
  assert.ok(response.ok(), `Fixture artwork: ${response.status()}`);
}

async function queue(owner, track) {
  const result = await owner.context.request.post(url("/api/showcase/queue"), {
    ...sameOrigin,
    data: { trackPublicId: track.publicId },
  });
  assert.equal(result.status(), 201, `Queue ${track.title}`);
}

function nav(page) {
  return page.getByRole("navigation", { name: "Primary navigation", exact: true });
}

function action(page, name) {
  return page.locator(miniature).getByRole("button", { name, exact: true });
}

async function screenshot(page, name) {
  if (!directory) return;
  await page.evaluate(() => document.fonts.ready);
  await page.screenshot({
    path: path.join(directory, `${name}.png`),
    animations: "disabled",
  });
}

async function monitorAudio(page) {
  await page.locator(engine).waitFor({ state: "attached" });
  await page.locator(engine).evaluate((audio) => {
    const events = [];
    for (const name of [
      "play",
      "playing",
      "pause",
      "loadstart",
      "emptied",
      "seeking",
      "seeked",
      "waiting",
      "stalled",
    ]) {
      audio.addEventListener(name, () =>
        events.push({
          name,
          route: location.pathname,
          clockMs: performance.now(),
          position: audio.currentTime,
        }),
      );
    }
    window.__player01Capture = { audio, events, reference: performance.timeOrigin };
  });
}

function monitorRequests(page) {
  const clockMs = [];
  const timelineResponses = [];
  const voicePollMs = [];
  const voiceIds = new Set();
  page.on("request", (request) => {
    const target = new URL(request.url());
    if (target.origin !== base.origin) return;
    if (target.pathname === "/api/showcase/session" && request.method() === "GET")
      clockMs.push(performance.now());
    if (target.pathname === "/api/showcase/live" && request.method() === "GET") {
      voicePollMs.push(performance.now());
      const id = target.searchParams.get("connectionId");
      if (id) voiceIds.add(id);
    }
  });
  page.on("response", async (response) => {
    if (!response.ok() || new URL(response.url()).pathname !== "/api/showcase/session")
      return;
    try {
      const body = await response.json();
      timelineResponses.push({
        source: response.request().headers()["x-player-01-probe"] ? "probe" : "player",
        title: body.track?.title ?? null,
        id: body.track?.id ?? null,
        serverTimeMs: body.serverTimeMs,
        startedAtMs: body.startedAtMs,
      });
    } catch {}
  });
  return { clockMs, voicePollMs, voiceIds, timelineResponses };
}

async function readAudio(page) {
  return page.locator(engine).evaluate((audio) => ({
    atMs: performance.timeOrigin + performance.now(),
    currentTime: audio.currentTime,
    src: audio.currentSrc,
    paused: audio.paused,
    seeking: audio.seeking,
    ready: audio.readyState >= 3,
    muted: audio.muted,
    volume: audio.volume,
  }));
}

function aligned(first, second) {
  if (
    !first.ready ||
    !second.ready ||
    first.paused ||
    second.paused ||
    first.seeking ||
    second.seeking ||
    first.src !== second.src
  )
    return null;
  return Math.abs(
    first.currentTime - second.currentTime + (second.atMs - first.atMs) / 1_000,
  );
}

async function awaitAlignment(first, second, start) {
  const limit = 5_000;
  let previous;
  do {
    const [a, b] = await Promise.all([readAudio(first), readAudio(second)]);
    const gap = aligned(a, b);
    if (gap !== null && gap <= 0.5) {
      if (
        previous &&
        a.currentTime - previous[0] > 0.03 &&
        b.currentTime - previous[1] > 0.03
      ) {
        const elapsed = performance.now() - start;
        assert.ok(elapsed <= limit, `Playback alignment took ${elapsed}ms`);
        return { elapsedMs: Math.round(elapsed), gapMs: Math.round(gap * 1000) };
      }
      previous ??= [a.currentTime, b.currentTime];
    } else previous = undefined;
    await sleep(100);
  } while (performance.now() - start < limit);
  assert.fail("Playback did not align within five seconds.");
}

async function actuallyPlaying(page) {
  await page.waitForFunction(
    (selector) => {
      const audio = document.querySelector(selector);
      return (
        audio instanceof HTMLAudioElement &&
        audio.currentTime > 0 &&
        !audio.paused &&
        audio.readyState >= 3
      );
    },
    engine,
    { timeout: 5_000 },
  );
}

async function awaitCurrentPosition(page) {
  const started = performance.now();
  while (performance.now() - started < 5_000) {
    const sample = await page.evaluate(
      async ({ selector, headers }) => {
        const element = document.querySelector(selector);
        const sent = performance.now();
        const session = await fetch("/api/showcase/session", {
          cache: "no-store",
          headers,
        }).then((response) => response.json());
        const received = performance.now();
        if (
          !(element instanceof HTMLAudioElement) ||
          !session.track ||
          session.startedAtMs === null ||
          element.paused ||
          element.seeking ||
          !element.currentSrc.endsWith(session.track.src)
        )
          return null;
        const serverPosition =
          (session.serverTimeMs - session.startedAtMs + (received - sent) / 2) / 1_000;
        return Math.abs(element.currentTime - serverPosition);
      },
      { selector: engine, headers: testProbe },
    );
    if (sample !== null && sample <= 0.5) return Math.round(sample * 1_000);
    await sleep(120);
  }
  assert.fail(
    "The resumed media did not reach the server position within five seconds.",
  );
}

async function sameAudio(page, originalSrc) {
  return page.locator(engine).evaluate((audio, source) => {
    const baseline = window.__player01Capture;
    return {
      sameElement:
        audio === baseline?.audio && performance.timeOrigin === baseline.reference,
      sameSource: audio.currentSrc === source,
      instances: document.querySelectorAll('[data-playback-engine="showcase"]').length,
      position: audio.currentTime,
      paused: audio.paused,
      volume: audio.volume,
      muted: audio.muted,
    };
  }, originalSrc);
}

async function routeSequence(page, artist, name, capture = true) {
  const samples = [];
  const origin = await readAudio(page);
  await page.evaluate(() => {
    window.__player01Capture.events.length = 0;
  });
  async function recordRoute(route) {
    const sample = await sameAudio(page, origin.src);
    assert.ok(
      sample.sameElement &&
        sample.sameSource &&
        sample.instances === 1 &&
        !sample.paused,
      `${name} continuity at ${route}`,
    );
    assert.ok(
      sample.position >= origin.currentTime - 0.15,
      `${name} clock did not reset at ${route}`,
    );
    assert.equal(sample.volume, origin.volume);
    assert.equal(sample.muted, origin.muted);
    samples.push({ route, ...sample });
  }
  for (const [key, link, route, heading] of [
    ["home", null, "/", "THE UNDERGROUND IS ONLINE."],
    ["discover", "Discover", "/discover", "Discover music"],
    ["artist", artist.name, `/discover/artists/${artist.publicId}`, artist.name],
    ["library", "My library", "/library", "My library"],
    ["studio", "Studio", "/tracks", "Studio"],
    ["venue", "Live", "/venue", "Basement room"],
    ["exit-venue", "Leave venue", "/", "THE UNDERGROUND IS ONLINE."],
  ]) {
    if (link) {
      const locator =
        key === "artist"
          ? page.locator(`main a[href="${route}"]`).first()
          : nav(page).getByRole("link", { name: link, exact: true });
      await locator.click();
      await page.waitForURL(url(route));
    }
    await page.getByRole("heading", { name: heading, level: 1, exact: true }).waitFor();
    await recordRoute(route);
    if (key === "discover") {
      const search = page.getByRole("searchbox", {
        name: "Search tracks",
        exact: true,
      });
      await search.fill(artist.name);
      await page.getByRole("button", { name: "Search", exact: true }).click();
      await page.waitForURL(
        (target) =>
          target.pathname === route && target.searchParams.get("q") === artist.name,
      );
      const clear = page.getByRole("link", { name: "Clear search", exact: true });
      await clear.waitFor();
      await recordRoute(`${route}?${new URLSearchParams({ q: artist.name })}`);
      if (capture) await screenshot(page, `${key}-${name}`);
      await clear.click();
      await page.waitForURL(url(route));
      await clear.waitFor({ state: "hidden" });
      assert.equal(await search.inputValue(), "");
      await recordRoute(`${route} (cleared search)`);
    } else if (capture && !["studio", "exit-venue"].includes(key)) {
      await screenshot(page, `${key}-${name}`);
    }
  }
  const events = await page.evaluate(() => window.__player01Capture.events.slice());
  assert.deepEqual(
    events.filter((item) => ["pause", "loadstart", "emptied"].includes(item.name)),
    [],
    `${name} navigation did not restart media`,
  );
  return { samples, events };
}

async function activeVoice(page) {
  await page.waitForFunction(
    (selector) => {
      const audio = document.querySelector(selector);
      return (
        audio?.srcObject instanceof MediaStream &&
        !audio.paused &&
        audio.srcObject.getAudioTracks().some((track) => track.readyState === "live")
      );
    },
    receiver,
    { timeout: 15_000 },
  );
}

async function voiceSnapshot(page) {
  return page.locator(receiver).evaluate((audio) => ({
    id: audio.srcObject?.id,
    tracks: audio.srcObject?.getAudioTracks().map((track) => track.id) ?? [],
  }));
}

async function studioPreview(page, kind, liveVoice = null) {
  if (new URL(page.url()).pathname !== "/tracks") {
    await nav(page).getByRole("link", { name: "Studio", exact: true }).click();
    await page.waitForURL(url("/tracks"));
  }
  const track = page.getByRole("article", { name: viewerTitle, exact: true });
  await track.getByRole("button", { name: "Preview track", exact: true }).click();
  await page.getByRole("button", { name: "Keep listening", exact: true }).click();
  assert.equal((await readAudio(page)).paused, false);
  await track.getByRole("button", { name: "Preview track", exact: true }).click();
  await page.getByRole("button", { name: "Switch to preview", exact: true }).click();
  const audio = track.locator("audio");
  await audio.waitFor({ state: "attached" });
  await page.waitForFunction(
    (title) => {
      const track = [...document.querySelectorAll("article")].find(
        (item) => item.querySelector("h3")?.textContent === title,
      );
      const preview = track?.querySelector("audio");
      const live = document.querySelector('[data-playback-engine="showcase"]');
      return (
        preview instanceof HTMLAudioElement &&
        preview.currentTime > 0 &&
        !preview.paused &&
        live instanceof HTMLAudioElement &&
        live.paused
      );
    },
    viewerTitle,
    { timeout: 6_000 },
  );
  if (liveVoice) {
    assert.deepEqual(await voiceSnapshot(page), liveVoice);
    assert.equal(await page.locator(receiver).evaluate((audio) => audio.muted), true);
  }
  await screenshot(page, `studio-${kind}`);
  await nav(page).getByRole("link", { name: "Discover", exact: true }).click();
  await page.waitForURL(url("/discover"));
  assert.equal(await page.locator('audio[src*="/api/tracks/"]').count(), 0);
  assert.equal(
    (await readAudio(page)).paused,
    true,
    "Leaving Studio does not silently resume the show",
  );
  await action(page, "Return to live").click();
  await actuallyPlaying(page);
  if (liveVoice) assert.deepEqual(await voiceSnapshot(page), liveVoice);
}

async function demoExclusive(page) {
  await nav(page).getByRole("link", { name: "Home", exact: true }).click();
  await page.waitForURL(url("/"));
  await page.getByRole("link", { name: "Try shared listening", exact: true }).click();
  await page.waitForURL(url("/audio-poc"));
  const demo = page.locator('[data-mode="demo"]');
  const demoAudio = demo.locator("audio");
  await demo.getByRole("button", { name: "Join listening", exact: true }).click();
  await page.waitForFunction((recorded) => {
    const sample = document.querySelector('[data-mode="demo"] audio');
    const live = document.querySelector(recorded);
    return (
      sample instanceof HTMLAudioElement &&
      sample.currentTime > 0 &&
      !sample.paused &&
      live?.paused
    );
  }, engine);
  assert.ok(
    (await demoAudio.getAttribute("src"))?.includes("/audio/basement-signal.wav"),
  );
  await page
    .getByRole("link", { name: "Back to home", exact: false })
    .or(page.locator('header .wordmark[href="/"]'))
    .first()
    .click();
  await page.waitForURL(url("/"));
  await demoAudio.waitFor({ state: "detached" });
  assert.ok((await readAudio(page)).paused);
  const restore = action(page, "Return to live").or(action(page, "Resume listening"));
  await restore.click();
  await actuallyPlaying(page);
}

async function goOffline(context, page, name) {
  await context.setOffline(true);
  await page
    .locator(miniature)
    .getByText("Reconnecting", { exact: false })
    .waitFor({ timeout: 5_000 });
  assert.equal((await readAudio(page)).paused, true);
  await screenshot(page, `connection-${name}`);
  const start = performance.now();
  await context.setOffline(false);
  return start;
}

async function waitPerformance(requests, previousId, title) {
  const deadline = performance.now() + 170_000;
  do {
    const latest = requests.timelineResponses.findLast(
      (entry) => entry.source === "player",
    );
    if (
      latest &&
      (title ? latest.title === title && latest.id !== previousId : !latest.id)
    ) {
      return {
        track: latest.id ? { id: latest.id, title: latest.title } : null,
        startedAtMs: latest.startedAtMs,
        serverTimeMs: latest.serverTimeMs,
      };
    }
    await sleep(150);
  } while (performance.now() < deadline);
  assert.fail(
    `No player timeline response for ${title ?? "the waiting state"}: ${JSON.stringify(requests.timelineResponses.slice(-14))}`,
  );
}

async function verifyPausedPerformance(page, performance, requests) {
  try {
    await page.waitForFunction(
      ({ engine, id }) => {
        const media = document.querySelector(engine);
        return (
          media instanceof HTMLAudioElement &&
          media.paused &&
          media.dataset.performanceId === id
        );
      },
      { engine, id: performance.track.id },
      { timeout: 6_000 },
    );
    const text = await page
      .locator(miniature)
      .getByText(performance.track.title, { exact: true })
      .textContent();
    assert.equal(text, performance.track.title);
  } catch (error) {
    await screenshot(page, "diagnostic-paused-transition");
    const actual = await page.evaluate(
      ({ engine, miniature }) => {
        const media = document.querySelector(engine);
        return {
          performance: media?.dataset.performanceId,
          active: media?.dataset.listening,
          paused: media?.paused,
          panel: document.querySelector(miniature)?.textContent,
          connection: document.querySelector(miniature)?.dataset.connection,
        };
      },
      { engine, miniature },
    );
    throw new Error(
      `Paused transition: ${JSON.stringify({ expected: performance.track, actual, recent: requests.timelineResponses.slice(-14) })}`,
      { cause: error },
    );
  }
}

async function blockedPlayback(browser, layout) {
  const context = await browser.newContext(
    layout === "mobile"
      ? {
          viewport: { width: 390, height: 844 },
          isMobile: true,
          hasTouch: true,
          deviceScaleFactor: 1,
        }
      : { viewport: { width: 1440, height: 900 } },
  );
  try {
    await context.addInitScript(() => {
      const play = HTMLMediaElement.prototype.play;
      window.__blockPlayer01 = true;
      HTMLMediaElement.prototype.play = function checkedPlayback(...args) {
        if (
          window.__blockPlayer01 &&
          this.matches('[data-playback-engine="showcase"]')
        ) {
          return Promise.reject(
            new DOMException("Fixture blocks media autoplay", "NotAllowedError"),
          );
        }
        return play.apply(this, args);
      };
    });
    const page = await context.newPage();
    await page.goto(url("/"));
    await action(page, "Join listening").click();
    const retry = action(page, "Retry playback");
    await retry.waitFor({ timeout: 6_000 });
    await screenshot(page, `playback-blocked-${layout}`);
    assert.ok((await readAudio(page)).paused);
    await page.evaluate(() => {
      window.__blockPlayer01 = false;
    });
    await retry.click();
    await actuallyPlaying(page);
  } finally {
    await context.close();
  }
}

async function verifyMobile(chrome, viewer, artist) {
  const context = await chrome.newContext({
    viewport: { width: 390, height: 844 },
    isMobile: true,
    deviceScaleFactor: 1,
    hasTouch: true,
    reducedMotion: "reduce",
    storageState: await viewer.context.storageState(),
  });
  try {
    const page = await context.newPage();
    await page.goto(url("/"));
    await monitorAudio(page);
    const join = action(page, "Join listening");
    await join.focus();
    assert.equal(
      await join.evaluate((button) => button === document.activeElement),
      true,
    );
    await page.keyboard.press("Enter");
    await actuallyPlaying(page);
    const volume = page
      .locator(miniature)
      .getByRole("slider", { name: "Volume", exact: true });
    await volume.focus();
    const before = (await readAudio(page)).volume;
    await page.keyboard.press("ArrowLeft");
    assert.ok((await readAudio(page)).volume < before);
    const continuity = await routeSequence(page, artist, "mobile");
    assert.equal(
      await page.evaluate(() => document.documentElement.scrollWidth),
      390,
      "No horizontal overflow on mobile",
    );
    await studioPreview(page, "mobile");
    await goOffline(context, page, "mobile");
    await actuallyPlaying(page);
    return {
      ...continuity,
      keyboard: true,
      widths: {
        viewport: 390,
        layout: await page.evaluate(() => document.documentElement.scrollWidth),
      },
    };
  } finally {
    await context.close();
  }
}

async function openLiveVoiceControls(page) {
  // The legacy venue used by this route suite renders AudioRoom inline.
  // The 3D venue opens the same controls in the HUD (first-performance.browser.mjs).
  if (await page.getByRole("heading", { name: "Basement room", exact: true }).count()) {
    await page.getByRole("button", { name: "Start microphone", exact: true }).waitFor();
    return;
  }
  const trigger = page.getByTestId("world-live-controls");
  await trigger.waitFor();
  assert.equal(await trigger.getAttribute("data-microphone"), "idle");
  await trigger.click();
  await page.getByRole("heading", { name: "Live artist voice" }).waitFor();
}

async function voiceLifecycle(page, viewerPage, viewerRequests, firstPerformance) {
  await page.context().grantPermissions(["microphone"], { origin: base.origin });
  await page.addInitScript(() => {
    const native = navigator.mediaDevices.getUserMedia.bind(navigator.mediaDevices);
    window.__player01MicrophoneTracks = [];
    navigator.mediaDevices.getUserMedia = async (...args) => {
      const stream = await native(...args);
      window.__player01MicrophoneTracks.push(...stream.getAudioTracks());
      if (window.__player01HoldMicrophone) {
        await new Promise((resolve) => {
          window.__player01ReleaseMicrophone = resolve;
        });
      }
      return stream;
    };
  });
  await page.goto(url("/venue"));
  await openLiveVoiceControls(page);
  await page.getByRole("button", { name: "Start microphone", exact: true }).click();
  await page
    .getByText("Your microphone is live for connected audience members.")
    .waitFor();
  await activeVoice(viewerPage);
  const voice = await voiceSnapshot(viewerPage);
  assert.ok(voice.tracks.length);
  const performerGuestId = await page
    .locator('li[data-local="true"]')
    .getAttribute("data-guest-id");
  assert.ok(performerGuestId);
  const performerPresence = viewerPage.locator(
    `li[data-guest-id="${performerGuestId}"]`,
  );
  await nav(viewerPage).getByRole("link", { name: "Live", exact: true }).click();
  await viewerPage.waitForURL(url("/venue"));
  await viewerPage.getByRole("button", { name: /Applause/ }).click();
  await page
    .getByText(/Applause$/)
    .last()
    .waitFor();
  await performerPresence.waitFor();
  assert.equal(await performerPresence.count(), 1);
  await nav(viewerPage).getByRole("link", { name: "Discover", exact: true }).click();
  await viewerPage.waitForURL(url("/discover"));
  assert.deepEqual(
    await voiceSnapshot(viewerPage),
    voice,
    "Listener moves without replacing remote voice stream",
  );
  assert.equal(
    viewerRequests.voiceIds.size,
    1,
    "One local audience connection follows the active performance",
  );
  assert.equal(
    (await readAudio(viewerPage)).src.endsWith(`${firstPerformance}/audio`),
    true,
  );
  await studioPreview(viewerPage, "desktop", voice);

  await nav(page).getByRole("link", { name: "Leave venue", exact: true }).click();
  await page.waitForURL(url("/"));
  await page.waitForFunction(
    () =>
      window.__player01MicrophoneTracks.length > 0 &&
      window.__player01MicrophoneTracks.every((item) => item.readyState === "ended"),
  );
  await nav(viewerPage).getByRole("link", { name: "Live", exact: true }).click();
  await viewerPage.waitForURL(url("/venue"));
  await viewerPage.locator('li[data-local="true"]').waitFor();
  assert.equal(await viewerPage.locator('li[data-local="true"]').count(), 1);
  await performerPresence.waitFor({ state: "detached", timeout: 7_000 });
  await nav(page).getByRole("link", { name: "Live", exact: true }).click();
  await page.waitForURL(url("/venue"));
  await openLiveVoiceControls(page);
  await page.evaluate(() => {
    window.__player01HoldMicrophone = true;
  });
  await page.getByRole("button", { name: "Start microphone", exact: true }).click();
  await page.waitForFunction(
    () => typeof window.__player01ReleaseMicrophone === "function",
  );
  await nav(page).getByRole("link", { name: "Leave venue", exact: true }).click();
  await page.waitForURL(url("/"));
  await page.evaluate(() => {
    window.__player01HoldMicrophone = false;
    window.__player01ReleaseMicrophone();
  });
  await page.waitForFunction(() =>
    window.__player01MicrophoneTracks.every((track) => track.readyState === "ended"),
  );
  await nav(page).getByRole("link", { name: "Live", exact: true }).click();
  await page.waitForURL(url("/venue"));
  await openLiveVoiceControls(page);
  await page.getByRole("button", { name: "Start microphone", exact: true }).click();
  await page
    .getByText("Your microphone is live for connected audience members.")
    .waitFor();
  const marker = await page.evaluate(() => {
    window.__lastPlayerMic = window.__player01MicrophoneTracks.at(-1);
    return performance.timeOrigin;
  });
  await nav(page).getByRole("button", { name: "Sign out", exact: true }).click();
  await page.waitForURL(url("/"));
  await nav(page).getByRole("link", { name: "Sign in", exact: true }).waitFor();
  const stoppedOnLogout = await page.evaluate(
    (origin) =>
      performance.timeOrigin === origin
        ? window.__lastPlayerMic?.readyState === "ended"
        : !window.__lastPlayerMic,
    marker,
  );
  assert.equal(stoppedOnLogout, true);
  assert.equal(await page.locator(engine).getAttribute("src"), null);
  return {
    remoteSameAcrossRoutes: true,
    oneAudienceId: true,
    venuePresenceRemoved: true,
    microphoneStoppedOnVenueExit: true,
    pendingMicrophoneStoppedOnVenueExit: true,
    microphoneStoppedOnLogout: true,
  };
}

async function exercise(chrome, edge) {
  const guest = await chrome.newContext();
  const identity = await json(guest.request, "/api/venue/identity");
  assert.equal(identity.mode, "local");
  assert.deepEqual(identity.iceServers, []);
  assert.deepEqual((await json(guest.request, "/api/showcase/session")).schedule, []);
  await guest.close();
  const artist = await account(chrome, "Player One Artist", "artist");
  const encore = await account(chrome, "Player Encore Artist", "encore");
  const viewer = await account(chrome, "Player Test Audience", "viewer");
  const first = await upload(artist, "Persistent Stage Tone", 110, 220);
  const repeated = await upload(encore, "Same Song Encore", 24, 350);
  await upload(viewer, viewerTitle, 45, 460);
  await artwork(artist, first);
  await queue(artist, first);
  await queue(encore, repeated);
  const program = await json(viewer.context.request, "/api/showcase/session");
  assert.equal(program.track.title, first.title);
  assert.equal(program.schedule[1].title, repeated.title);

  const page = await viewer.context.newPage();
  const requests = monitorRequests(page);
  let automatic = 0;
  page.on("request", (request) => {
    if (
      /\/api\/showcase\/performances\/[^/]+\/audio$/.test(
        new URL(request.url()).pathname,
      )
    )
      automatic++;
  });
  await page.goto(url("/"));
  await nav(page).getByRole("link", { name: "My library", exact: true }).waitFor();
  await monitorAudio(page);
  await action(page, "Join listening").waitFor();
  assert.equal((await readAudio(page)).paused, true);
  assert.equal(await page.locator(engine).getAttribute("src"), null);
  assert.equal(automatic, 0);
  const start = performance.now();
  await action(page, "Join listening").click();
  await actuallyPlaying(page);
  assert.ok(performance.now() - start <= 5_000);
  const proofCover = page.locator(miniature).locator('img[src*="/api/media/"]');
  await proofCover.waitFor();

  const edgeContext = await edge.newContext({
    storageState: await viewer.context.storageState(),
    viewport: { width: 1440, height: 900 },
  });
  const edgePage = await edgeContext.newPage();
  await edgePage.goto(url("/"));
  await nav(edgePage).getByRole("link", { name: "My library", exact: true }).waitFor();
  await monitorAudio(edgePage);
  const entered = performance.now();
  await action(edgePage, "Join listening").click();
  const edgeJoin = await awaitAlignment(page, edgePage, entered);
  const steady = [];
  for (let sample = 0; sample < 10; sample++) {
    const gap = aligned(...(await Promise.all([readAudio(page), readAudio(edgePage)])));
    assert.ok(
      gap !== null && gap <= 0.5,
      "Chrome and Edge steady position gap must stay within 500ms",
    );
    steady.push(Math.round(gap * 1000));
    await sleep(200);
  }
  const offline = await goOffline(edgeContext, edgePage, "desktop");
  const edgeReconnect = await awaitAlignment(page, edgePage, offline);
  const edgeNavigation = await routeSequence(edgePage, artist, "edge", false);
  await edgeContext.close();

  const baselineRequests = requests.clockMs.length;
  const navStart = performance.now();
  const navigation = await routeSequence(page, artist, "desktop");
  const navigationSeconds = (performance.now() - navStart) / 1000;
  const navigationPolls = requests.clockMs.length - baselineRequests;
  assert.ok(
    navigationPolls <= Math.ceil(navigationSeconds) + 2,
    "Route navigation must not multiply the server poll loop",
  );
  const performer = await artist.context.newPage();
  const voice = await voiceLifecycle(performer, page, requests, program.track.id);
  await demoExclusive(page);
  const mobile = await verifyMobile(chrome, viewer, artist);
  await blockedPlayback(chrome, "desktop");
  await blockedPlayback(chrome, "mobile");

  await page.reload();
  assert.ok((await readAudio(page)).paused);
  assert.equal(await page.locator(engine).getAttribute("src"), null);
  await action(page, "Join listening").click();
  await actuallyPlaying(page);
  await action(page, "Mute").click();
  assert.ok((await readAudio(page)).muted);
  await action(page, "Unmute").click();
  await action(page, "Pause listening").click();
  assert.ok((await readAudio(page)).paused);
  const pausedAt = (await readAudio(page)).currentTime;
  await sleep(1_200);
  assert.ok(Math.abs((await readAudio(page)).currentTime - pausedAt) < 0.05);
  await action(page, "Resume listening").click();
  const resumeGapMs = await awaitCurrentPosition(page);
  await action(page, "Pause listening").click();
  const second = await waitPerformance(requests, program.track.id, repeated.title);
  await verifyPausedPerformance(page, second, requests);
  assert.equal(
    (await readAudio(page)).paused,
    true,
    "The next performance does not resume a paused listener",
  );
  await action(page, "Resume listening").click();
  await actuallyPlaying(page);
  const resumed = await readAudio(page);
  assert.ok(resumed.src.endsWith(`${second.track.id}/audio`));
  const transitionResumeGapMs = await awaitCurrentPosition(page);
  await action(page, "Pause listening").click();
  await waitPerformance(requests, second.track.id, null);
  assert.ok((await readAudio(page)).paused);
  await queue(encore, repeated);
  const encoreSession = await waitPerformance(
    requests,
    second.track.id,
    repeated.title,
  );
  assert.notEqual(encoreSession.startedAtMs, second.startedAtMs);
  await verifyPausedPerformance(page, encoreSession, requests);
  await action(page, "Resume listening").click();
  await actuallyPlaying(page);
  assert.ok((await readAudio(page)).src.endsWith(`${encoreSession.track.id}/audio`));

  await action(page, "End listening").click();
  assert.ok((await readAudio(page)).paused);
  await page.waitForFunction(
    (selector) => !document.querySelector(selector)?.getAttribute("src"),
    engine,
  );
  const settledPolls = requests.clockMs.length;
  const settledVoicePolls = requests.voicePollMs.length;
  await sleep(1_250);
  assert.equal(requests.clockMs.length, settledPolls);
  assert.equal(requests.voicePollMs.length, settledVoicePolls);
  assert.equal((await voiceSnapshot(page)).tracks.length, 0);

  return {
    browser: { chrome: chrome.version(), edge: edge.version() },
    fixture: "isolated loopback with synthetic WAV and PNG",
    realAudioContinuityPerception: "NOT_RUN",
    externalNetworks: "NOT_RUN",
    physicalMobileDevices: "NOT_RUN",
    startupMediaRequests: 0,
    navigation,
    navigationPolls,
    navigationSeconds,
    mobile,
    voice,
    edgeJoin,
    edgeReconnect,
    edgeNavigation,
    resumeGapMs,
    transitionResumeGapMs,
    nextPerformanceObservedAfterMs: second.serverTimeMs - second.startedAtMs,
    encoreObservedAfterMs: encoreSession.serverTimeMs - encoreSession.startedAtMs,
    steadyGapMs: steady,
    pausedTransitionStayedPaused: true,
    repeatedSongUsesDifferentPerformanceId: true,
    reloadAwaitsConsent: true,
    blockedPlaybackRetry: true,
    blockedPlaybackFixture: "A synthetic NotAllowedError triggers the actual retry UI.",
    studioPreviewExclusive: true,
    demoExclusive: true,
    endDisconnected: true,
  };
}

if (directory) await mkdir(directory, { recursive: true });
try {
  const chrome = await launch("chrome", true);
  const edge = await launch("msedge");
  const result = await exercise(chrome, edge);
  if (directory)
    await writeFile(
      path.join(directory, "playback-continuity.json"),
      `${JSON.stringify(result, null, 2)}\n`,
    );
  console.log(JSON.stringify(result, null, 2));
} finally {
  await Promise.all(channels.map((browser) => browser.close()));
}
