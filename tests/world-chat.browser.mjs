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
} from "./showcase-browser-fixture.mjs";

const base = browserTestBase(process.argv[2]);
requireIsolatedShowcaseOrigin(base);
const directory = process.env.KC_WORLD_CHAT_EVIDENCE;
assert.ok(directory, "Use a dedicated local evidence directory.");
await mkdir(directory, { recursive: true });
const baseline = process.argv.includes("--baseline");
const controlsOnly = process.argv.includes("--controls-only");
assert.ok(!(baseline && controlsOnly), "Select one test mode.");
const url = (route) => new URL(route, base).href;
const diagnostics = url("/venue?worldDiagnostics=1");
const chatEndpoint = url("/api/venue/world/chat");
const viewport = { width: 1450, height: 760 };
const canvas = (page) => page.getByTestId("world-play-canvas");
const panel = (page) => page.getByTestId("world-chat");
const input = (page) => page.getByTestId("world-chat-input");
const toggleChat = (page) => page.getByTestId("world-panel-chat");
const messages = (page, text) =>
  page.locator("[data-world-chat-message]").filter({ hasText: text });
const bubble = (page, id) =>
  page.locator(`[data-world-chat-bubble][data-sender-id="${id}"]`);
const clients = [];
const pageErrors = [];
const offOrigin = new Set();
const evidence = {
  status: "FAIL",
  baseline,
  controlsOnly,
  viewport,
  checks: [],
  latencyMs: {},
  performance: {},
  chatTransport: [],
};

async function isolatedContext(browser) {
  const context = await browser.newContext({
    viewport,
    deviceScaleFactor: 1,
    serviceWorkers: "block",
  });
  await context.route("**/*", async (route) => {
    const target = new URL(route.request().url());
    if (target.origin === base.origin || ["data:", "blob:"].includes(target.protocol))
      return route.continue();
    offOrigin.add(target.origin);
    await route.abort();
  });
  await context.routeWebSocket(/.*/, (socket) => {
    const target = new URL(socket.url());
    if (target.host === base.host) return socket.connectToServer();
    offOrigin.add(target.origin);
    socket.close();
  });
  return context;
}

async function session(channel, name) {
  const browser = await chromium.launch({ channel });
  const client = { browser, channel, version: browser.version() };
  clients.push(client);
  const context = await isolatedContext(browser);
  const token = randomUUID();
  const signup = await context.request.post(url("/api/auth/sign-up/email"), {
    headers: { Origin: base.origin },
    data: {
      name,
      email: `world-chat-${token}@example.test`,
      password: `LocalChat!${token}`,
    },
  });
  assert.equal(signup.status(), 200);
  const identity = await context.request.get(url("/api/venue/identity"));
  assert.equal(identity.status(), 200);
  const profile = await identity.json();
  assert.equal(profile.mode, "local");
  assert.deepEqual(profile.iceServers, []);
  assert.equal(profile.identity.displayName, name);
  const page = await context.newPage();
  page.setDefaultTimeout(25_000);
  page.on("pageerror", (error) => pageErrors.push(error.message));
  page.on("response", async (response) => {
    if (!response.url().startsWith(chatEndpoint)) return;
    const request = response.request();
    const timing = request.timing();
    const payload = await response.json().catch(() => null);
    evidence.chatTransport.push({
      channel,
      method: request.method(),
      status: response.status(),
      requestStartedMs: Math.round(timing.startTime),
      responseStartedMs: Math.round(timing.responseStart),
      serverTimeMs: payload?.serverTime,
      messageTimesMs: (payload?.message
        ? [payload.message]
        : (payload?.messages ?? [])
      ).map(({ sentAt }) => sentAt),
    });
  });
  Object.assign(client, { context, page, id: profile.identity.publicId, name });
  return client;
}

