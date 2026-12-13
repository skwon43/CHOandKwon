import assert from "node:assert/strict";
import { createHash, randomUUID } from "node:crypto";
import { mkdir, readFile, writeFile } from "node:fs/promises";
import { join, resolve } from "node:path";
import { setTimeout as pause } from "node:timers/promises";
import { parseArgs } from "node:util";
import { chromium, expect as defaultExpect } from "playwright/test";
import { browserTestBase, requireIsolatedShowcaseOrigin } from "../../tests/showcase-browser-fixture.mjs";
import { steer } from "../world-polish-01/verify-traversal.mjs";
import { verifySeatedView } from "../world-visual-01/verify-seated-view.mjs";

const { values } = parseArgs({
  options: {
    origin: { type: "string" },
    output: { type: "string" },
    manifest: { type: "string", default: "public/world/art-03/manifest.json" },
    "race-only": { type: "boolean" },
    "replacement-only": { type: "boolean" },
    "seat-and-replacement": { type: "boolean" },
  },
});
assert.ok(values.origin && values.output, "Pass --origin and --output.");
const base = browserTestBase(values.origin);
requireIsolatedShowcaseOrigin(base);
const output = resolve(values.output);
const url = (pathname) => new URL(pathname, base).href;
const expectedManifest = await readFile(values.manifest);
const sha256 = (data) => createHash("sha256").update(data).digest("hex");
const manifestUrl = url("/world/art-03/manifest.json");
const manifestResponse = await fetch(manifestUrl);
assert.equal(manifestResponse.status, 200);
assert.deepEqual(Buffer.from(await manifestResponse.arrayBuffer()), expectedManifest);
const manifest = JSON.parse(expectedManifest);
const anchorResponse = await fetch(url(manifest.venue.seatAnchors.url));
assert.equal(anchorResponse.status, 200);
const anchorBytes = Buffer.from(await anchorResponse.arrayBuffer());
assert.equal(sha256(anchorBytes), manifest.venue.seatAnchors.sha256);
const anchors = JSON.parse(anchorBytes);
const expect = defaultExpect.configure({ timeout: 16_000 });
const route = "/venue?worldDiagnostics=1";
const canvas = (page) => page.getByTestId("world-play-canvas");
const menu = (page) => page.getByTestId("world-user-menu");
const sound = (page) => page.locator('[data-playback-engine="showcase"]');
const dialog = (page) => page.getByTestId("world-social-confirmation");
const snapshot = (page) => page.evaluate(() => window.venueRenderSnapshot());
const seatId = "FrontLoungeRear-05";
const viewerSeatId = "FrontLoungeRear-04";
const connections = [];
const evidence = {
  status: "FAIL",
  origin: base.origin,
  route,
  manifestSha256: sha256(expectedManifest),
  authenticatedAccounts: 3,
  checks: {},
  syncTraces: {},
};

async function register(browser, label) {
  const context = await browser.newContext({
    viewport: { width: 1440, height: 960 },
    serviceWorkers: "block",
    locale: "en-US",
  });
  await context.route("**/*", (route) => {
    const target = new URL(route.request().url());
    return target.origin === base.origin || ["data:", "blob:"].includes(target.protocol)
      ? route.continue()
      : route.abort();
  });
  const result = await context.request.post(url("/api/auth/sign-up/email"), {
    headers: { Origin: base.origin },
    data: {
      name: label,
      email: "world-integration-" + randomUUID() + "@example.test",
      password: "WorldLocal123!" + randomUUID(),
    },
  });
  assert.equal(result.status(), 200, "Local fixture registration for " + label);
  const identity = await context.request.get(url("/api/venue/identity"));
  assert.equal(identity.status(), 200);
  const { mode, identity: profile } = await identity.json();
  assert.equal(mode, "local");
  const page = await context.newPage();
  const trace = [];
  evidence.syncTraces[label] = trace;
  page.on("response", (item) => {
    if (new URL(item.url()).pathname !== "/api/venue/world" || item.request().method() !== "POST") return;
    const message = item.request().postDataJSON();
    void item.json().then((state) => {
      const self = state.guests?.find(({ id }) => id === profile.publicId);
      trace.push({
        type: message?.type, intended: message?.pose, at: Date.now(), http: item.status(),
        active: state.active, rejection: state.seatRejection, authority: self && {
          x: self.x, y: self.y, floor: self.floor, clip: self.clip, seat: self.seat?.seatId,
        },
      });
      if (trace.length > 65) trace.shift();
    }).catch(() => {});
  });
  assert.equal((await page.goto(url(route))).status(), 200);
  const account = { context, page, id: profile.publicId, label };
  connections.push(account);
  await ready(account);
  await page.getByTestId("world-panel-settings").click();
  await page.getByTestId("world-quality").selectOption("balanced");
  await page.getByTestId("world-dock-close").click();
  await page.waitForFunction(() => window.venueRenderSnapshot()?.quality === "balanced");
  return account;
}

