import assert from "node:assert/strict";
import { chromium } from "playwright";

const base = new URL(process.argv[2] ?? "http://127.0.0.1:3000");
assert.equal(base.hostname, "127.0.0.1", "Use the local loopback server.");
const venue = new URL("/venue", base).href;
const browsers = [];

function guest(page, id) {
  return page.locator(`[data-guest-id="${id}"]`);
}

async function selfId(page) {
  const id = await page
    .locator('[data-local="true"]')
    .getAttribute("data-guest-id", { timeout: 6_000 });
  assert.ok(id);
  return id;
}

async function coordinate(page, id, axis) {
  const value = await guest(page, id).getAttribute(`data-${axis}`);
  assert.notEqual(value, null);
  return Number(value);
}

async function waitForGuest(page, id, state) {
  await guest(page, id).waitFor({ state, timeout: 6_000 });
}

async function observeMovement(page, id, expectedX) {
  await page.waitForFunction(
    ({ id, expectedX }) => {
      const peer = document.querySelector(`[data-guest-id="${id}"]`);
      return peer && Math.abs(Number(peer.getAttribute("data-x")) - expectedX) < 0.01;
    },
    { id, expectedX },
    { timeout: 4_000 },
  );
}

async function verifyPlaying(page) {
  await page.waitForFunction(
    () => {
      const audio = document.querySelector("audio");
      return (
        audio?.currentSrc.endsWith("/audio/basement-signal.wav") &&
        !audio.paused &&
        !audio.seeking &&
        audio.readyState >= 3
      );
    },
    null,
    { timeout: 5_000 },
  );
}

try {
  const chrome = await chromium.launch({ channel: "chrome" });
  browsers.push(chrome);
  const edge = await chromium.launch({ channel: "msedge" });
  browsers.push(edge);
  const first = await chrome.newPage({ viewport: { width: 1280, height: 860 } });
  const peer = await edge.newContext({ viewport: { width: 1280, height: 860 } });
  const second = await peer.newPage();
  for (const page of [first, second]) page.setDefaultTimeout(6_000);

  await first.goto(base.href);
  await first.getByRole("link", { name: "Enter the venue", exact: true }).click();
  await first.waitForURL(venue);
  const firstId = await selfId(first);
  await second.goto(venue);
  const secondId = await selfId(second);
  assert.notEqual(firstId, secondId);
  await Promise.all([
    waitForGuest(first, secondId, "visible"),
    waitForGuest(second, firstId, "visible"),
  ]);

  const firstView = first.locator('[data-venue-mode="3d"] canvas');
  const secondView = second.locator('[data-venue-mode="3d"] canvas');
  await Promise.all([
    firstView.waitFor({ timeout: 7_000 }),
    secondView.waitFor({ timeout: 7_000 }),
  ]);
  const before = await firstView.screenshot();
  const originalX = await coordinate(first, secondId, "x");

  const movedAt = performance.now();
  const right = second.getByRole("button", { name: "Move right" });
  await right.click();
  await right.press("ArrowRight");
  await observeMovement(first, secondId, originalX + 1);
  const moveMs = performance.now() - movedAt;
  const after = await firstView.screenshot();
  assert.ok(
    !before.equals(after),
    "The remote movement must change the rendered canvas.",
  );

  const offlineAt = performance.now();
  await peer.setOffline(true);
  await second.getByText("Reconnecting to the venue…", { exact: true }).waitFor();
  await waitForGuest(first, secondId, "detached");
  const offlineRemovalMs = performance.now() - offlineAt;

  const restoreAt = performance.now();
  await peer.setOffline(false);
  await waitForGuest(first, secondId, "visible");
  const returnMs = performance.now() - restoreAt;
  assert.equal(
    await selfId(second),
    secondId,
    "Reconnect should restore the temporary identity.",
  );
  assert.ok(Math.abs((await coordinate(first, secondId, "x")) - originalX - 1) < 0.01);

  await second.getByRole("button", { name: "Join listening" }).click();
  await verifyPlaying(second);
  await second.getByRole("button", { name: "Use lightweight mode" }).click();
  await second.locator('[data-venue-mode="lite"]').waitFor();
  assert.equal(await second.locator("canvas").count(), 0);
  await waitForGuest(second, firstId, "visible");
  await verifyPlaying(second);
  assert.equal(
    await second.getByRole("button", { name: "Pause listening" }).isVisible(),
    true,
    "Changing view must keep the existing audio play intent.",
  );
  await second.getByRole("button", { name: "Show 3D venue" }).click();
  await secondView.waitFor();
  await verifyPlaying(second);

  const leaveAt = performance.now();
  await second.getByRole("link", { name: "Leave venue" }).click();
  await second.waitForURL(base.href);
  await waitForGuest(first, secondId, "detached");
  const leaveMs = performance.now() - leaveAt;
  assert.ok(
    leaveMs < 2_500,
    `Explicit leave should remove the guest before lease expiry: ${leaveMs} ms.`,
  );

  const noWebgl = await chromium.launch({
    channel: "chrome",
    args: ["--disable-webgl"],
  });
  browsers.push(noWebgl);
  const fallback = await noWebgl.newPage({ viewport: { width: 390, height: 840 } });
  await fallback.goto(venue);
  await fallback
    .getByText("3D is unavailable. You can still listen and see who is here.", {
      exact: true,
    })
    .waitFor({ timeout: 7_000 });
  assert.equal(await fallback.locator("canvas").count(), 0);
  await waitForGuest(fallback, firstId, "visible");
  await fallback.getByRole("button", { name: "Join listening" }).click();
  await verifyPlaying(fallback);
  assert.equal(
    await fallback.evaluate(
      () => document.documentElement.scrollWidth <= window.innerWidth,
    ),
    true,
    "The lightweight view must fit the narrow viewport.",
  );

  const reduced = await chrome.newPage({ reducedMotion: "reduce" });
  await reduced.goto(venue);
  await reduced.getByRole("heading", { name: "Lightweight view" }).waitFor();
  await waitForGuest(reduced, firstId, "visible");
  assert.equal(await reduced.locator("canvas").count(), 0);

  console.log(
    JSON.stringify(
      {
        chrome: chrome.version(),
        edge: edge.version(),
        remoteMovementMs: moveMs,
        lostConnectionRemovalMs: offlineRemovalMs,
        reconnectPresenceMs: returnMs,
        explicitLeaveMs: leaveMs,
        lightweightMode: true,
        noWebglFallback390px: true,
        reducedMotionDefault: true,
      },
      null,
      2,
    ),
  );
} finally {
  await Promise.all(browsers.map((browser) => browser.close()));
}
