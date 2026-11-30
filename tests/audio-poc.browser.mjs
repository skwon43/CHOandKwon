import assert from "node:assert/strict";
import { setTimeout as sleep } from "node:timers/promises";
import { chromium } from "playwright";

const base = new URL(process.argv[2] ?? "http://127.0.0.1:3000");
assert.equal(base.hostname, "127.0.0.1", "Use the local loopback server.");
const roomPath = process.argv[3] ?? "/audio-poc";
assert.ok(
  roomPath === "/audio-poc" || roomPath === "/venue",
  "Use an audio-enabled demo route.",
);
const roomUrl = new URL(roomPath, base).href;
const maxGapSeconds = 0.5;
const maxJoinMs = 5_000;
const joinLabel = "Join listening";

async function readPlayback(page) {
  return page.locator("audio").evaluate((audio) => ({
    atMs: performance.timeOrigin + performance.now(),
    src: audio.currentSrc,
    duration: audio.duration,
    position: audio.currentTime,
    paused: audio.paused,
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
  const directGap = Math.abs(firstPosition - secondPosition) % first.duration;
  return Math.min(directGap, first.duration - directGap);
}

async function readPair(firstPage, secondPage) {
  return Promise.all([readPlayback(firstPage), readPlayback(secondPage)]);
}

function activeSameTrack([first, second]) {
  return (
    first.playing &&
    second.playing &&
    first.audible &&
    second.audible &&
    first.src === new URL("/audio/basement-signal.wav", base).href &&
    first.src === second.src &&
    first.duration === 48 &&
    first.duration === second.duration
  );
}

function advanced(first, second) {
  const elapsed = (second.position - first.position + first.duration) % first.duration;
  return elapsed > 0.03 && elapsed < 0.6;
}

async function waitForAlignment(firstPage, secondPage, startedAt) {
  let previous;
  let lastPair;

  do {
    lastPair = await readPair(firstPage, secondPage);
    if (activeSameTrack(lastPair) && getGap(...lastPair) <= maxGapSeconds) {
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

async function openRoom(context, navigateFromHome = false) {
  const page = await context.newPage();
  if (navigateFromHome) {
    await page.goto(base.href);
    const entryLink =
      roomPath === "/venue" ? "Enter the venue" : "Try shared listening";
    await page.getByRole("link", { name: entryLink, exact: true }).click();
    await page.waitForURL(roomUrl);
  } else {
    await page.goto(roomUrl);
  }

  const join = page.getByRole("button", { name: joinLabel, exact: true });
  await join.waitFor();
  await page.getByText("Connected", { exact: true }).waitFor();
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
  const [reference, firstEdge] = await Promise.all([
    openRoom(referenceContext, true),
    openRoom(firstEdgeContext),
  ]);

  const initialStartedAt = performance.now();
  await Promise.all([reference.join.click(), firstEdge.join.click()]);
  await waitForAlignment(reference.page, firstEdge.page, initialStartedAt);
  await reference.page.waitForFunction(
    () => {
      const audio = document.querySelector("audio");
      return audio && audio.currentTime < audio.duration - 3;
    },
    null,
    { timeout: 5_000 },
  );
  const steadyGaps = [];
  for (let reading = 0; reading < 10; reading++) {
    const pair = await readPair(reference.page, firstEdge.page);
    assert.ok(
      activeSameTrack(pair),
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
  const lateListener = await openRoom(returningContext);
  await reference.page.waitForFunction(
    () => {
      const audio = document.querySelector("audio");
      return audio && !audio.paused && audio.currentTime >= 2 && audio.currentTime < 43;
    },
    null,
    { timeout: 8_000 },
  );
  const referencePositionAtJoin = (await readPlayback(reference.page)).position;
  const joinStartedAt = performance.now();
  await lateListener.join.click();
  const late = await waitForAlignment(reference.page, lateListener.page, joinStartedAt);

  await returningContext.setOffline(true);
  await lateListener.page
    .getByText("Reconnecting", { exact: true })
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
  );
  await lateListener.page
    .getByText("Connected", { exact: true })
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
