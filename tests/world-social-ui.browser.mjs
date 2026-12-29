import assert from "node:assert/strict";
import { createHash, randomUUID } from "node:crypto";
import { mkdir, writeFile } from "node:fs/promises";
import path from "node:path";
import { setTimeout as wait } from "node:timers/promises";
import { chromium, expect as defaultExpect } from "playwright/test";
import {
  browserTestBase,
  requireIsolatedShowcaseOrigin,
  showcaseAudioSelector,
} from "./showcase-browser-fixture.mjs";

const expect = defaultExpect.configure({ timeout: 42_000 });
const base = browserTestBase(process.argv[2]);
requireIsolatedShowcaseOrigin(base);
const directory = process.env.KC_WORLD_SOCIAL_UI_EVIDENCE ?? ".data/world-social-03/ui";
await mkdir(directory, { recursive: true });
const evidence = {
  status: "FAIL",
  checks: [],
  captures: {},
  requests: {},
  relationshipResponses: [],
  pageErrors: [],
};
const otherOrigins = new Set();
const browsers = [];
let primaryPage;
const desktop = { width: 1440, height: 900 };
const mobile = { width: 390, height: 844 };
const checkAvatar = process.argv.includes("--avatar");
const mobileSafetyOnly = process.argv.includes("--mobile-safety");
const desktopBubbleOnly = process.argv.includes("--desktop-bubble");
const continuousAudit = process.argv.includes("--continuous-audit");
const seedRequest =
  process.argv.includes("--seed-request") || mobileSafetyOnly || desktopBubbleOnly;
assert.ok(
  !(checkAvatar && seedRequest),
  "Choose either avatar input or seeded API setup.",
);
assert.ok(
  !(continuousAudit && (seedRequest || checkAvatar)),
  "Continuous audit uses the actual roster quick menu without a seeded request.",
);
const url = (route) => new URL(route, base).href;
const venueUrl = url("/venue?worldDiagnostics=1");
const byId = (page, id) => page.getByTestId(id);
const canvas = (page) => byId(page, "world-play-canvas");
const menu = (page) => byId(page, "world-user-menu");
const profile = (page) => byId(page, "world-music-profile");
const friends = (page) => byId(page, "world-friends-window");
const messages = (page) => byId(page, "world-messages-window");
const history = (page) => byId(page, "world-direct-message-history");
const confirmation = (page) => byId(page, "world-social-confirmation");
const controls = (page, title) =>
  byId(page, "world-floating-window").filter({ has: byId(page, title) });
const row = (panel, peer) => panel.locator(`[data-peer-id="${peer.id}"]`);

async function session(browser, options = {}) {
  const context = await browser.newContext({
    serviceWorkers: "block",
    viewport: desktop,
    ...options,
  });
  await context.route("**/*", async (route) => {
    const target = new URL(route.request().url());
    if (target.origin === base.origin || ["data:", "blob:"].includes(target.protocol)) {
      await route.continue();
    } else {
      otherOrigins.add(target.origin);
      await route.abort();
    }
  });
  await context.routeWebSocket(/.*/, (socket) => {
    if (new URL(socket.url()).host === base.host) socket.connectToServer();
    else {
      otherOrigins.add(new URL(socket.url()).origin);
      socket.close();
    }
  });
  return context;
}

async function register(context, name) {
  const token = randomUUID();
  const response = await context.request.post(url("/api/auth/sign-up/email"), {
    timeout: 60_000,
    headers: { Origin: base.origin },
    data: {
      name,
      email: `world-social-ui-${token}@example.test`,
      password: `WorldSocialLocal!${token}`,
    },
  });
  assert.equal(response.status(), 200);
  const identity = await context.request.get(url("/api/venue/identity"));
  assert.equal(identity.status(), 200);
  const result = await identity.json();
  assert.equal(result.mode, "local");
  assert.equal(result.identity.displayName, name);
  return { id: result.identity.publicId, name };
}

