import assert from "node:assert/strict";
import { createHash, randomUUID } from "node:crypto";
import { mkdir, readFile, writeFile } from "node:fs/promises";
import { dirname, join, resolve } from "node:path";
import { setTimeout as pause } from "node:timers/promises";
import { fileURLToPath } from "node:url";
import { parseArgs } from "node:util";
import { chromium } from "playwright";
import { browserTestBase, seedActiveShowcase, showcaseAudioSelector } from "../../tests/showcase-browser-fixture.mjs";
import { verifyTraversal } from "../world-polish-01/verify-traversal.mjs";

const workspace = resolve(dirname(fileURLToPath(import.meta.url)), "../..");
const { values } = parseArgs({ options: {
  origin: { type: "string", default: "http://127.0.0.1:3108" },
  output: { type: "string", default: join(workspace, ".data/world-blender-01/finishing/functional") },
  manifest: { type: "string", default: join(workspace, "public/world/art-03/manifest.json") },
  checks: { type: "string", default: "chat,bidirectionalMovement,traversalCollisionAndSeat,sharedAudioAndStage" },
  "chat-enter": { type: "boolean" },
}});
const base = browserTestBase(values.origin);
const output = resolve(values.output);
const expected = await readFile(values.manifest);
const response = await fetch(new URL("/world/art-03/manifest.json", base));
assert.equal(response.status, 200);
const manifestBytes = Buffer.from(await response.arrayBuffer());
assert.deepEqual(manifestBytes, expected);
const evidence = {
  status: "FAIL", route: "/venue?worldDiagnostics=1", origin: base.origin,
  manifestSha256: createHash("sha256").update(manifestBytes).digest("hex"),
  browsers: [], checks: {}, errors: [],
};
const snapshots = (page) => page.evaluate(() => window.venueRenderSnapshot());
const canvas = (page) => page.getByTestId("world-play-canvas");
const contexts = [];
const browsers = [];
const selectedChecks = new Set(values.checks.split(","));
const checkStageRole = selectedChecks.has("performerAccess");
const stageRoleOnly = checkStageRole && selectedChecks.size === 1;

async function protectedContext(browser, storageState) {
  const context = await browser.newContext({
    viewport: { width: 1440, height: 960 }, deviceScaleFactor: 1,
    locale: "en-US", reducedMotion: "no-preference", serviceWorkers: "block",
    storageState,
  });
  contexts.push(context);
  await context.route("**/*", (route) => {
    const url = new URL(route.request().url());
    return url.origin === base.origin || ["data:", "blob:"].includes(url.protocol)
      ? route.continue()
      : route.abort();
  });
  return context;
}

async function signup(context, origin, name) {
  const headers = { Origin: origin };
  const auth = await context.request.post(origin + "/api/auth/sign-up/email", {
    headers, data: { name, email: "finishing-" + randomUUID() + "@example.test", password: "LocalFinish!" + randomUUID() },
  });
  assert.equal(auth.status(), 200);
  const response = await context.request.get(origin + "/api/venue/identity");
  assert.equal(response.status(), 200);
  const identity = await response.json();
  assert.equal(identity.mode, "local");
  assert.equal(identity.identity.displayName, name);
  return identity.identity.publicId;
}

async function joinVenue(browser, channel, index, account) {
  const context = await protectedContext(browser, account?.storageState);
  const id = account?.id ?? await signup(context, base.origin, "Local review listener " + index);
  if (account) {
    const response = await context.request.get(new URL("/api/venue/identity", base).href);
    assert.equal(response.status(), 200);
    assert.equal((await response.json()).identity.publicId, id, "The performer page must retain its actual authentication.");
  }
  const page = await context.newPage();
  page.on("pageerror", ({ message }) => evidence.errors.push({ channel, message }));
  assert.equal((await page.goto(new URL(evidence.route, base).href)).status(), 200);
  await page.waitForFunction((id) => {
    const state = window.venueRenderSnapshot?.();
    return state?.ready && state.player?.id === id
      && document.querySelector('[data-world-connection="connected"]');
  }, id, { timeout: 35_000 }).catch(async (error) => {
    const status = await page.evaluate((expectedId) => {
      const state = window.venueRenderSnapshot?.();
      return { ready: state?.ready, expectedPlayer: state?.player?.id === expectedId,
        connection: document.querySelector('[data-world-connection]')?.getAttribute("data-world-connection") };
    }, id).catch(() => null);
    throw new Error("Venue renderer did not settle for the " + (account ? "performer" : "listener") + ": " + JSON.stringify(status), { cause: error });
  });
  const settings = page.getByTestId("world-panel-settings");
  await settings.click();
  await page.getByTestId("world-quality").selectOption("balanced");
  await page.getByTestId("world-dock-close").click();
  await page.waitForFunction(() => window.venueRenderSnapshot()?.quality === "balanced");
  return { page, id };
}