async function ready(page, count = 2) {
  await canvas(page).waitFor({ timeout: 40_000 });
  await page.waitForFunction(
    (participants) => {
      const state = window.venueRenderSnapshot?.();
      return state?.ready && state.frames >= 30 && state.actors.length === participants;
    },
    count,
    { timeout: 40_000 },
  );
}

async function balanced(page) {
  await page.getByTestId("world-panel-settings").click();
  await page.getByTestId("world-quality").selectOption("balanced");
  await page.getByTestId("world-dock-close").click();
  await page.waitForFunction(
    () => window.venueRenderSnapshot?.().renderResolution?.scale === 0.65,
  );
}

async function measure(page) {
  return page.evaluate(
    () =>
      new Promise((resolve) => {
        const begin = performance.now();
        const stamps = [];
        let frames = -1;
        let actors = 2;
        function sample(time) {
          const state = window.venueRenderSnapshot();
          if (state.frames !== frames) stamps.push(time);
          frames = state.frames;
          actors = Math.min(actors, state.actors.length);
          if (time - begin < 3_500) {
            requestAnimationFrame(sample);
            return;
          }
          const intervals = stamps
            .slice(1)
            .map((stamp, i) => stamp - stamps[i])
            .sort((a, b) => a - b);
          resolve({
            fps: (intervals.length * 1000) / (stamps.at(-1) - stamps[0]),
            frameP95Ms: intervals[Math.ceil(intervals.length * 0.95) - 1],
            actors,
            frames: stamps.length,
            buffer: state.drawingBuffer,
            drawCalls: state.drawCalls,
            triangles: state.triangles,
          });
        }
        requestAnimationFrame(sample);
      }),
  );
}

async function benchmark() {
  const samples = [];
  for (let attempt = 0; attempt < 6 && samples.length < 3; attempt += 1) {
    await Promise.all(clients.map(({ page }) => ready(page)));
    const result = await Promise.all(clients.map(({ page }) => measure(page)));
    if (result.every(({ actors, frames }) => actors === 2 && frames > 10))
      samples.push(result);
  }
  assert.equal(
    samples.length,
    3,
    "Benchmark requires two active characters for three samples.",
  );
  for (const [i, client] of clients.entries()) {
    const readings = samples.map((sample) => sample[i]);
    const gpu = await canvas(client.page).evaluate((element) => {
      const gl = element.getContext("webgl2");
      const debug = gl.getExtension("WEBGL_debug_renderer_info");
      return gl.getParameter(debug?.UNMASKED_RENDERER_WEBGL ?? gl.RENDERER);
    });
    evidence.performance[client.channel] = {
      browser: client.version,
      gpu,
      medianFps: readings.map(({ fps }) => fps).sort((a, b) => a - b)[1],
      medianFrameP95Ms: readings
        .map(({ frameP95Ms }) => frameP95Ms)
        .sort((a, b) => a - b)[1],
      samples: readings,
    };
  }
}

function pose(page, id) {
  return page.evaluate((publicId) => {
    const state = window.venueRenderSnapshot();
    return {
      actor: state.actors.find((item) => item.id === publicId),
      camera: state.camera,
    };
  }, id);
}

async function send(sender, receiver, text, label, button = false) {
  await input(sender.page).fill(text);
  const at = performance.now();
  if (button) await sender.page.getByTestId("world-chat-send").click();
  else await input(sender.page).press("Enter");
  await Promise.all([
    messages(sender.page, text).waitFor(),
    messages(receiver.page, text).waitFor(),
  ]);
  evidence.latencyMs[label] = Math.round(performance.now() - at);
  assert.equal(
    await messages(receiver.page, text).getAttribute("data-sender-id"),
    sender.id,
  );
}

async function visibleBubble(receiver, sender, text) {
  const element = bubble(receiver.page, sender.id).filter({ hasText: text });
  await element.waitFor({ timeout: 4_000 });
  return element;
}