async function newPage(context, rendered = true) {
  const page = await context.newPage();
  page.setDefaultTimeout(45_000);
  page.on("pageerror", (error) => evidence.pageErrors.push(error.message));
  page.on("request", (request) => {
    const target = new URL(request.url());
    if (
      target.origin === base.origin &&
      target.pathname.startsWith("/api/venue/world")
    ) {
      const key = `${request.method()} ${target.pathname}${target.search}`;
      const stableKey = key.replace(/=([0-9a-f-]{36}|\d+)(?=&|$)/g, "=<value>");
      evidence.requests[stableKey] = (evidence.requests[stableKey] ?? 0) + 1;
    }
  });
  page.on("response", async (response) => {
    const address = new URL(response.url());
    if (
      address.pathname !== "/api/venue/world/social" ||
      !address.searchParams.has("peer")
    )
      return;
    const payload = await response.json().catch(() => null);
    evidence.relationshipResponses.push({
      status: response.status(),
      relation: payload?.relation ?? null,
    });
  });
  page.on("requestfailed", (request) => {
    const address = new URL(request.url());
    if (
      address.pathname === "/api/venue/world/social" &&
      address.searchParams.has("peer")
    ) {
      evidence.relationshipResponses.push({
        network: request.failure()?.errorText ?? null,
      });
    }
  });
  await page.goto(venueUrl, { waitUntil: "domcontentloaded" });
  assert.equal(new URL(page.url()).pathname, "/venue");
  await page.waitForFunction(
    (needsRenderer) =>
      (!needsRenderer || window.venueRenderSnapshot?.()?.ready) &&
      document.querySelector('[data-world-connection="connected"]'),
    rendered,
    { timeout: 60_000 },
  );
  if (!rendered) await expect(page.locator('[data-venue-mode="lite"]')).toBeVisible();
  await expect(page.locator(showcaseAudioSelector)).toHaveCount(1);
  return page;
}

async function capture(page, name) {
  const file = `${name}.png`;
  const data = await page.screenshot({
    path: path.join(directory, file),
    animations: "disabled",
  });
  evidence.captures[name] = {
    file,
    sha256: createHash("sha256").update(data).digest("hex"),
  };
}

async function openQuickFromRoster(page, peer) {
  const roster = byId(page, "world-panel-roster");
  if ((await roster.getAttribute("aria-expanded")) !== "true") await roster.click();
  await byId(page, "world-dock")
    .locator(`[data-guest-id="${peer.id}"]`)
    .getByTestId("world-roster-user")
    .click();
  await expect(menu(page)).toHaveAttribute("data-user-id", peer.id);
}

async function openProfileFromRoster(page, peer) {
  await openQuickFromRoster(page, peer);
  await menu(page)
    .getByRole("button", { name: "View profile", exact: true })
    .press("Enter");
  await expect(profile(page)).toHaveAttribute("data-user-id", peer.id);
}

async function checkQuickMenuDuringPresenceGap(page, peer) {
  await page.evaluate((peerId) => {
    const roster = document.querySelector('[data-testid="world-dock"]');
    const opened = document.querySelector('[data-testid="world-user-menu"]');
    const hasPeer = () =>
      Array.from(roster?.querySelectorAll("[data-guest-id]") ?? []).some(
        (row) => row.dataset.guestId === peerId,
      );
    if (!opened || opened.dataset.userId !== peerId || !hasPeer()) {
      throw new Error(
        "The selected actor and actual roster row must exist before the gap.",
      );
    }
    const state = {
      armed: false,
      observation: null,
      hasPeer,
      stop: () => observer.disconnect(),
    };
    const observer = new MutationObserver(() => {
      if (!state.armed || hasPeer()) return;
      state.observation = {
        rosterTemporarilyOmittedPeer: true,
        originalQuickMenuStayedMounted:
          document.querySelector('[data-testid="world-user-menu"]') === opened,
      };
      observer.disconnect();
    });
    window.worldSocialContinuityAudit = state;
    observer.observe(document.body, {
      childList: true,
      subtree: true,
      attributes: true,
    });
  }, peer.id);

  let injected = false;
  const endpoint = url("/api/venue/world");
  const omitPeerOnce = async (route) => {
    const request = route.request();
    if (
      injected ||
      request.method() !== "POST" ||
      request.postDataJSON()?.type !== "sync"
    ) {
      await route.fallback();
      return;
    }
    const response = await route.fetch();
    const snapshot = response.ok() ? await response.json() : null;
    const hasRealPeer =
      snapshot?.active && snapshot.guests.some((guest) => guest.id === peer.id);
    const armed =
      hasRealPeer &&
      (await page.evaluate(() => {
        const state = window.worldSocialContinuityAudit;
        if (!state.hasPeer()) return false;
        state.armed = true;
        return true;
      }));
    if (!armed) {
      await route.fulfill({ response });
      return;
    }
    injected = true;
    await route.fulfill({
      status: response.status(),
      contentType: "application/json",
      headers: { "Cache-Control": "no-store" },
      json: {
        ...snapshot,
        guests: snapshot.guests.filter((guest) => guest.id !== peer.id),
      },
    });
  };
  await page.route(endpoint, omitPeerOnce);
  try {
    const observed = await page.waitForFunction(
      () => window.worldSocialContinuityAudit.observation,
      undefined,
      { timeout: 15_000 },
    );
    evidence.quickMenuContinuity = await observed.jsonValue();
    assert.equal(injected, true);
    assert.deepEqual(evidence.quickMenuContinuity, {
      rosterTemporarilyOmittedPeer: true,
      originalQuickMenuStayedMounted: true,
    });
    await expect(
      byId(page, "world-dock").locator(`[data-guest-id="${peer.id}"]`),
    ).toHaveCount(1);
    console.log(
      "The selected quick menu stayed mounted through one omitted presence reply.",
    );
  } finally {
    await page.unroute(endpoint, omitPeerOnce);
    await page.evaluate(() => {
      window.worldSocialContinuityAudit.stop();
      delete window.worldSocialContinuityAudit;
    });
  }
}

