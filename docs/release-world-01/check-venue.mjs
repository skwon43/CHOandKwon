import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { mkdir, writeFile } from "node:fs/promises";
import path from "node:path";
import { setTimeout as pause } from "node:timers/promises";
import { chromium } from "playwright";
import {
  browserTestBase,
  requireIsolatedShowcaseOrigin,
  seedActiveShowcase,
  showcaseAudioSelector,
} from "../../tests/showcase-browser-fixture.mjs";

const base = browserTestBase(process.argv[2]);
requireIsolatedShowcaseOrigin(base);
assert.equal(process.env.KC_RELEASE_WORLD_TEST_ORIGIN, base.origin);
const directory = process.env.KC_RELEASE_WORLD_EVIDENCE;
assert.ok(directory);
await mkdir(directory, { recursive: true });

const url = (pathname) => new URL(pathname, base).href;
const venueUrl = url("/venue?worldDiagnostics=1");
const canvasSelector = '[data-testid="world-play-canvas"]';
const person = (page, id) => page.locator(`li[data-guest-id="${id}"]`);
const snapshot = (page) => page.evaluate(() => window.venueRenderSnapshot?.());
const viewport = { width: 1440, height: 960 };
const browsers = [];
const offOrigin = new Set();
const pageErrors = [];
const worldAssets = new Map();
const worldHttp = new Map();
const worldTransport = [];
const audioAlignmentAttempts = {};
const evidence = {
  status: "FAIL",
  transport: "loopback authenticated HTTP world state with PGlite",
  storage: "fresh PGlite and local media",
  venue: "/venue?worldDiagnostics=1",
  viewport,
};
const first = { name: "Violet Relay", email: `violet-${randomUUID()}@example.test` };
const second = { name: "Teal Signal", email: `teal-${randomUUID()}@example.test` };
const password = `LocalRelease!${randomUUID()}`;

async function context(browser) {
  const result = await browser.newContext({ viewport, deviceScaleFactor: 1, serviceWorkers: "block" });
  await result.route("**/*", async (route) => {
    const target = new URL(route.request().url());
    if (["data:", "blob:"].includes(target.protocol) || target.origin === base.origin) {
      await route.continue();
    } else {
      offOrigin.add(target.origin);
      await route.abort();
    }
  });
  await result.routeWebSocket(/.*/, (socket) => {
    const target = new URL(socket.url());
    if (target.host === base.host) socket.connectToServer();
    else {
      offOrigin.add(target.origin);
      socket.close();
    }
  });
  result.on("page", (page) => {
    page.setDefaultTimeout(12_000);
    page.on("pageerror", (error) => pageErrors.push(error.message));
    page.on("response", (response) => {
      const target = new URL(response.url());
      if (target.origin === base.origin && target.pathname.startsWith("/world/")) {
        worldAssets.set(target.pathname, response.status());
      }
      if (target.origin === base.origin && target.pathname === "/api/venue/world") {
        const key = `${response.request().method()} ${response.status()}`;
        worldHttp.set(key, (worldHttp.get(key) ?? 0) + 1);
        if (key === "POST 200") {
          const measuredAt = Date.now();
          void response.json().then(({ selfId, active, guests }) => {
            const type = response.request().postDataJSON()?.type;
            worldTransport.push({ measuredAt, selfId, active, guests: guests.length, type });
          }).catch(() => {});
        }
      }
    });
  });
  return result;
}

async function signIn(page, account, register) {
  await page.goto(url("/auth"));
  if (register) await page.getByLabel("Display name").fill(account.name);
  else await page.getByRole("tab", { name: "Sign in" }).click();
  await page.getByLabel("Email").fill(account.email);
  await page.getByLabel("Password").fill(password);
  await page.locator('form button[type="submit"]').click();
  await page.waitForURL(url("/profile"));
  const response = await page.request.get(url("/api/venue/identity"));
  assert.equal(response.status(), 200);
  const data = await response.json();
  assert.equal(data.mode, "local");
  assert.deepEqual(data.iceServers, []);
  assert.equal(data.identity.displayName, account.name);
  assert.ok(data.identity.publicId);
  const transport = await page.evaluate(async () => {
    const endpoint = "/api/venue/world";
    const bootstrap = await fetch(endpoint);
    const probe = await fetch(endpoint, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ type: "sync", connectionId: crypto.randomUUID() }),
    });
    return { get: bootstrap.status, mode: await bootstrap.json(), post: probe.status };
  });
  assert.deepEqual(transport, { get: 200, mode: { realtime: null }, post: 200 }, "Same-origin, authenticated world transport must use the isolated local endpoint");
  return data.identity.publicId;
}