function observeBubbleLifetime(page, id, text) {
  return page.evaluate(
    ({ id, text }) => {
      const lifetime = { shownAt: null, removedAt: null };
      window.observedChatBubble = lifetime;
      const observer = new MutationObserver(() => {
        const bubble = document.querySelector(
          `[data-world-chat-bubble][data-sender-id="${id}"]`,
        );
        if (bubble?.textContent === text) {
          lifetime.shownAt ??= performance.now();
        } else if (lifetime.shownAt !== null) {
          lifetime.removedAt = performance.now();
          observer.disconnect();
        }
      });
      observer.observe(document.body, { childList: true, subtree: true });
    },
    { id, text },
  );
}

async function expectAudio(page, track) {
  await page.waitForFunction(
    ({ selector, src }) => {
      const audio = document.querySelector(selector);
      return (
        audio instanceof HTMLAudioElement &&
        audio.currentSrc === src &&
        !audio.paused &&
        audio.currentTime > 0 &&
        audio.readyState >= 3
      );
    },
    { selector: showcaseAudioSelector, src: track.src },
    { timeout: 15_000 },
  );
}

async function walkForward(page, milliseconds) {
  await canvas(page).focus();
  await page.keyboard.down("w");
  try {
    await pause(milliseconds);
  } finally {
    await page.keyboard.up("w");
  }
}