async function moveForward(page, duration) {
  await canvas(page).focus();
  await page.keyboard.down("w");
  try {
    await wait(duration);
  } finally {
    await page.keyboard.up("w");
  }
}

async function openQuickOnAvatar(page, peer) {
  const anchor = await page.waitForFunction((id) => {
    const point = window
      .venueRenderSnapshot?.(true)
      ?.actors.find((actor) => actor.id === id)?.pickAnchor;
    return point &&
      document
        .elementFromPoint(point.x, point.y)
        ?.matches('canvas[data-testid="world-play-canvas"]')
      ? point
      : null;
  }, peer.id);
  const { x, y } = await anchor.jsonValue();
  await page.mouse.click(x, y, { button: "right" });
  await expect(menu(page)).toHaveAttribute("data-user-id", peer.id);
}

async function switchToLightweightVenue(page) {
  await byId(page, "world-header-settings").click();
  await byId(page, "world-toggle-lite").click();
  await expect(page.locator('[data-venue-mode="lite"]')).toBeVisible();
  await byId(page, "world-dock-close").click();
}

async function openFriends(page) {
  if (!(await friends(page).isVisible())) {
    if (!(await byId(page, "world-panel-friends").isVisible()))
      await byId(page, "world-panel-roster").click();
    await byId(page, "world-panel-friends").click();
  }
  await expect(friends(page)).toBeVisible();
}

async function openConversation(page, peer) {
  await openFriends(page);
  await row(friends(page), peer).getByTestId("world-social-friend-message").click();
  await expect(messages(page)).toBeVisible();
  await expect(
    messages(page).getByRole("heading", { name: peer.name, exact: true }),
  ).toBeVisible();
}

async function send(page, draft) {
  const input = byId(page, "world-direct-message-input");
  await input.fill(draft);
  await expect(byId(page, "world-direct-message-send")).toBeEnabled();
  await input.press("Enter");
  await expect(history(page).getByText(draft, { exact: true })).toBeVisible();
}

async function sendWithComposition(page, draft) {
  const input = byId(page, "world-direct-message-input");
  let transmissions = 0;
  const count = (request) => {
    if (
      request.method() === "POST" &&
      new URL(request.url()).pathname === "/api/venue/world/social/messages" &&
      request.postDataJSON()?.action === "send"
    )
      transmissions += 1;
  };
  page.on("request", count);
  try {
    await input.fill(draft);
    await input.dispatchEvent("compositionstart", { data: "요" });
    await input.press("Enter");
    assert.equal(transmissions, 0, "Enter must not submit while composing Hangul.");
    await input.dispatchEvent("compositionend", { data: "요" });
    await send(page, draft);
    assert.equal(transmissions, 1);
    await expect(
      page.getByTestId("world-chat-history").getByText(draft, { exact: true }),
    ).toHaveCount(0);
  } finally {
    page.off("request", count);
  }
}