async function ready({ page, id }) {
  await page.waitForFunction((id) => {
    const state = window.venueRenderSnapshot?.();
    return state?.ready && state.player?.id === id
      && document.querySelector('[data-world-connection="connected"]');
  }, id, { timeout: 40_000 });
  await expect(sound(page)).toHaveCount(1);
}

async function openChat(page) {
  if (!(await page.getByTestId("world-chat").isVisible())) {
    await page.getByTestId("world-panel-chat").click();
  }
  await expect(page.getByTestId("world-chat-history")).toBeVisible();
}

async function sendPublic(page, message) {
  await page.bringToFront();
  await openChat(page);
  const input = page.getByTestId("world-chat-input");
  const submit = page.getByTestId("world-chat-send");
  await input.fill(message);
  await expect(submit).toBeEnabled();
  const [response] = await Promise.all([
    page.waitForResponse((item) =>
      item.request().method() === "POST"
      && new URL(item.url()).pathname === "/api/venue/world/chat", { timeout: 15_000 }),
    submit.click(),
  ]);
  assert.equal(response.status(), 200);
}

const history = (page, text) => page.getByTestId("world-chat-history").getByText(text, { exact: true });
const bubble = (page, id, text) => page.locator('[data-world-chat-bubble][data-sender-id="' + id + '"]')
  .filter({ hasText: text });

async function chatLease(page) {
  const response = await page.waitForResponse((item) =>
    item.request().method() === "GET" && item.ok()
    && new URL(item.url()).pathname === "/api/venue/world/chat", { timeout: 16_000 });
  const lease = await response.request().headerValue("x-world-connection-id");
  assert.ok(lease);
  return lease;
}

async function approachSeat(page, id) {
  const seat = anchors.seats.find(({ seatId }) => seatId === id);
  assert.ok(seat);
  await page.bringToFront();
  await canvas(page).click({ position: { x: 330, y: 285 } });
  await canvas(page).focus();
  const [x, , z] = seat.approachPosition;
  await steer(page, "y", -z + 0.6);
  // Approach from the aisle to stay between the inflated sofa and table proxies.
  await steer(page, "y", -z - 0.035);
  for (const waypoint of [-2, -4, x]) {
    await steer(page, "x", waypoint);
    await page.waitForFunction(({ waypoint, z }) => {
      const state = window.venueRenderSnapshot();
      const self = state.actors.find(({ id }) => id === state.player?.id)?.target;
      return self?.clip === "Idle" && Math.hypot(self.x - waypoint, self.y + z) < 0.27;
    }, { waypoint, z }, { timeout: 8_000 }).catch(async (error) => {
      const { player, actors } = await snapshot(page);
      const authority = actors.find(({ id }) => id === player?.id)?.target;
      throw new Error("Seat approach authority at " + waypoint + ": " + JSON.stringify({ player, authority }), { cause: error });
    });
  }
  await page.waitForFunction(
    (id) => {
      const prompt = window.venueRenderSnapshot().seatPrompt;
      return prompt?.seatId === id && prompt.state === "available";
    },
    id,
  );
}