async function verifyChat(first, second) {
  const left = first.page;
  const right = second.page;
  const trackingErrors = [];
  evidence.pageVisibility = await Promise.all(
    [left, right].map((page) => page.evaluate(() => document.visibilityState)),
  );
  await Promise.all([panel(left).waitFor(), panel(right).waitFor()]);
  assert.match(await left.getByTestId("world-chat-online").textContent(), /\b2\b/);
  const originalHeight = (await panel(left).boundingBox()).height;
  await left.getByTestId("world-chat-size").click();
  assert.ok((await panel(left).boundingBox()).height > originalHeight);
  await left.getByTestId("world-chat-size").click();
  await canvas(left).focus();
  await left.keyboard.press("Enter");
  assert.ok(
    await input(left).evaluate((element) => element === document.activeElement),
  );

  const before = await pose(left, first.id);
  await left.keyboard.down("w");
  try {
    await pause(400);
  } finally {
    await left.keyboard.up("w");
  }
  await left.mouse.move(730, 400);
  await left.mouse.wheel(0, 450);
  await pause(120);
  const after = await pose(left, first.id);
  assert.ok(
    Math.hypot(after.actor.x - before.actor.x, after.actor.y - before.actor.y) < 0.08,
  );
  assert.equal(after.camera.requestedDistance, before.camera.requestedDistance);
  await input(left).fill("");

  const cdp = await first.context.newCDPSession(left);
  await cdp.send("Input.imeSetComposition", {
    text: "한글",
    selectionStart: 2,
    selectionEnd: 2,
  });
  const composingEnter = { key: "Enter", code: "Enter", windowsVirtualKeyCode: 13 };
  const prematurePost = left.waitForRequest(
    (request) => request.url() === chatEndpoint && request.method() === "POST",
    { timeout: 450 },
  );
  await cdp.send("Input.dispatchKeyEvent", { type: "rawKeyDown", ...composingEnter });
  await cdp.send("Input.dispatchKeyEvent", { type: "keyUp", ...composingEnter });
  await assert.rejects(prematurePost, { name: "TimeoutError" });
  assert.equal(
    await messages(right, "한글").count(),
    0,
    "Composing Enter must not post a message.",
  );
  await cdp.send("Input.insertText", { text: "한글" });
  assert.equal(await input(left).inputValue(), "한글");
  await input(left).press("Shift+Enter");
  await left.keyboard.insertText("안녕하세요 🎵");
  assert.equal(await input(left).inputValue(), "한글\n안녕하세요 🎵");
  const imeAt = performance.now();
  await input(left).press("Enter");
  await messages(right, "안녕하세요 🎵").waitFor();
  evidence.latencyMs.ime = Math.round(performance.now() - imeAt);
  assert.equal(
    await messages(right, "안녕하세요 🎵").getAttribute("data-sender-id"),
    first.id,
  );
  await visibleBubble(second, first, "안녕하세요 🎵");

  const reply = "The lighting looks great ✨";
  await Promise.all(
    [left, right].map((page) => observeBubbleLifetime(page, second.id, reply)),
  );
  await send(second, first, reply, "reply", true);
  const remoteBubble = await visibleBubble(first, second, reply);
  const ownBubble = await visibleBubble(second, second, reply);
  const initialBubble = await remoteBubble.boundingBox();
  assert.ok(initialBubble);
  const header = await left.locator("[data-world-hud] header").boundingBox();
  const nickname = await left
    .getByTestId("world-avatar-label")
    .filter({ hasText: second.name })
    .boundingBox();
  assert.ok(header && nickname);
  evidence.bubbleAnchor = {
    bubble: initialBubble,
    headerBottom: header.y + header.height,
    nicknameTop: nickname.y,
  };
  if (
    !(
      initialBubble.y >= evidence.bubbleAnchor.headerBottom - 0.5 &&
      initialBubble.y + initialBubble.height < nickname.y
    )
  ) {
    trackingErrors.push(
      "The bubble must clear the HUD and sit above the speaker nickname.",
    );
  }
  await right.screenshot({
    path: path.join(directory, "world-chat-desktop.png"),
    scale: "css",
  });
  await input(right).press("Escape");
  assert.ok(
    await input(right).evaluate((element) => element !== document.activeElement),
  );
  const initialPose = await pose(left, second.id);
  const viewerPose = await pose(left, first.id);
  const moveKey = initialPose.actor.x > viewerPose.actor.x ? "a" : "d";
  await right.keyboard.down(moveKey);
  try {
    await pause(165);
  } finally {
    await right.keyboard.up(moveKey);
  }
  await left
    .waitForFunction(
      ({ id, pose: previous, x, y }) => {
        const actor = window
          .venueRenderSnapshot()
          .actors.find((item) => item.id === id);
        const rect = document
          .querySelector(`[data-world-chat-bubble][data-sender-id="${id}"]`)
          ?.getBoundingClientRect();
        return (
          actor &&
          Math.hypot(actor.x - previous.x, actor.y - previous.y) > 0.15 &&
          rect &&
          Math.hypot(rect.x - x, rect.y - y) > 3
        );
      },
      {
        id: second.id,
        pose: initialPose.actor,
        x: initialBubble.x,
        y: initialBubble.y,
      },
      { timeout: 2_000 },
    )
    .catch(() =>
      trackingErrors.push(
        "Peer movement did not update the visible bubble's anchor before expiry.",
      ),
    );
  await input(left).press("Escape");
  await Promise.all(
    [ownBubble, remoteBubble].map((element) =>
      element.waitFor({ state: "hidden", timeout: 6_500 }),
    ),
  );
  evidence.bubbleExpiryMs = await Promise.all(
    [left, right].map((page) =>
      page.evaluate(() => {
        const { shownAt, removedAt } = window.observedChatBubble;
        return Math.round(removedAt - shownAt);
      }),
    ),
  );
  if (!evidence.bubbleExpiryMs.every((ms) => ms >= 4_700 && ms < 5_500)) {
    trackingErrors.push(
      "Each listener must see the bubble for about five seconds from its first display.",
    );
  }
  assert.equal(await messages(left, reply).count(), 1);
  evidence.checks.push(
    "Two accounts exchange timeline and bubble messages. Composition, keyboard shortcuts, and movement lock passed.",
  );

  await left.getByTestId("world-chat-hide").click();
  await panel(left).waitFor({ state: "hidden" });
  const markupText = `<mark>Literal text</mark> ${"가".repeat(60)}`;
  await input(right).fill(markupText);
  await input(right).press("Enter");
  await toggleChat(left).waitFor();
  await left.waitForFunction(() => {
    const button = document.querySelector('[data-testid="world-panel-chat"]');
    return (
      button &&
      /(?:[1-9]|unread|new message)/i.test(
        `${button.textContent} ${button.getAttribute("aria-label")}`,
      )
    );
  });
  await toggleChat(left).click();
  await messages(left, markupText).waitFor();
  assert.equal(await messages(left, markupText).locator("mark").count(), 0);
  const truncated = await bubble(right, second.id).textContent();
  assert.ok([...truncated.trim()].length <= 60);
  assert.notEqual(truncated, markupText);
  // Test the camera on the open floor, with the speaker ahead of the viewer.
  await Promise.all([walkForward(left, 1_350), walkForward(right, 1_950)]);
  const cameraText = "From the dance floor 🎵";
  await send(second, first, cameraText, "camera");
  const beforeTurn = await pose(left, first.id);
  const marker = await visibleBubble(first, second, cameraText);
  const beforeTurnBubble = await marker.boundingBox();
  const beforeProjection = await marker.evaluate((element) =>
    Number.parseFloat(element.style.left),
  );
  if (beforeTurnBubble) {
    assert.ok(
      beforeTurnBubble.x > 80 &&
        beforeTurnBubble.x + beforeTurnBubble.width < viewport.width - 80,
    );
    await left.bringToFront();
    await canvas(left).focus();
    const dx =
      beforeTurnBubble.x + beforeTurnBubble.width / 2 > viewport.width / 2 ? -16 : 16;
    await left.mouse.move(790, 420);
    await left.mouse.down();
    try {
      await left.mouse.move(790 + dx, 420, { steps: 5 });
    } finally {
      await left.mouse.up();
    }
    const turned = await left
      .waitForFunction(
        (yaw) => Math.abs(window.venueRenderSnapshot().camera.yaw - yaw) > 0.04,
        beforeTurn.camera.yaw,
        { timeout: 1_200 },
      )
      .then(
        () => true,
        () => false,
      );
    evidence.cameraDrag = {
      before: beforeTurn.camera.yaw,
      after: (await pose(left, first.id)).camera.yaw,
    };
    if (!turned)
      trackingErrors.push("The trusted canvas drag did not rotate the camera.");
    const projection = await left
      .waitForFunction(
        ({ id, name, before }) => {
          const bubble = document.querySelector(
            `[data-world-chat-bubble][data-sender-id="${id}"]`,
          );
          const nickname = [
            ...document.querySelectorAll('[data-testid="world-avatar-label"]'),
          ].find((item) => item.textContent === name);
          if (!bubble || !nickname || nickname.hidden) return null;
          const bubbleX = Number.parseFloat(bubble.style.left);
          const nicknameX = Number.parseFloat(nickname.style.left);
          return Math.abs(bubbleX - before) > 4 && Math.abs(bubbleX - nicknameX) < 1
            ? { bubbleX, nicknameX }
            : null;
        },
        { id: second.id, name: second.name, before: beforeProjection },
        { timeout: 2_000 },
      )
      .then(
        (result) => result.jsonValue(),
        () => null,
      );
    if (!projection)
      trackingErrors.push(
        "Camera rotation did not update the visible bubble's anchor before expiry.",
      );
    else evidence.cameraProjection = { before: beforeProjection, ...projection };
  } else {
    trackingErrors.push(
      "A visible peer bubble is required for the camera rotation check.",
    );
  }
  evidence.checks.push(
    "Dock hide/show and unread notification work; injected markup is shown only as text and bubbles cap the preview length.",
  );
  evidence.trackingErrors = trackingErrors;
  assert.deepEqual(trackingErrors, []);
  evidence.checks.push(
    "Avatar movement and camera rotation update the bubble anchor, which clears the HUD and expires after five seconds of display.",
  );
}