async function checkWindowPosition(page, peer) {
  const window = controls(page, "world-messages-window");
  const before = await window.boundingBox();
  const handle = await window.getByTestId("world-window-drag").boundingBox();
  assert.ok(before && handle);
  await page.mouse.move(handle.x + 24, handle.y + 14);
  await page.mouse.down();
  await page.mouse.move(handle.x - 80, handle.y + 52, { steps: 6 });
  await page.mouse.up();
  const placed = await window.boundingBox();
  assert.ok(placed && placed.x < before.x - 60 && placed.y > before.y + 20);
  await window.getByTestId("world-window-close").click();
  await expect(messages(page)).toHaveCount(0);
  await openConversation(page, peer);
  const reopened = await controls(page, "world-messages-window").boundingBox();
  assert.ok(
    reopened &&
      Math.abs(reopened.x - placed.x) < 2 &&
      Math.abs(reopened.y - placed.y) < 2,
  );
}

async function reportDirectMessage(page, remoteText, fullscreen = false) {
  const toggle = byId(page, "world-toggle-fullscreen");
  if (fullscreen) {
    await toggle.click();
    await page.waitForFunction(() =>
      document.fullscreenElement?.querySelector(
        '[data-testid="world-messages-window"]',
      ),
    );
  }
  const incoming = history(page)
    .locator("li[data-message-id]")
    .filter({ hasText: remoteText });
  await incoming.getByRole("button", { name: "Report message" }).click();
  const dialog = confirmation(page);
  await expect(dialog).toBeVisible();
  if (fullscreen) {
    assert.equal(
      await dialog.evaluate((element) => document.fullscreenElement?.contains(element)),
      true,
    );
  }
  await expect(dialog.getByRole("button", { name: "Cancel" })).toBeFocused();
  await dialog.getByLabel("Reason", { exact: true }).selectOption("spam");
  await dialog
    .getByLabel("Details (optional)", { exact: true })
    .fill("Synthetic report evidence for UI verification.");
  const [receipt] = await Promise.all([
    page.waitForResponse(
      (response) =>
        response.request().method() === "POST" &&
        new URL(response.url()).pathname === "/api/venue/world/reports",
    ),
    dialog.getByRole("button", { name: "Submit report" }).click(),
  ]);
  assert.equal(receipt.status(), 201);
  await expect(dialog).toHaveCount(0);
  await expect(page.getByText("Report submitted.", { exact: true })).toBeVisible();
  if (fullscreen) {
    await toggle.click();
    await page.waitForFunction(() => !document.fullscreenElement);
  }
}

async function sendGlobal(page, text) {
  if (!(await byId(page, "world-chat-input").isVisible()))
    await byId(page, "world-panel-chat").click();
  const input = byId(page, "world-chat-input");
  await input.fill(text);
  await byId(page, "world-chat-send").click();
  await expect(
    byId(page, "world-chat-history").getByText(text, { exact: true }),
  ).toBeVisible();
}