async function selectSeatedPeer(viewer, actor) {
  const { page } = viewer;
  const seat = anchors.seats.find(({ seatId: id }) => id === seatId);
  const [x, floor, z] = seat.position;
  await page.evaluate(({ position, target }) => {
    window.setVenueCameraPreview(position, target, 47);
  }, { position: [x + 1.8, 1.85, z - 2.8], target: [x, floor + 0.76, z] });
  const candidate = await page.waitForFunction((publicId) => {
    const entry = window.venueRenderSnapshot(true).actors.find(({ id }) => id === publicId);
    const point = entry?.pickAnchor;
    const target = point && document.elementFromPoint(point.x, point.y);
    return entry?.seat?.phase === "seated"
      && target?.matches('[data-testid="world-play-canvas"]') && point;
  }, actor.id, { timeout: 18_000 });
  const point = await candidate.jsonValue();
  await canvas(page).focus();
  await page.mouse.move(point.x, point.y);
  await page.waitForFunction(
    (id) => window.venueRenderSnapshot().selection?.hoveredId === id,
    actor.id, { timeout: 10_000 },
  ).catch((error) => {
    throw new Error("Seated peer mesh did not receive its projected torso ray at " + JSON.stringify(point), { cause: error });
  });
  await page.mouse.click(point.x, point.y, { button: "right" });
  await expect(menu(page)).toHaveAttribute("data-user-id", actor.id);
  await page.waitForFunction((id) => {
    const { selectedId, ringVisible } = window.venueRenderSnapshot().selection;
    return selectedId === id && ringVisible;
  }, actor.id);
  await expect(sound(page)).toHaveCount(1);
  await page.screenshot({ path: join(output, "seated-avatar-menu.png") });
  return point;
}

async function confirmBlockWhileNearSeat(page) {
  await menu(page).getByTestId("world-social-block").click();
  await expect(dialog(page)).toBeVisible();
  const before = (await snapshot(page)).player;
  assert.equal((await snapshot(page)).seatPrompt?.seatId, viewerSeatId);
  await page.keyboard.press("e");
  await page.keyboard.down("d");
  try {
    await pause(360);
  } finally {
    await page.keyboard.up("d");
  }
  const after = (await snapshot(page)).player;
  assert.equal(after.seat, null, "The dialog intercepted the otherwise available seat.");
  const displacement = Math.hypot(after.x - before.x, after.y - before.y);
  assert.ok(displacement <= 0.02, "The modal must suppress native venue movement.");
  const [response] = await Promise.all([
    page.waitForResponse((item) =>
      item.request().method() === "POST"
      && new URL(item.url()).pathname === "/api/venue/world/social"
      && item.request().postDataJSON()?.action === "block"),
    dialog(page).getByRole("button", { name: "Block user" }).click(),
  ]);
  assert.equal(response.status(), 200);
  await expect(dialog(page)).toHaveCount(0);
  await expect(sound(page)).toHaveCount(1);
  return { displacement, seatBlockedByModal: viewerSeatId, blockStatus: response.status() };
}