async function verifyControls(first, second) {
  const left = first.page;
  const right = second.page;
  await left.getByTestId("world-panel-settings").click();
  await left.getByTestId("world-chat-bubbles").uncheck();
  await left.getByTestId("world-dock-close").click();
  await first.context.setOffline(true);
  await left.waitForFunction(() => !navigator.onLine);
  await pause(1_100); // Leave the server's per-sender cooldown before the next fixture message.
  const missed = `그동안 도착한 메시지 ${randomUUID().slice(0, 8)}`;
  await input(right).fill(missed);
  await input(right).press("Enter");
  await messages(right, missed).waitFor();
  await first.context.setOffline(false);
  await messages(left, missed).waitFor({ timeout: 25_000 });
  assert.equal(await messages(left, missed).count(), 1);
  await bubble(left, second.id).waitFor({ state: "hidden" });
  await left.reload({ waitUntil: "domcontentloaded" });
  await ready(left);
  await messages(left, missed).waitFor();
  assert.equal(await messages(left, missed).count(), 1);
  await bubble(left, second.id).waitFor({ state: "hidden" });
  evidence.checks.push(
    "Offline polling catches up once, reload retains history without replayed bubbles, and the bubble display setting takes effect.",
  );

  const fullscreen = left.getByTestId("world-toggle-fullscreen");
  if (await left.evaluate(() => document.fullscreenEnabled)) {
    await fullscreen.click();
    await left.waitForFunction(() =>
      document.fullscreenElement?.querySelector('[data-testid="world-chat"]'),
    );
    await fullscreen.click();
    await left.waitForFunction(() => document.fullscreenElement === null);
    evidence.checks.push("Native fullscreen includes the chat panel and exits.");
  }
  await left.setViewportSize({ width: 390, height: 740 });
  if (!(await panel(left).isVisible())) await toggleChat(left).click();
  await panel(left).waitFor();
  const geometry = await left.evaluate(() => {
    const chat = document
      .querySelector('[data-testid="world-chat"]')
      .getBoundingClientRect();
    const audio = document
      .querySelector('[data-player="showcase"]')
      .getBoundingClientRect();
    const movement = document
      .querySelector("[data-world-hud] fieldset")
      .getBoundingClientRect();
    return {
      left: chat.left,
      top: chat.top,
      right: chat.right,
      bottom: chat.bottom,
      audioTop: audio.top,
      movementTop: movement.top,
      width: innerWidth,
      scrollWidth: document.documentElement.scrollWidth,
    };
  });
  evidence.mobile = geometry;
  assert.ok(
    geometry.left >= 0 &&
      geometry.top >= 0 &&
      geometry.right <= geometry.width &&
      geometry.bottom <= Math.min(geometry.audioTop, geometry.movementTop) + 1,
  );
  assert.equal(geometry.scrollWidth, geometry.width);
  await left.screenshot({
    path: path.join(directory, "world-chat-mobile.png"),
    scale: "css",
  });
  evidence.checks.push(
    "Mobile chat remains inside the viewport and clear of the shared music player.",
  );
  await left.setViewportSize(viewport);

  const track = await seedActiveShowcase(
    { newContext: () => isolatedContext(first.browser) },
    base,
    { navigationTimeoutMs: 35_000 },
  );
  for (const { page } of [first, second]) {
    await page.getByRole("button", { name: "Join listening", exact: true }).click();
  }
  await Promise.all([expectAudio(left, track), expectAudio(right, track)]);
  assert.equal(await left.locator(showcaseAudioSelector).count(), 1);
  assert.equal(await right.locator(showcaseAudioSelector).count(), 1);
  const audioTimes = await Promise.all(
    [left, right].map((page) =>
      page.locator(showcaseAudioSelector).evaluate((element) => element.currentTime),
    ),
  );
  evidence.audioDriftMs = Math.round(Math.abs(audioTimes[0] - audioTimes[1]) * 1000);
  assert.ok(evidence.audioDriftMs < 1_000);
  await left.getByRole("button", { name: "Pause listening", exact: true }).click();
  assert.equal(
    await left.locator(showcaseAudioSelector).evaluate((element) => element.paused),
    true,
  );
  assert.equal(
    await right.locator(showcaseAudioSelector).evaluate((element) => element.paused),
    false,
  );
  await left.getByRole("button", { name: "Resume listening", exact: true }).click();
  await expectAudio(left, track);
  evidence.checks.push(
    "Both authenticated browsers play the same original fixture track, and personal pause/resume leaves the other listener playing.",
  );
}