async function ready(page) {
  await page.locator(canvasSelector).waitFor({ timeout: 25_000 });
  await page.waitForFunction(() => {
    const state = window.venueRenderSnapshot?.();
    return state?.ready && state.frames > 0;
  }, null, { timeout: 25_000 });
}

async function connected(page) {
  await page.locator('[data-world-connection="connected"]').waitFor();
}

async function webGl(page) {
  return page.locator(canvasSelector).evaluate((canvas) => {
    const gl = canvas.getContext("webgl2");
    if (!gl) return null;
    const debug = gl.getExtension("WEBGL_debug_renderer_info");
    return {
      version: gl.getParameter(gl.VERSION),
      vendor: gl.getParameter(debug?.UNMASKED_VENDOR_WEBGL ?? gl.VENDOR),
      renderer: gl.getParameter(debug?.UNMASKED_RENDERER_WEBGL ?? gl.RENDERER),
    };
  });
}

async function roster(page, expected) {
  await Promise.all(expected.map(async ({ id, name }) => {
    await person(page, id).getByText(name, { exact: true }).waitFor();
    assert.equal(await person(page, id).count(), 1);
  }));
  assert.equal(await page.locator("li[data-guest-id]").count(), expected.length);
  return page.locator("li[data-guest-id]").evaluateAll((elements) => elements.map((element) => ({
    id: element.dataset.guestId, local: element.dataset.local === "true", label: element.textContent,
  })));
}

async function actor(page, id) {
  const state = await snapshot(page);
  const found = state?.actors?.find((entry) => entry.id === id);
  assert.ok(found, `Rendered actor ${id} was not found`);
  assert.ok([found.x, found.y, found.floor, found.heading, found.clipTime].every(Number.isFinite));
  assert.ok(["Idle", "Walk"].includes(found.clip));
  return found;
}

async function sample(page, id, periodMs) {
  return page.evaluate(({ id, periodMs }) => new Promise((resolve, reject) => {
    const began = performance.now();
    const rows = [];
    function take(timestamp) {
      const reading = window.venueRenderSnapshot?.();
      if (!reading?.ready) {
        reject(new Error("The live world renderer became unavailable during measurement."));
        return;
      }
      if (!rows.length || rows.at(-1).frame !== reading.frames) {
        const actor = reading.actors.find((entry) => entry.id === id);
        rows.push({
          elapsedMs: timestamp - began, frame: reading.frames, actor, drawCalls: reading.drawCalls,
          triangles: reading.triangles, count: reading.actors.length,
        });
      }
      if (timestamp - began < periodMs) requestAnimationFrame(take);
      else resolve(rows);
    }
    requestAnimationFrame(take);
  }), { id, periodMs });
}

async function waitForSteadyPair(page, ids, label) {
  const beginning = performance.now();
  const windows = [];
  evidence.startup[label] = { windows };
  try {
    while (performance.now() - beginning < 18_000) {
      await page.waitForFunction((ids) => {
        const state = window.venueRenderSnapshot?.();
        return state?.ready && state.frames >= 60
          && document.querySelector('[data-world-connection="connected"]')
          && ids.every((id) => state.actors.some((entry) => entry.id === id));
      }, ids, { timeout: 15_000 });
      const rows = await sample(page, ids[0], 950);
      const sustained = rows.length >= 12 && rows.every(({ count, actor }) => count === 2 && actor?.id === ids[0]);
      windows.push({ frames: rows.length, minimumActors: Math.min(...rows.map(({ count }) => count)), sustained });
      if (sustained) {
        evidence.startup[label].warmupMs = performance.now() - beginning;
        return;
      }
    }
    assert.fail(`Both connected renderers must keep two avatars through startup: ${JSON.stringify(windows)}`);
  } catch (error) {
    const failure = await page.evaluate(() => ({
      connection: document.querySelector("[data-world-connection]")?.dataset.worldConnection,
      render: window.venueRenderSnapshot?.(),
    })).catch(() => null);
    evidence.startup[label].failure = failure;
    await page.screenshot({ path: path.join(directory, `${label}-startup-failure.png`) }).catch(() => {});
    throw error;
  }
}