async function check(name, action) {
  if (!selectedChecks.delete(name)) return;
  try {
    const data = await action();
    evidence.checks[name] = { pass: true, ...data };
  } catch (error) {
    evidence.checks[name] = { pass: false, error: error.message };
  }
  console.log(name + ": " + (evidence.checks[name].pass ? "PASS" : evidence.checks[name].error));
  await writeFile(join(output, "functional.json"), JSON.stringify(evidence, null, 2) + "\n");
}

async function chatAndBubble(sender, receiver) {
  const text = "SUBLEVEL local finishing " + randomUUID().slice(0, 8);
  const isChatPost = (request) => new URL(request.url()).pathname === "/api/venue/world/chat" && request.method() === "POST";
  const sent = [];
  const request = (call) => { if (isChatPost(call)) sent.push({ started: true }); };
  const failed = (call) => { if (isChatPost(call)) sent.push({ requestFailure: call.failure()?.errorText }); };
  sender.page.on("request", request);
  sender.page.on("requestfailed", failed);
  try {
    for (const { page } of [sender, receiver]) {
      if (!(await page.getByTestId("world-chat").isVisible())) await page.getByTestId("world-panel-chat").click();
    }
    await sender.page.bringToFront();
    const input = sender.page.getByTestId("world-chat-input");
    await input.fill(text);
    await sender.page.waitForFunction(() => document.querySelector('[data-testid="world-chat-send"]')?.disabled === false);
    if (values["chat-enter"]) await input.focus();
    const [posted] = await Promise.all([
      sender.page.waitForResponse((res) => isChatPost(res.request()), { timeout: 15_000 }),
      values["chat-enter"] ? input.press("Enter") : sender.page.getByTestId("world-chat-send").click(),
    ]);
    assert.equal(posted.status(), 200);
    const received = receiver.page.locator("[data-world-chat-message]").filter({ hasText: text });
    const bubble = receiver.page.locator("[data-world-chat-bubble]").filter({ hasText: text });
    await Promise.all([received.waitFor({ timeout: 15_000 }), bubble.waitFor({ timeout: 5_500 })]);
    assert.equal(await received.getAttribute("data-sender-id"), sender.id);
    assert.equal(await bubble.getAttribute("data-sender-id"), sender.id);
    return { input: values["chat-enter"] ? "Enter" : "Click", posted: 200, peerChat: true, peerAvatarBubble: true };
  } catch (error) {
    const visible = await sender.page.evaluate(() => {
      const panel = document.querySelector('[data-testid="world-chat"]');
      const input = panel?.querySelector('[data-testid="world-chat-input"]');
      const button = panel?.querySelector('[data-testid="world-chat-send"]');
      return { statuses: Array.from(panel?.querySelectorAll('[role="status"]') ?? [], (node) => node.textContent.trim()),
        inputFocused: document.activeElement === input, inputLength: input?.value.length,
        sendDisabled: button?.disabled, sendBusy: button?.getAttribute("aria-busy"),
        connection: document.querySelector('[data-world-connection]')?.getAttribute("data-world-connection") };
    }).catch(() => null);
    await sender.page.screenshot({ path: join(output, "chat-sender-failure.png"), timeout: 3000 }).catch(() => {});
    throw new Error(error.message + " " + JSON.stringify({ sent, visible }), { cause: error });
  } finally {
    sender.page.off("request", request);
    sender.page.off("requestfailed", failed);
    for (const { page } of [sender, receiver]) {
      if (await page.getByTestId("world-chat").isVisible()) await page.getByTestId("world-chat-hide").click();
    }
  }
}