async function checkContinuousAudit(viewer, senderPage, viewerIdentity, peer) {
  const publicLog = byId(viewer, "world-chat-history");
  const previous = "Continuity audit public message before blocking";
  const fresh = "Continuity audit public message after blocking";

  await viewer.bringToFront();
  await expect(byId(viewer, "world-hud-status")).toBeVisible();
  await expect(viewer.locator(showcaseAudioSelector)).toHaveCount(1);
  await senderPage.bringToFront();
  await sendGlobal(senderPage, previous);
  await viewer.bringToFront();
  await expect(publicLog.getByText(previous, { exact: true })).toBeVisible();
  console.log("The viewer received the peer's public message before blocking.");

  if (await profile(viewer).isVisible()) {
    await controls(viewer, "world-music-profile")
      .getByTestId("world-window-close")
      .click();
  }
  await viewer.keyboard.press("Escape");
  await openProfileFromRoster(viewer, peer);
  await expect(
    profile(viewer).getByRole("heading", { name: peer.name, exact: true }),
  ).toBeVisible();
  await profile(viewer).getByTestId("world-social-open-message").click();
  await expect(profile(viewer)).toHaveCount(0);
  await expect(byId(viewer, "world-dock")).toBeHidden();
  const outgoing = "연속 검증 개인 메시지 🎵";
  await sendWithComposition(viewer, outgoing);
  await senderPage.bringToFront();
  await openConversation(senderPage, viewerIdentity);
  await expect(history(senderPage).getByText(outgoing, { exact: true })).toBeVisible();
  const incoming = "개인 메시지 응답 🙂";
  await send(senderPage, incoming);
  await viewer.bringToFront();
  await expect(history(viewer).getByText(incoming, { exact: true })).toBeVisible();
  await expect(publicLog.getByText(incoming, { exact: true })).toHaveCount(0);
  await reportDirectMessage(viewer, incoming);
  evidence.checks.push(
    "The detailed profile opened direct messages in the same venue, the existing HUD/player remained, both browsers exchanged private texts with Hangul composition, and an authorized direct-message report returned HTTP 201.",
  );
  console.log("Detailed profile, private message exchange, and report receipt passed.");
  await capture(viewer, "continuous-private-report");

  await controls(viewer, "world-messages-window")
    .getByTestId("world-window-close")
    .click();
  await openProfileFromRoster(viewer, peer);
  await profile(viewer).getByTestId("world-social-block").click();
  const [block] = await Promise.all([
    viewer.waitForResponse(
      (response) =>
        response.request().method() === "POST" &&
        new URL(response.url()).pathname === "/api/venue/world/social" &&
        response.request().postDataJSON()?.action === "block",
    ),
    confirmation(viewer).getByRole("button", { name: "Block user" }).click(),
  ]);
  assert.equal(block.status(), 200);
  await expect(confirmation(viewer)).toHaveCount(0);
  await expect(publicLog.getByText(previous, { exact: true })).toHaveCount(0);
  await senderPage.bringToFront();
  await sendGlobal(senderPage, fresh);
  await viewer.bringToFront();
  for (let poll = 0; poll < 2; poll++) {
    await viewer.waitForResponse(
      (response) =>
        response.request().method() === "GET" &&
        new URL(response.url()).pathname === "/api/venue/world/chat" &&
        response.ok(),
    );
    await expect(publicLog.getByText(previous, { exact: true })).toHaveCount(0);
    await expect(publicLog.getByText(fresh, { exact: true })).toHaveCount(0);
  }
  await expect(viewer.locator(showcaseAudioSelector)).toHaveCount(1);
  evidence.checks.push(
    "The actual block action removed a previously displayed public history row, and a newly posted public message stayed hidden through two successful viewer polls.",
  );
  console.log(
    "Public history and fresh peer messages were filtered after the UI block.",
  );
}

async function checkDesktopBubble(viewer, sender, peer) {
  await controls(viewer, "world-friends-window")
    .getByTestId("world-window-close")
    .click();
  const first = "Visible stage message before block";
  const second = "New stage message after block";
  const bubbles = viewer.locator(
    `[data-world-chat-bubble][data-sender-id="${peer.id}"]`,
  );
  const before = bubbles.filter({ hasText: first }).first();
  await sendGlobal(sender, first);
  await expect(
    byId(viewer, "world-chat-history").getByText(first, { exact: true }),
  ).toBeVisible();
  const observedBefore = await before.waitFor({ state: "visible", timeout: 6000 }).then(
    () => true,
    () => false,
  );
  if (observedBefore) await capture(viewer, "desktop-bubble-before");
  await openQuickFromRoster(viewer, peer);
  await menu(viewer).getByTestId("world-social-block").click();
  const dialog = confirmation(viewer);
  const [blocked] = await Promise.all([
    viewer.waitForResponse(
      (response) =>
        response.request().method() === "POST" &&
        new URL(response.url()).pathname === "/api/venue/world/social" &&
        response.request().postDataJSON()?.action === "block",
    ),
    dialog.getByRole("button", { name: "Block user" }).click(),
  ]);
  assert.equal(blocked.status(), 200);
  await expect(dialog).toHaveCount(0);
  await sendGlobal(sender, second);
  for (let i = 0; i < 2; i++) {
    await viewer.waitForResponse(
      (response) =>
        response.request().method() === "GET" &&
        new URL(response.url()).pathname === "/api/venue/world/chat" &&
        response.ok(),
    );
    await expect(
      byId(viewer, "world-chat-history").getByText(second, { exact: true }),
    ).toHaveCount(0);
    await expect(bubbles.filter({ hasText: second })).toHaveCount(0);
  }
  evidence.blockedBubble = {
    observedBeforeBlock: observedBefore,
    observedAfterNewBlockedMessage: false,
  };
  evidence.checks.push(
    observedBefore
      ? "The remote 3D avatar displayed an allowed public bubble. After block, two viewer polls kept the sender’s fresh message absent from the log and the avatar overlay."
      : "The camera did not show the peer’s earlier bubble. After block, two viewer polls kept the sender’s fresh message out of the public log and overlay.",
  );
}