function difference(firstPose, secondPose) {
  return Math.hypot(firstPose.x - secondPose.x, firstPose.y - secondPose.y);
}

function angleDifference(firstAngle, secondAngle) {
  return Math.abs(Math.atan2(Math.sin(firstAngle - secondAngle), Math.cos(firstAngle - secondAngle)));
}

async function keyHold(page, key, duration) {
  await page.keyboard.down(key);
  try {
    await pause(duration);
  } finally {
    await page.keyboard.up(key);
  }
}

function checkClips(rows, label) {
  assert.ok(rows.every(({ actor, count }) => actor && count === 2), `${label}: a rendered participant disappeared during movement`);
  const walking = rows.map((row) => row.actor).filter((entry) => entry?.clip === "Walk");
  assert.ok(walking.length > 1, `${label}: renderer did not animate Walk`);
  assert.ok(new Set(walking.map(({ clipTime }) => clipTime.toFixed(3))).size > 1, `${label}: Walk time did not advance`);
  assert.equal(rows.at(-1).actor.clip, "Idle", `${label}: did not return to Idle`);
  return { walkingFrameCount: walking.length, endClip: rows.at(-1).actor.clip };
}

async function observeWalk(sender, receiver, id, label) {
  await sender.locator(canvasSelector).click();
  const start = await actor(sender, id);
  const remoteStart = await actor(receiver, id);
  const [local, remote] = await Promise.all([
    sample(sender, id, 3800),
    sample(receiver, id, 3800),
    (async () => {
      await pause(160);
      await keyHold(sender, start.x > 0 ? "a" : "d", 700);
      await keyHold(sender, "w", 690);
    })(),
  ]);
  const recorded = evidence.walk[label] = { start, remoteStart, local, remote };
  const end = await actor(sender, id);
  const remoteEnd = await actor(receiver, id);
  assert.ok(difference(start, end) > 0.55, "WASD should move the local rendered avatar");
  assert.ok(difference(remoteStart, remoteEnd) > 0.55, "Peer rendering must show the remote position change");
  assert.ok(difference(end, remoteEnd) < 0.16, "Peer rendering must converge to the sender");
  assert.ok(angleDifference(end.heading, remoteEnd.heading) < 0.4, "Peer heading must converge to the sender");
  const movingHeadings = local.filter(({ actor }) => actor?.clip === "Walk").map(({ actor }) => actor.heading);
  assert.ok(movingHeadings.some((heading) => angleDifference(heading, end.heading) > 0.45), "WASD direction change should turn the avatar");
  const easing = remote.filter(({ actor }) => actor?.target && difference(actor, actor.target) > 0.025);
  assert.ok(easing.length > 1, "At least two peer frames must render intermediate positions behind the authoritative target");
  assert.ok(new Set(easing.map(({ actor }) => `${actor.x.toFixed(3)},${actor.y.toFixed(3)}`)).size > 1);
  Object.assign(recorded, {
    end, remoteEnd, interpolationFrames: easing.length,
    senderAnimation: checkClips(local, "sender"), receiverAnimation: checkClips(remote, "receiver"),
  });
}

async function waitPlaying(page, track) {
  await page.waitForFunction(({ src, selector }) => {
    const audio = document.querySelector(selector);
    return audio instanceof HTMLAudioElement && audio.currentSrc === src && !audio.paused
      && !audio.seeking && !audio.loop && audio.readyState >= 3;
  }, { src: track.src, selector: showcaseAudioSelector }, { timeout: 5000 });
}

async function audioState(page) {
  return page.locator(showcaseAudioSelector).evaluate((element) => ({
    measuredAt: Date.now(), time: element.currentTime, source: element.currentSrc,
    duration: element.duration, paused: element.paused, loop: element.loop,
    seeking: element.seeking, readyState: element.readyState,
  }));
}

