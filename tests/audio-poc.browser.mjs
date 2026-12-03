import assert from "node:assert/strict";
import { setTimeout as sleep } from "node:timers/promises";
import { chromium } from "playwright";
import {
  browserTestBase,
  requireIsolatedShowcaseOrigin,
  seedActiveShowcase,
  showcaseAudioSelector,
  verifyEmptyShowcase,
} from "./showcase-browser-fixture.mjs";

const base = browserTestBase(process.argv[2]);
const roomPath = process.argv[3] ?? "/audio-poc";
assert.ok(
  roomPath === "/audio-poc" || roomPath === "/venue",
  "Use /audio-poc or /venue as the listening route.",
);
const isShowcase = roomPath === "/venue";
if (isShowcase) requireIsolatedShowcaseOrigin(base);
const roomUrl = new URL(roomPath, base).href;
const playerSelector = isShowcase ? '[data-mode="showcase"]' : '[data-mode="demo"]';
const recordedAudioSelector = isShowcase
  ? showcaseAudioSelector
  : `${playerSelector} audio`;
const maxGapSeconds = 0.5;
const maxJoinMs = 5_000;
const joinLabel = "Join listening";

async function readPlayback(page) {
  return page
    .locator(recordedAudioSelector)
    .first()
    .evaluate((audio) => ({
      atMs: performance.timeOrigin + performance.now(),
      src: audio.currentSrc,
      duration: audio.duration,
      loop: audio.loop,
      position: audio.currentTime,
      paused: audio.paused,
      seeking: audio.seeking,
      readyState: audio.readyState,
      playing: !audio.paused && !audio.seeking && audio.readyState >= 3,
      audible: !audio.muted && audio.volume > 0,
    }));
}

function getGap(first, second) {
  // Compare both active media positions at the later read time on the same computer.
  const commonTime = Math.max(first.atMs, second.atMs);
  const firstPosition =
    first.position + (first.playing ? (commonTime - first.atMs) / 1000 : 0);
  const secondPosition =
    second.position + (second.playing ? (commonTime - second.atMs) / 1000 : 0);
  const directGap = Math.abs(firstPosition - secondPosition);
  if (!first.loop) return directGap;
  const loopGap = directGap % first.duration;
  return Math.min(loopGap, first.duration - loopGap);
}

async function readPair(firstPage, secondPage) {
  return Promise.all([readPlayback(firstPage), readPlayback(secondPage)]);
}

function activeSameTrack([first, second], track) {
  return (
    first.playing &&
    second.playing &&
    first.audible &&
    second.audible &&
    first.src === track.src &&
    first.src === second.src &&
    first.duration === track.duration &&
    first.duration === second.duration &&
    first.loop === track.loop &&
    first.loop === second.loop
  );
}

function advanced(first, second) {
  const delta = second.position - first.position;
  const elapsed = first.loop ? (delta + first.duration) % first.duration : delta;
  return elapsed > 0.03 && elapsed < 0.6;
}

async function waitForAlignment(firstPage, secondPage, startedAt, track) {
  let previous;
  let lastPair;

  do {
    lastPair = await readPair(firstPage, secondPage);
    if (activeSameTrack(lastPair, track) && getGap(...lastPair) <= maxGapSeconds) {
      if (
        previous &&
        lastPair.every((sample, index) => advanced(previous[index], sample))
      ) {
        const elapsedMs = performance.now() - startedAt;
        assert.ok(elapsedMs <= maxJoinMs, `Alignment took ${elapsedMs.toFixed(1)} ms`);
        return { elapsedMs, gapSeconds: getGap(...lastPair) };
      }
      previous ??= lastPair;
    } else {
      previous = undefined;
    }
    await sleep(75);
  } while (performance.now() - startedAt < maxJoinMs);

  assert.fail(
    `Playback failed to align within ${maxJoinMs} ms: ${JSON.stringify(lastPair)}`,
  );
}

async function openRoom(context, track, navigateFromHome = false) {
  const page = await context.newPage();
  if (navigateFromHome) {
    await page.goto(base.href);
    const entryLink = isShowcase ? "Enter the venue" : "Try shared listening";
    await page.getByRole("link", { name: entryLink, exact: true }).click();
    await page.waitForURL(roomUrl);
  } else {
    await page.goto(roomUrl);
  }

  const player = page.locator(playerSelector);
  await player.getByRole("heading", { name: track.title, exact: true }).waitFor();
  const join = page.getByRole("button", { name: joinLabel, exact: true });
  await join.waitFor();
  await player
    .locator('[data-connection="connected"]')
    .filter({ hasText: /^Connected$/ })
    .waitFor();
  assert.equal(
    (await readPlayback(page)).paused,
    true,
    "Playback must await user activation.",
  );
  return { page, join };
}