async function checkMobileSafety(touch, senderPage, amber, publicText) {
  if (!(await byId(touch, "world-chat-input").isVisible()))
    await byId(touch, "world-panel-chat").tap();
  await expect(friends(touch)).toHaveCount(0);
  await expect(
    byId(touch, "world-chat-history").getByText(publicText, { exact: true }),
  ).toBeVisible();
  const peerBubbles = touch.locator(
    `[data-world-chat-bubble][data-sender-id="${amber.id}"]`,
  );
  const bubbleBefore = await peerBubbles
    .filter({ hasText: publicText })
    .first()
    .isVisible();
  const globalMessage = byId(touch, "world-chat-history")
    .locator("[data-world-chat-message]")
    .filter({ hasText: publicText });
  await globalMessage.getByTestId("world-chat-report").tap();
  await expect(confirmation(touch)).toBeVisible();
  await confirmation(touch).getByRole("button", { name: "Cancel" }).tap();
  await openFriends(touch);
  await row(friends(touch), amber)
    .getByRole("button", { name: amber.name, exact: true })
    .tap();
  await profile(touch).getByTestId("world-social-block").tap();
  await expect(confirmation(touch)).toBeVisible();
  await confirmation(touch).getByRole("button", { name: "Block user" }).tap();
  await expect(confirmation(touch)).toHaveCount(0);
  await openFriends(touch);
  await expect(
    row(friends(touch), amber).getByTestId("world-social-unblock"),
  ).toBeVisible();
  await byId(touch, "world-panel-chat").tap();
  await expect(friends(touch)).toHaveCount(0);
  await expect(byId(touch, "world-chat-history")).toBeVisible();
  await sendGlobal(touch, "Visible local control after blocking");
  console.log(
    "Mobile Friends sheet closed and global chat sent successfully after block.",
  );
  const whileBlocked = "Public fixture created after blocking";
  await sendGlobal(senderPage, whileBlocked);
  await touch.waitForResponse(
    (response) =>
      response.request().method() === "GET" &&
      new URL(response.url()).pathname === "/api/venue/world/chat" &&
      response.ok(),
  );
  await expect(
    byId(touch, "world-chat-history").getByText(whileBlocked, { exact: true }),
  ).toHaveCount(0);
  const bubbleAfter = await peerBubbles
    .filter({ hasText: whileBlocked })
    .first()
    .isVisible();
  assert.equal(bubbleAfter, false);
  evidence.blockedBubble = {
    observedBeforeBlock: bubbleBefore,
    observedAfterNewBlockedMessage: bubbleAfter,
  };
  await expect(
    byId(touch, "world-chat-history").getByText(publicText, { exact: true }),
  ).toHaveCount(0);
  await expect(touch.locator(showcaseAudioSelector)).toHaveCount(1);
  evidence.checks.push(
    "Global chat can open a scoped report; touch block confirms, removes the friendship, and hides that sender's public message while the player remains mounted.",
  );

  await openFriends(touch);
  await row(friends(touch), amber).getByTestId("world-social-unblock").tap();
  await expect(row(friends(touch), amber)).toHaveCount(0);
  await openQuickFromRoster(touch, amber);
  await menu(touch).getByRole("button", { name: "View profile", exact: true }).tap();
  await profile(touch).getByTestId("world-social-friend-request").tap();
  await expect(
    profile(touch).getByRole("button", { name: "Cancel request", exact: true }),
  ).toBeVisible();
  evidence.checks.push(
    "Unblocking does not restore friendship; the detailed profile offers a new friend request.",
  );
}