async function alignedAudio(left, right, track, phase) {
  const started = performance.now();
  const observations = audioAlignmentAttempts[phase] = [];
  await Promise.all([waitPlaying(left, track), waitPlaying(right, track)]);
  let previous;
  // Use the existing player's half-second drift limit and five-second convergence window.
  while (performance.now() - started < 5000) {
    const [firstSample, secondSample] = await Promise.all([audioState(left), audioState(right)]);
    const driftMs = Math.abs((firstSample.time - secondSample.time) * 1000 - (firstSample.measuredAt - secondSample.measuredAt));
    const elapsedMs = performance.now() - started;
    observations.push({ elapsedMs, firstSample, secondSample, driftMs });
    const playing = [firstSample, secondSample].every((state) =>
      state.source === track.src && state.duration === track.duration && !state.paused
      && !state.seeking && !state.loop && state.readyState >= 3);
    if (playing && driftMs <= 500) {
      if (previous && firstSample.time > previous.firstSample.time + 0.03
        && secondSample.time > previous.secondSample.time + 0.03 && elapsedMs <= 5000) {
        return { firstSample, secondSample, driftMs, elapsedMs, initialDriftMs: observations[0].driftMs };
      }
      previous ??= { firstSample, secondSample };
    } else previous = undefined;
    await pause(100);
  }
  assert.fail(`Shared playback ${phase} did not remain within 500 ms while both media clocks advanced within five seconds.`);
}

function performanceResult(rows) {
  assert.ok(rows.length >= 15, "Collect at least 15 distinct actual 3D frames");
  assert.ok(rows.every(({ count }) => count === 2), "Measure steady state with exactly two rendered participants");
  const intervals = rows.slice(1).map(({ elapsedMs }, i) => elapsedMs - rows[i].elapsedMs);
  const sorted = [...intervals].sort((a, b) => a - b);
  const durationMs = rows.at(-1).elapsedMs - rows[0].elapsedMs;
  return {
    frames: rows.length, durationMs, fps: ((rows.length - 1) * 1000) / durationMs,
    frameP95Ms: sorted[Math.ceil(0.95 * sorted.length) - 1],
    drawCalls: rows.at(-1).drawCalls, triangles: rows.at(-1).triangles, intervalsMs: intervals,
  };
}

async function measurePair(left, right, ids) {
  const [a, b] = await Promise.all([sample(left, ids[0], 3500), sample(right, ids[1], 3500)]);
  return { chrome: performanceResult(a), edge: performanceResult(b) };
}