async function verifyLostAcknowledgement(sender, receiver) {
  const { page } = sender;
  const text = `Recovered delivery ${randomUUID().slice(0, 8)}`;
  const failed = page.waitForEvent("requestfailed", {
    predicate: (request) =>
      request.url() === chatEndpoint && request.method() === "POST",
    timeout: 30_000,
  });
  const committed = Promise.withResolvers();
  async function dropAcknowledgement(route) {
    if (route.request().method() !== "POST") return route.fallback();
    try {
      const response = await route.fetch({ timeout: 25_000 });
      assert.equal(
        response.status(),
        200,
        "The real endpoint must accept the intercepted message.",
      );
      committed.resolve((await response.json()).message.id);
    } catch (error) {
      committed.reject(error);
    } finally {
      await route.abort("failed").catch(() => {});
    }
  }
  await page.route(chatEndpoint, dropAcknowledgement);
  try {
    await input(page).fill(text);
    const [messageId] = await Promise.all([
      committed.promise,
      failed,
      page.getByTestId("world-chat-send").click(),
    ]);
    await Promise.all(
      [sender, receiver].map(async ({ page: participant }) => {
        const row = messages(participant, text);
        await row.waitFor();
        assert.equal(await row.getAttribute("data-message-id"), String(messageId));
        assert.equal(await row.count(), 1);
      }),
    );
    await page.waitForFunction(() => {
      const field = document.querySelector('[data-testid="world-chat-input"]');
      const status = field?.closest("form")?.querySelector('[role="status"]');
      return field instanceof HTMLTextAreaElement && field.value === "" && !status;
    });
    evidence.checks.push(
      "The committed POST reached both logs once, and polling cleared the sender draft despite a lost HTTP acknowledgement.",
    );
  } finally {
    await page.unroute(chatEndpoint, dropAcknowledgement);
  }
}