try {
  const options = {
    args: ["--disable-background-timer-throttling", "--disable-renderer-backgrounding"],
  };
  const chrome = await chromium.launch({ channel: "chrome", ...options });
  browsers.push(chrome);
  const receiverBrowser = continuousAudit
    ? chrome
    : await chromium.launch({ channel: "msedge", ...options });
  if (receiverBrowser !== chrome) browsers.push(receiverBrowser);
  const violetContext = await session(
    chrome,
    mobileSafetyOnly ? { viewport: mobile, hasTouch: true, isMobile: true } : {},
  );
  const amberContext = await session(
    receiverBrowser,
    checkAvatar ? {} : { reducedMotion: "reduce" },
  );
  const [violet, amber] = await Promise.all([
    register(violetContext, "Violet Social"),
    register(amberContext, "Amber Social"),
  ]);
  if (seedRequest) {
    const seeded = await amberContext.request.post(url("/api/venue/world/social"), {
      timeout: 60_000,
      headers: { Origin: base.origin },
      data: { action: "request", peerId: violet.id },
    });
    assert.equal(seeded.status(), 200);
    assert.equal((await seeded.json()).relation, "outgoing");
    console.log(
      "A real authenticated incoming request was seeded before starting the renderers.",
    );
  }
  const [a, b] = await Promise.all([
    newPage(violetContext),
    newPage(amberContext, checkAvatar),
  ]);
  primaryPage = a;
  console.log("Authenticated venue sessions ready.");
  if (!seedRequest) {
    if (continuousAudit) {
      await a.bringToFront();
      await openQuickFromRoster(a, amber);
      await checkQuickMenuDuringPresenceGap(a, amber);
    } else if (checkAvatar) {
      await Promise.all([moveForward(a, 1_160), moveForward(b, 1_760)]);
      await openQuickOnAvatar(a, amber);
      await switchToLightweightVenue(b);
    } else {
      await openQuickFromRoster(a, amber);
    }
    console.log("The venue quick menu opened.");
    const add = menu(a).getByTestId("world-social-friend-request");
    await expect(add).toBeVisible({ timeout: 60_000 });
    if (continuousAudit) await add.focus();
    const [acceptedRequest] = await Promise.all([
      a.waitForResponse(
        (response) =>
          response.request().method() === "POST" &&
          new URL(response.url()).pathname === "/api/venue/world/social" &&
          response.request().postDataJSON()?.action === "request",
      ),
      continuousAudit ? add.press("Enter") : add.click(),
    ]);
    assert.equal(acceptedRequest.status(), 200);
    assert.equal((await acceptedRequest.json()).relation, "outgoing");
    console.log("The browser friend request was accepted by the server.");
  }
  const recipient = seedRequest ? a : b;
  const sender = seedRequest ? amber : violet;
  if (continuousAudit) await recipient.bringToFront();
  await expect(byId(recipient, "world-unread-friends")).toHaveText("1");
  await openFriends(recipient);
  await row(friends(recipient), sender).getByTestId("world-social-accept").click();
  await expect(
    row(friends(recipient), sender).getByTestId("world-social-friend-message"),
  ).toBeVisible();
  await expect(byId(recipient, "world-unread-friends")).toHaveCount(0);
  evidence.checks.push(
    continuousAudit
      ? "The same roster quick menu stayed open through one controlled missing-peer viewer snapshot, then sent a real friend request; the receiver accepted from Friends in lightweight mode."
      : seedRequest
        ? "A private authenticated API request seeds the scenario; the receiving browser shows the badge and accepts it in the Friends window."
        : checkAvatar
          ? "Avatar right-click request, incoming badge, and acceptance from the Friends window."
          : "Roster opens the venue quick menu, which sends a friend request; the receiver accepts from the Friends window in lightweight mode.",
  );
  console.log("The receiving browser accepted the friend request.");
  if (continuousAudit) {
    await checkContinuousAudit(a, b, violet, amber);
  } else if (desktopBubbleOnly) {
    await checkDesktopBubble(a, b, amber);
  } else if (mobileSafetyOnly) {
    const publicText = "Mobile chat masking fixture";
    await sendGlobal(b, publicText);
    await checkMobileSafety(a, b, amber, publicText);
    await capture(a, "mobile-safety");
  } else {
    await a.keyboard.press("Escape");
    await openQuickFromRoster(a, amber);
    await menu(a).getByRole("button", { name: "View profile", exact: true }).click();
    await expect(profile(a)).toHaveAttribute("data-user-id", amber.id);
    await profile(a).getByTestId("world-social-open-message").click();
    await expect(profile(a)).toHaveCount(0);
    await expect(byId(a, "world-dock")).toBeHidden();
    const first = "안녕하세요 🎵 세계 무대";
    await sendWithComposition(a, first);
    await expect(byId(b, "world-unread-messages")).toHaveText("1");
    await openConversation(b, violet);
    await expect(history(b).getByText(first, { exact: true })).toBeVisible();
    await expect(byId(b, "world-unread-messages")).toHaveCount(0);
    evidence.checks.push(
      "Music profile opens a separate direct conversation; Hangul composition and emoji send exactly once without global chat.",
    );

    const aWindow = controls(a, "world-messages-window");
    await aWindow.getByTestId("world-window-minimize").click();
    await expect(aWindow).toHaveAttribute("data-minimized", "true");
    const reply = "받았어요 🙂";
    await send(b, reply);
    await expect(byId(a, "world-unread-messages")).toHaveText("1");
    await aWindow.getByTestId("world-window-minimize").click();
    await expect(history(a).getByText(reply, { exact: true })).toBeVisible();
    await expect(byId(a, "world-unread-messages")).toHaveCount(0);
    await checkWindowPosition(a, amber);
    evidence.checks.push(
      "A minimized window retains unread counts, restoring marks them read, and a dragged position survives reopening.",
    );

    await reportDirectMessage(a, reply, true);
    await capture(a, "desktop-private-messages");
    await capture(b, "desktop-private-received");
    evidence.checks.push(
      "Fullscreen keeps the direct history and the authorized report dialog inside the venue; a real report receipt is returned.",
    );

    const state = await violetContext.storageState();
    await violetContext.close();
    const offline = "다시 접속하면 볼 메시지 📩";
    await send(b, offline);
    const publicText = "공개 채팅 회귀 검증 — World Social";
    await sendGlobal(b, publicText);
    const touchContext = await session(chrome, {
      viewport: mobile,
      hasTouch: true,
      isMobile: true,
      storageState: state,
    });
    const touch = await newPage(touchContext);
    primaryPage = touch;
    await expect(byId(touch, "world-unread-messages")).toHaveText("1");
    await openConversation(touch, amber);
    await expect(history(touch).getByText(offline, { exact: true })).toBeVisible();
    const sheet = await controls(touch, "world-messages-window").boundingBox();
    assert.ok(
      sheet &&
        sheet.y > mobile.height / 3 &&
        sheet.x >= 0 &&
        sheet.x + sheet.width <= mobile.width,
    );
    await capture(touch, "mobile-direct-sheet");
    evidence.checks.push(
      "Offline delivery persists into an authenticated mobile session with unread badge and a lower sheet.",
    );

    await controls(touch, "world-messages-window")
      .getByTestId("world-window-close")
      .tap();
    await checkMobileSafety(touch, b, amber, publicText);
  }

  assert.deepEqual(evidence.pageErrors, []);
  assert.deepEqual([...otherOrigins], []);
  evidence.status = "PASS";
} catch (error) {
  evidence.failure = String(error?.message ?? error);
  if (primaryPage && !primaryPage.isClosed()) {
    await capture(primaryPage, "failure").catch(() => {});
    evidence.menuOnFailure = await menu(primaryPage)
      .allTextContents()
      .catch(() => []);
  }
  throw error;
} finally {
  await Promise.allSettled(browsers.map((browser) => browser.close()));
  evidence.offOrigin = [...otherOrigins];
  await writeFile(
    path.join(directory, "world-social-ui.json"),
    `${JSON.stringify(evidence, null, 2)}\n`,
  );
}