async function raceForSeat(first, second) {
  const actors = [first, second];
  for (const { page } of actors) {
    if (await page.getByTestId("world-chat").isVisible()) {
      await page.getByTestId("world-chat-hide").click();
    }
    await approachSeat(page, seatId);
  }
  const { promise: competition, resolve: releaseCompetition } = Promise.withResolvers();
  let held = 0;
  const endpoint = "**/api/venue/world";
  const isSit = (request) => {
    if (request.method() !== "POST" || new URL(request.url()).pathname !== "/api/venue/world") {
      return false;
    }
    const data = request.postDataJSON();
    return data?.type === "sit" && data.seatId === seatId;
  };
  const gate = async (route) => {
    if (isSit(route.request())) {
      held += 1;
      if (held === 2) releaseCompetition();
      await competition;
    }
    await route.fallback();
  };
  const deadline = setTimeout(releaseCompetition, 6000);
  let results;
  try {
    for (const { context, page } of actors) {
      await context.route(endpoint, gate);
      await canvas(page).focus();
    }
    const replies = actors.map(({ page }) =>
      page.waitForResponse((item) => isSit(item.request()), { timeout: 14_000 }));
    await Promise.all(actors.map(({ page }) => page.keyboard.press("e")));
    results = await Promise.all((await Promise.all(replies)).map(async (response) => ({
      status: response.status(),
      state: await response.json(),
    })));
  } finally {
    clearTimeout(deadline);
    for (const { context } of actors) await context.unroute(endpoint, gate);
  }
  assert.equal(held, 2, "The two native seat requests were released together.");
  assert.deepEqual(results.map(({ status }) => status), [200, 200]);
  const rejected = results.findIndex(({ state }) => state.seatRejection === "occupied");
  assert.notEqual(rejected, -1, "A seat was claimed by exactly one participant.");
  const winner = actors[1 - rejected];
  const loser = actors[rejected];
  assert.equal(results[1 - rejected].state.seatRejection, undefined);
  await expect(loser.page.getByTestId("world-seat-feedback")).toHaveText("Seat occupied");
  for (const { state } of results) {
    assert.deepEqual(state.guests.filter(({ seat }) => seat?.seatId === seatId).map(({ id }) => id),
      [winner.id]);
  }
  await winner.page.waitForFunction((seatId) => {
    const seat = window.venueRenderSnapshot().player.seat;
    return seat?.seatId === seatId && seat.phase === "seated";
  }, seatId);
  await loser.page.screenshot({ path: join(output, "seat-race-occupied.png") });
  return { seatId, nativeRequests: held, winningAccount: winner.label, rejectedAccount: loser.label,
    rejection: "occupied", exactlyOneOwnerInBothServerReplies: true, occupiedFeedback: true };
}

async function replaceAttachedTab({ context, page, id }) {
  const oldLease = await chatLease(page);
  const next = await context.newPage();
  assert.equal((await next.goto(url(route))).status(), 200);
  await ready({ page: next, id });
  await expect(page.locator('[data-world-connection="replaced"]')).toHaveCount(1);
  const newLease = await chatLease(next);
  assert.notEqual(newLease, oldLease);
  const requestFor = (lease) => context.request.get(url("/api/venue/world/chat"), {
    headers: { Origin: base.origin, "x-world-connection-id": lease },
  });
  const [rejected, current] = await Promise.all([requestFor(oldLease), requestFor(newLease)]);
  assert.equal(rejected.status(), 403);
  assert.equal(current.status(), 200);
  assert.equal((await snapshot(next)).player.id, id);
  await next.screenshot({ path: join(output, "replacement-tab-connected.png") });
  return { sameAuthenticatedIdentity: true, priorTab: "replaced",
    oldLeaseStatus: rejected.status(), newLeaseStatus: current.status(), newSceneReady: true };
}