async function moveForPeer(sender, receiver) {
  const before = (await snapshots(sender.page)).player.x;
  await sender.page.bringToFront();
  await canvas(sender.page).click({ position: { x: 330, y: 285 } });
  await canvas(sender.page).focus();
  await sender.page.waitForFunction(() => document.activeElement?.matches('[data-testid="world-play-canvas"]'));
  await sender.page.keyboard.down("d");
  try {
    await sender.page.waitForFunction((x) => window.venueRenderSnapshot().player.x > x + .72, before,
      { timeout: 12_000 });
  } finally {
    await sender.page.keyboard.up("d");
  }
  const move = await receiver.page.waitForFunction(({ id, before }) => {
    const actor = window.venueRenderSnapshot().actors.find((item) => item.id === id);
    const difference = actor && actor.x - before;
    return actor?.target && actor.target.x > before + .4 && difference > .45 && difference;
  }, { id: sender.id, before }, { timeout: 15_000 });
  return Number((await move.jsonValue()).toFixed(3));
}

async function seedPerformance(rememberPerformer) {
  process.env.KC_SHOWCASE_TEST_ORIGIN = base.origin;
  return seedActiveShowcase({ newContext: () => protectedContext(browsers[0]) }, base, {
    async register(context, origin) {
      const id = await signup(context, origin, "SUBLEVEL local test performer");
      if (rememberPerformer) rememberPerformer({ id, storageState: await context.storageState() });
    },
  });
}

async function sharedAudio(left, right, rememberPerformer) {
  const track = await seedPerformance(rememberPerformer);
  const pages = [left.page, right.page];
  const playing = (page) => page.waitForFunction(({ src, selector }) => {
    const audio = document.querySelector(selector);
    return audio instanceof HTMLAudioElement && audio.currentSrc === src
      && !audio.paused && !audio.seeking && audio.readyState >= 3;
  }, { src: track.src, selector: showcaseAudioSelector }, { timeout: 15_000 });
  await Promise.all(pages.map((page) => page.getByRole("heading", { name: track.title, exact: true }).waitFor()));
  for (const [index, page] of pages.entries()) {
    await page.bringToFront();
    await page.getByRole("button", { name: "Join listening", exact: true }).click();
    await playing(page);
    if (!index) await pause(1800);
  }
  let aligned;
  for (let attempt = 0; attempt < 10; attempt++) {
    const [a, b] = await Promise.all(pages.map((page) => page.locator(showcaseAudioSelector).evaluate((audio) => ({
      epochMs: performance.timeOrigin + performance.now(), position: audio.currentTime, paused: audio.paused,
    }))));
    const drift = Math.abs((a.position - b.position) * 1000 - (a.epochMs - b.epochMs));
    if (!a.paused && !b.paused && b.position >= 1.2 && drift <= 500) {
      aligned = { lateClientPositionSeconds: b.position, driftMs: Number(drift.toFixed(3)) };
      break;
    }
    await pause(300);
  }
  assert.ok(aligned, "The authenticated listeners must join the same 220 Hz fixture on time.");
  const stage = (page) => page.evaluate(() => ({
    ...window.venueRenderSnapshot().stage, sampledAt: performance.timeOrigin + performance.now(),
  }));
  const [firstStage, peerStage] = await Promise.all(pages.map(stage));
  assert.equal(firstStage.preset, "LIVE");
  assert.equal(peerStage.preset, "LIVE");
  const clockDelta = Math.abs((firstStage.elapsedSeconds - peerStage.elapsedSeconds) * 1000 - (firstStage.sampledAt - peerStage.sampledAt));
  assert.ok(clockDelta <= 650);
  await left.page.getByRole("button", { name: "Mute", exact: true }).click();
  await left.page.getByRole("button", { name: "Pause listening", exact: true }).click();
  await left.page.waitForFunction((selector) => document.querySelector(selector)?.paused, showcaseAudioSelector);
  await playing(right.page);
  await pause(500);
  const [later, peerLater] = await Promise.all(pages.map(stage));
  assert.ok(later.elapsedSeconds > firstStage.elapsedSeconds + .45);
  assert.ok(peerLater.elapsedSeconds > peerStage.elapsedSeconds + .45);
  return { fixture: "Original local 220 Hz WAV", sameTrack: true, ...aligned,
    sharedStageClockMs: Number(clockDelta.toFixed(3)), continuesThroughLocalMuteAndPause: true };
}