const browsers = [];

try {
  const chrome = await chromium.launch({ channel: "chrome" });
  browsers.push(chrome);
  const edge = await chromium.launch({ channel: "msedge" });
  browsers.push(edge);

  const referenceContext = await chrome.newContext();
  const firstEdgeContext = await edge.newContext();
  if (isShowcase) {
    const empty = await referenceContext.newPage();
    await empty.goto(roomUrl);
    await verifyEmptyShowcase(empty);
    await empty.close();
  }
  const track = isShowcase
    ? await seedActiveShowcase(chrome, base)
    : {
        title: "Basement Signal",
        src: new URL("/audio/basement-signal.wav", base).href,
        duration: 48,
        loop: true,
      };
  const [reference, firstEdge] = await Promise.all([
    openRoom(referenceContext, track, true),
    openRoom(firstEdgeContext, track),
  ]);

  const initialStartedAt = performance.now();
  await Promise.all([reference.join.click(), firstEdge.join.click()]);
  await waitForAlignment(reference.page, firstEdge.page, initialStartedAt, track);
  await reference.page.waitForFunction(
    (selector) => {
      const audio = document.querySelector(selector);
      return (
        audio instanceof HTMLAudioElement && audio.currentTime < audio.duration - 3
      );
    },
    recordedAudioSelector,
    { timeout: 5_000 },
  );
  const steadyGaps = [];
  for (let reading = 0; reading < 10; reading++) {
    const pair = await readPair(reference.page, firstEdge.page);
    assert.ok(
      activeSameTrack(pair, track),
      `Inactive or different tracks: ${JSON.stringify(pair)}`,
    );
    steadyGaps.push(getGap(...pair));
    await sleep(200);
  }
  const steadyMaxGap = Math.max(...steadyGaps);
  assert.ok(
    steadyMaxGap <= maxGapSeconds,
    `Steady playback gap: ${steadyMaxGap} seconds`,
  );

  await firstEdgeContext.close();
  const returningContext = await edge.newContext();
  const lateListener = await openRoom(returningContext, track);
  await reference.page.waitForFunction(
    (selector) => {
      const audio = document.querySelector(selector);
      return (
        audio instanceof HTMLAudioElement &&
        !audio.paused &&
        audio.currentTime >= 2 &&
        audio.currentTime < audio.duration - 5
      );
    },
    recordedAudioSelector,
    { timeout: 8_000 },
  );
  const referencePositionAtJoin = (await readPlayback(reference.page)).position;
  const joinStartedAt = performance.now();
  await lateListener.join.click();
  const late = await waitForAlignment(
    reference.page,
    lateListener.page,
    joinStartedAt,
    track,
  );

  await returningContext.setOffline(true);
  await lateListener.page
    .locator(`${playerSelector} [data-connection="reconnecting"]`)
    .filter({ hasText: /^Reconnecting$/ })
    .waitFor({ timeout: 5_000 });
  await sleep(1_200);
  const [online, offline] = await readPair(reference.page, lateListener.page);
  assert.ok(
    online.playing && offline.paused,
    "Only the disconnected listener should pause.",
  );
  const disconnectedGap = getGap(online, offline);
  assert.ok(
    disconnectedGap > maxGapSeconds,
    "The disconnected media position should fall behind.",
  );

  const recoveryStartedAt = performance.now();
  await returningContext.setOffline(false);
  const recovered = await waitForAlignment(
    reference.page,
    lateListener.page,
    recoveryStartedAt,
    track,
  );
  await lateListener.page
    .locator(`${playerSelector} [data-connection="connected"]`)
    .filter({ hasText: /^Connected$/ })
    .waitFor({ timeout: 5_000 });

  console.log(
    JSON.stringify(
      {
        chrome: chrome.version(),
        edge: edge.version(),
        route: roomPath,
        steadyReadings: steadyGaps.length,
        steadyMaxGapSeconds: steadyMaxGap,
        referencePositionAtJoinSeconds: referencePositionAtJoin,
        lateJoin: late,
        disconnectedGapSeconds: disconnectedGap,
        reconnect: recovered,
      },
      null,
      2,
    ),
  );
} finally {
  await Promise.all(browsers.map((browser) => browser.close()));
}