async function verifySocialFromSeat(actor, viewer, control) {
  await approachSeat(viewer.page, viewerSeatId);
  const messageVisible = "Before block " + randomUUID().slice(0, 8);
  const messageHidden = "After block " + randomUUID().slice(0, 8);

  const playbackNode = await sound(viewer.page).elementHandle();

  return verifySeatedView(actor.page, actor.id, anchors, {
    seatId,
    async capture() {
      await viewer.page.bringToFront();
      const point = await selectSeatedPeer(viewer, actor);
      await viewer.page.keyboard.press("Escape");
      await expect(menu(viewer.page)).toHaveCount(0);
      await openChat(viewer.page);
      await openChat(control.page);
      await sendPublic(actor.page, messageVisible);
      await expect(history(viewer.page, messageVisible)).toBeVisible();
      await expect(bubble(viewer.page, actor.id, messageVisible)).toBeVisible();
      await expect(history(control.page, messageVisible)).toBeVisible();
      await viewer.page.getByTestId("world-chat-hide").click();
      await viewer.page.bringToFront();
      await selectSeatedPeer(viewer, actor);
      const modal = await confirmBlockWhileNearSeat(viewer.page);
      assert.ok(await viewer.page.evaluate((node) =>
        document.querySelector('[data-playback-engine="showcase"]') === node, playbackNode));
      await openChat(viewer.page);
      await expect(history(viewer.page, messageVisible)).toHaveCount(0);
      await sendPublic(actor.page, messageHidden);
      await expect(history(control.page, messageHidden)).toBeVisible();
      const lease = await chatLease(viewer.page);
      assert.equal(await chatLease(viewer.page), lease);
      await expect(history(viewer.page, messageHidden)).toHaveCount(0);
      await expect(bubble(viewer.page, actor.id, messageHidden)).toHaveCount(0);
      await viewer.page.reload();
      await ready(viewer);
      const newLease = await chatLease(viewer.page);
      assert.notEqual(newLease, lease);
      await openChat(viewer.page);
      await expect(history(viewer.page, messageVisible)).toHaveCount(0);
      await expect(history(viewer.page, messageHidden)).toHaveCount(0);
      await expect(bubble(viewer.page, actor.id, messageHidden)).toHaveCount(0);
      assert.equal((await snapshot(actor.page)).player.seat.phase, "seated");
      await actor.page.bringToFront();
      await actor.page.getByTestId("world-chat-hide").click();
      await canvas(actor.page).focus();
      return {
        pointerInput: "Native right-click on seated avatar mesh",
        selectedPointCssPx: point,
        modal,
        sharedAudioElementRetained: true,
        visibleBeforeBlock: true,
        receivedByUnblockedAccount: true,
        removedHistoryAndSuppressedFreshLogAndBubble: true,
        newChatLeaseAndPersistentBlockAfterReload: true,
        seatStayedOccupiedThroughViewerReconnect: true,
      };
    },
  });
}

await mkdir(output, { recursive: true });
const browser = await chromium.launch({
  channel: "chrome",
  headless: true,
  args: ["--enable-unsafe-swiftshader", "--disable-background-networking",
    "--disable-background-timer-throttling", "--disable-renderer-backgrounding"],
});
try {
  evidence.browser = browser.version();
  if (values["replacement-only"] || values["seat-and-replacement"]) {
    evidence.authenticatedAccounts = 1;
    const viewer = await register(browser, "Integration viewer");
    if (values["seat-and-replacement"]) {
      evidence.checks.nativeSeat = await verifySeatedView(viewer.page, viewer.id, anchors, {
        seatId,
        async capture() {
          await viewer.page.screenshot({ path: join(output, "native-seated.png") });
        },
      });
    }
    evidence.checks.sameAccountTabReplacement = await replaceAttachedTab(viewer);
  } else {
    const actor = await register(browser, "Integration seated artist");
    const viewer = await register(browser, "Integration viewer");
    const control = await register(browser, "Integration unblocked listener");
    if (values["race-only"]) {
      evidence.checks.nativeSameSeatRace = await raceForSeat(actor, control);
      evidence.checks.sameAccountTabReplacement = await replaceAttachedTab(viewer);
    } else {
      evidence.checks.nativeSeatWithSocial = await verifySocialFromSeat(actor, viewer, control);
    }
  }
  evidence.status = "PASS";
} catch (error) {
  evidence.error = error.message;
  evidence.lastState = {};
  for (const { page, label } of connections) {
    evidence.lastState[label] = await snapshot(page).then(({ player, seatPrompt, actors, selection }) => ({
      player, seatPrompt, actors, selection,
    })).catch(() => null);
    const file = label.toLowerCase().replaceAll(" ", "-");
    await page.screenshot({ path: join(output, "failed-" + file + ".png") }).catch(() => {});
  }
  throw error;
} finally {
  await browser.close();
  await writeFile(join(output, "seated-social.json"), JSON.stringify(evidence, null, 2) + "\n");
}