try {
  const chrome = await chromium.launch({ channel: "chrome" });
  browsers.push(chrome);
  const edge = await chromium.launch({ channel: "msedge" });
  browsers.push(edge);
  evidence.browsers = { chrome: chrome.version(), edge: edge.version() };
  const anonymous = await context(chrome);
  const anon = await anonymous.newPage();
  await anon.goto(venueUrl);
  const anonResponse = await anon.request.get(url("/api/venue/identity"));
  assert.equal((await anonResponse.json()).identity, null);
  assert.equal((await anon.request.get(url("/api/venue/world"))).status(), 401);
  await anon.waitForURL((candidate) => candidate.pathname === "/auth");
  assert.equal(await anon.locator(canvasSelector).count(), 0, "Logged-out browsing cannot start playable 3D");
  await anonymous.close();
  evidence.loggedOut3DGated = true;

  let leftContext = await context(chrome);
  const rightContext = await context(edge);
  let left = await leftContext.newPage();
  const right = await rightContext.newPage();
  const [leftId, rightId] = await Promise.all([signIn(left, first, true), signIn(right, second, true)]);
  assert.notEqual(leftId, rightId);
  const expected = [{ id: leftId, name: first.name }, { id: rightId, name: second.name }];
  await Promise.all([left.goto(venueUrl), right.goto(venueUrl)]);
  await Promise.all([ready(left), ready(right), connected(left), connected(right)]);
  evidence.roster = { chrome: await roster(left, expected), edge: await roster(right, expected) };
  assert.equal(await left.locator('li[data-local="true"]').getAttribute("data-guest-id"), leftId);
  assert.equal(await right.locator('li[data-local="true"]').getAttribute("data-guest-id"), rightId);
  assert.ok(!(await left.locator("body").innerText()).includes(second.email));
  assert.ok(!(await right.locator("body").innerText()).includes(first.email));
  evidence.startup = {};
  const startupOutcomes = await Promise.allSettled([
    waitForSteadyPair(left, [leftId, rightId], "chrome"), waitForSteadyPair(right, [rightId, leftId], "edge"),
  ]);
  const startupFailure = startupOutcomes.find(({ status }) => status === "rejected");
  if (startupFailure) throw startupFailure.reason;
  evidence.initialRender = { chrome: await snapshot(left), edge: await snapshot(right) };
  evidence.webGl = { chrome: await webGl(left), edge: await webGl(right) };
  assert.ok(evidence.webGl.chrome && evidence.webGl.edge, "Both clients need real WebGL2 rendering");
  evidence.walk = {};
  await observeWalk(left, right, leftId, "chromeToEdge");
  await observeWalk(right, left, rightId, "edgeToChrome");
  await Promise.all([
    left.getByTestId("world-avatar-label").filter({ hasText: /^Teal Signal$/ }).waitFor(),
    right.getByTestId("world-avatar-label").filter({ hasText: /^Violet Relay$/ }).waitFor(),
  ]);
  evidence.projectedPeerLabels = true;
  await left.screenshot({ path: path.join(directory, "chrome-venue-two-accounts.png") });
  await right.screenshot({ path: path.join(directory, "edge-venue-two-accounts.png") });

  const duplicateContext = await context(chrome);
  const duplicate = await duplicateContext.newPage();
  assert.equal(await signIn(duplicate, first, false), leftId);
  await duplicate.goto(venueUrl);
  await ready(duplicate);
  await connected(duplicate);
  await left.locator('[data-world-connection="replaced"]').waitFor();
  assert.equal(await left.getByRole("button", { name: "Move right", exact: true }).isDisabled(), true);
  assert.equal(await duplicate.locator('li[data-local="true"]').getAttribute("data-guest-id"), leftId);
  await roster(right, expected);
  const beforeDuplicateQuit = await actor(right, leftId);
  const presenceSamples = right.evaluate((id) => new Promise((resolve) => {
    const counts = [];
    const timer = setInterval(() => counts.push(document.querySelectorAll(`li[data-guest-id="${id}"]`).length), 30);
    setTimeout(() => { clearInterval(timer); resolve(counts); }, 1100);
  }), leftId);
  await leftContext.close();
  leftContext = duplicateContext;
  left = duplicate;
  const afterDuplicateQuit = await presenceSamples;
  assert.ok(afterDuplicateQuit.length > 7);
  assert.ok(afterDuplicateQuit.every((count) => count === 1), "Closing the superseded signed-in tab must keep the newer session present exactly once");
  evidence.duplicate = { id: leftId, preClose: beforeDuplicateQuit, observerCountSamples: afterDuplicateQuit, closed: "superseded" };

  const beforeOffline = await actor(left, rightId);
  await rightContext.setOffline(true);
  await right.getByText("Reconnecting to the venue…", { exact: true }).waitFor();
  await pause(900);
  assert.equal(await person(left, rightId).count(), 1, "The live lease covers a brief network interruption");
  const shortResumeAt = performance.now();
  await rightContext.setOffline(false);
  await connected(right);
  const afterBriefOffline = await actor(left, rightId);
  assert.ok(difference(beforeOffline, afterBriefOffline) < 0.18, "Reconnect within the lease must keep the last position");
  evidence.reconnect = { brief: { returnMs: performance.now() - shortResumeAt, beforeOffline, afterBriefOffline } };

  const offlineAt = performance.now();
  await rightContext.setOffline(true);
  await right.getByText("Reconnecting to the venue…", { exact: true }).waitFor();
  await person(left, rightId).waitFor({ state: "detached", timeout: 10_000 });
  const leaseRemovalMs = performance.now() - offlineAt;
  const reconnectAt = performance.now();
  await rightContext.setOffline(false);
  await Promise.all([person(left, rightId).waitFor(), connected(right)]);
  await roster(left, expected);
  await left.waitForFunction((id) => window.venueRenderSnapshot?.()?.actors?.some((entry) => entry.id === id), rightId);
  const afterOffline = await actor(left, rightId);
  evidence.reconnect.expired = { leaseRemovalMs, returnMs: performance.now() - reconnectAt, beforeOffline, afterOffline };

  const track = await seedActiveShowcase({ newContext: () => context(chrome) }, base);
  await Promise.all([left, right].map((page) => page.getByRole("heading", { name: track.title, exact: true }).waitFor()));
  await left.getByRole("button", { name: "Join listening", exact: true }).click();
  await waitPlaying(left, track);
  await pause(1900);
  await right.getByRole("button", { name: "Join listening", exact: true }).click();
  evidence.audio = { lateJoin: await alignedAudio(left, right, track, "lateJoin") };
  const audioBefore = await audioState(right);
  await right.getByTestId("world-panel-settings").click();
  await right.getByRole("button", { name: "Use lightweight mode", exact: true }).click();
  await right.locator('[data-venue-mode="lite"]').waitFor();
  assert.equal(await right.locator("canvas").count(), 0);
  await roster(right, expected);
  evidence.audio.lite = await alignedAudio(left, right, track, "lite");
  assert.ok(evidence.audio.lite.secondSample.time >= audioBefore.time - 0.2);
  await right.screenshot({ path: path.join(directory, "edge-venue-lite.png") });
  await right.getByRole("button", { name: "Show 3D venue", exact: true }).click();
  await right.getByTestId("world-dock-close").click();
  await ready(right);
  evidence.audio.returnedTo3D = await alignedAudio(left, right, track, "returnedTo3D");

  await right.reload();
  await Promise.all([ready(right), connected(right)]);
  evidence.refresh = { roster: await roster(right, expected), rejoinedAudio: false };
  const audioAfterRefresh = await audioState(right);
  if (audioAfterRefresh.paused || audioAfterRefresh.source !== track.src) {
    await right.getByRole("button", { name: /^(Join|Resume) listening$/ }).click();
    evidence.refresh.rejoinedAudio = true;
  }
  evidence.audio.afterRefresh = await alignedAudio(left, right, track, "afterRefresh");

  const profiles = evidence.performance = {};
  for (const quality of ["high", "balanced", "low"]) {
    await Promise.all([left, right].map(async (page) => {
      await page.getByTestId("world-panel-settings").click();
      await page.getByTestId("world-quality").selectOption(quality);
      await page.getByTestId("world-dock-close").click();
    }));
    for (const page of [left, right]) {
      await page.waitForFunction((quality) => window.venueRenderSnapshot?.()?.quality === quality, quality);
    }
    await pause(400);
    profiles[quality] = await measurePair(left, right, [leftId, rightId]);
    profiles[quality].chromeRender = await snapshot(left);
    profiles[quality].edgeRender = await snapshot(right);
  }
  for (const client of ["chromeRender", "edgeRender"]) {
    assert.ok(profiles.high[client].drawingBuffer[0] > profiles.balanced[client].drawingBuffer[0]);
    assert.ok(profiles.balanced[client].drawingBuffer[0] > profiles.low[client].drawingBuffer[0]);
  }
  assert.ok(worldAssets.get("/world/underground_club_baked.glb") === 200);
  assert.ok(worldAssets.get("/world/b03.glb") === 200);
  assert.deepEqual([...offOrigin], []);
  assert.deepEqual(pageErrors, []);
  evidence.status = "PASS";
} catch (error) {
  evidence.error = error.stack ?? error.message;
  process.exitCode = 1;
  console.error(evidence.error);
} finally {
  evidence.worldAssets = Object.fromEntries(worldAssets);
  evidence.worldHttp = Object.fromEntries(worldHttp);
  evidence.worldTransport = worldTransport;
  evidence.audioAlignmentAttempts = audioAlignmentAttempts;
  evidence.offOrigin = [...offOrigin];
  evidence.pageErrors = pageErrors;
  await Promise.all(browsers.map((browser) => browser.close()));
  await writeFile(path.join(directory, "two-browser-world.json"), `${JSON.stringify(evidence, null, 2)}\n`);
  console.log(`Authenticated two-browser venue check ${evidence.status}`);
}