await mkdir(output, { recursive: true });
try {
  assert.equal((await fetch(new URL("/api/venue/world", base))).status, 401);
  for (const channel of ["chrome", "msedge"]) {
    const browser = await chromium.launch({
      channel, headless: true, args: ["--enable-unsafe-swiftshader", "--disable-background-networking"],
    });
    browsers.push(browser);
    evidence.browsers.push({ channel, version: browser.version() });
  }
  const clients = [];
  for (const [index, browser] of (stageRoleOnly ? browsers.slice(0, 1) : browsers).entries()) {
    clients.push(await joinVenue(browser, evidence.browsers[index].channel, index + 1));
  }
  const ids = clients.map(({ id }) => id);
  await Promise.all(clients.map(({ page }) => page.waitForFunction((ids) => {
    const actors = window.venueRenderSnapshot()?.actors ?? [];
    return ids.every((id) => actors.some((actor) => actor.id === id));
  }, ids)));
  const [left, right] = clients;
  await check("bidirectionalMovement", async () => ({
    westClientSeenByPeerM: await moveForPeer(left, right),
    eastClientSeenByPeerM: await moveForPeer(right, left),
  }));
  await check("chat", () => chatAndBubble(right, left));
  await check("traversalCollisionAndSeat", async () => {
    const trace = await verifyTraversal(clients, { screenshots: output, continuousRamp: true });
    const missed = trace.routes.flatMap(({ label, ascentObserved, descentObserved }) => [
      ...(ascentObserved.error ? [label + " ascent: " + ascentObserved.error] : []),
      ...(descentObserved.error ? [label + " descent: " + descentObserved.error] : []),
    ]);
    return { ...trace, ...(missed.length && { pass: false, error: missed.join(", ") }) };
  });
  let performer;
  const rememberPerformer = (account) => { performer = account; };
  await check("sharedAudioAndStage", () => sharedAudio(left, right, checkStageRole && rememberPerformer));
  await check("performerAccess", async () => {
    const fixture = stageRoleOnly ? await seedPerformance(rememberPerformer) : null;
    if (fixture) {
      evidence.stageFixture = { title: fixture.title, durationSeconds: fixture.duration, source: "Original 220 Hz local WAV", status: "live" };
      console.log("Active stage fixture " + fixture.title + " (" + fixture.duration + " s)");
    }
    assert.ok(performer, "The isolated audio fixture did not register its performer.");
    if (right) await left.page.close();
    const artistBrowser = stageRoleOnly ? 1 : 0;
    const { verifyStageAccess } = await import("../world-render-01/check-stage-access.mjs");
    const artist = await joinVenue(browsers[artistBrowser], evidence.browsers[artistBrowser].channel, null, performer);
    if (fixture) {
      const response = await artist.page.context().request.get(new URL("/api/showcase/session", base).href);
      assert.equal(response.status(), 200);
      const session = await response.json();
      assert.equal(session.track?.title, fixture.title, "The fixture must remain active when the performer enters.");
      assert.ok(session.schedule.some(({ id, status }) => id === session.track.id && status === "live"));
      evidence.stageFixture.liveAtPerformerJoin = true;
    }
    return verifyStageAccess(right ?? left, artist, output);
  });
  assert.deepEqual([...selectedChecks], [], "Unknown or unavailable functional check.");
  assert.deepEqual(evidence.errors, []);
  if (Object.values(evidence.checks).every(({ pass }) => pass)) evidence.status = "PASS";
} catch (error) {
  evidence.failure = error.message;
} finally {
  await Promise.all(contexts.map((context) => context.close().catch(() => {})));
  await Promise.all(browsers.map((browser) => browser.close()));
  await writeFile(join(output, "functional.json"), JSON.stringify(evidence, null, 2) + "\n");
}
if (evidence.status !== "PASS") process.exitCode = 1;