try {
  const [first, second] = await Promise.all([
    session("chrome", "Violet Chat"),
    session("msedge", "Teal Chat"),
  ]);
  assert.notEqual(first.id, second.id);
  await Promise.all(
    clients.map(({ page }) =>
      page.goto(diagnostics, { waitUntil: "domcontentloaded" }),
    ),
  );
  await Promise.all(
    clients.map(async ({ page }) => {
      await ready(page);
      await balanced(page);
    }),
  );
  if (!controlsOnly) await benchmark();
  if (!baseline) {
    assert.equal((await fetch(url("/api/venue/world/chat"))).status, 401);
    const failures = [];
    for (const check of controlsOnly
      ? [verifyControls]
      : [verifyChat, verifyControls, verifyLostAcknowledgement]) {
      try {
        await check(first, second);
      } catch (error) {
        failures.push(error);
      }
    }
    if (failures.length)
      throw new AggregateError(
        failures,
        failures.map(({ message }) => message).join("\n"),
      );
  }
  assert.deepEqual([...offOrigin], []);
  assert.deepEqual(pageErrors, []);
  evidence.status = "PASS";
} catch (error) {
  evidence.error = error.message;
  await Promise.allSettled(
    clients.map(({ page, channel }) =>
      page?.screenshot({
        path: path.join(directory, `world-chat-failure-${channel}.png`),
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
      baseline
        ? "world-chat-baseline.json"
        : controlsOnly
          ? "world-chat-controls.json"
          : "world-chat-browser.json",
    ),
    `${JSON.stringify(evidence, null, 2)}\n`,
  );
}
