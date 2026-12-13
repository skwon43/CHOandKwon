import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { join } from "node:path";
import { setTimeout as pause } from "node:timers/promises";
import { browserTestBase, seedActiveShowcase, showcaseAudioSelector } from "../../tests/showcase-browser-fixture.mjs";

const selector = '[data-testid="world-play-canvas"]';
const canvas = (page) => page.locator(selector);
const button = (page) => page.getByTestId("world-seat-action");
const snap = (page) => page.evaluate(() => window.venueRenderSnapshot());
const rounded = (number) => Number(number.toFixed(3));
const sha = (bytes) => createHash("sha256").update(bytes).digest("hex");
const plane = ({ x, y }) => [x, y];
const difference = (a, b) => Math.hypot(...a.map((value, index) => value - b[index]));
const ownGuest = (data, id) => data.guests.find((guest) => guest.id === id);
const ownActor = async (client) => (await snap(client.page)).actors.find(({ id }) => id === client.id);

function endpoint(request) {
  return request.method() === "POST" && new URL(request.url()).pathname === "/api/venue/world";
}

function listenCommand(page, type) {
  return page.waitForResponse((response) => endpoint(response.request())
    && response.request().postDataJSON()?.type === type, { timeout: 12_000 });
}

async function post(client, command, connectionId = client.connectionId) {
  return client.page.evaluate(async (body) => {
    const response = await fetch("/api/venue/world", {
      method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body),
    });
    return { status: response.status, data: await response.json() };
  }, { ...command, connectionId });
}

async function readCommand(promise) {
  const response = await promise;
  assert.equal(response.status(), 200);
  return response.json();
}

async function control(page, type, action = "keyboard") {
  const [response] = await Promise.all([
    readCommand(listenCommand(page, type)),
    action === "touch" ? button(page).tap() : page.keyboard.press("e"),
  ]);
  return response;
}

async function steer(page, axis, target) {
  let last;
  for (let attempt = 0; attempt < 6; attempt += 1) {
    last = (await snap(page)).player[axis];
    const direction = Math.sign(target - last);
    if (Math.abs(target - last) < 0.14) return;
    const key = axis === "x" ? (direction > 0 ? "d" : "a") : (direction > 0 ? "w" : "s");
    await page.keyboard.down(key);
    try {
      await page.waitForFunction(({ axis, target, direction }) => {
        const player = window.venueRenderSnapshot()?.player;
        return player && direction * (target - player[axis]) <= 0.065;
      }, { axis, target, direction }, { timeout: 7_500 });
    } finally {
      await page.keyboard.up(key);
    }
    await pause(140);
  }
  throw new Error("Could not align " + axis + " to " + target + "; last observed " + last);
}

async function approach(client, seat) {
  const { page } = client;
  await canvas(page).click();
  const [x, height, z] = seat.approachPosition;
  assert.equal(height, 0, "This fixture stays on the entry floor.");
  const current = (await snap(page)).player;
  // Walk below the entrance portal columns and in front of the backs of the lounge seats.
  if (x < 0 || current.x < -4) await steer(page, "y", -13.93);
  await steer(page, "x", x);
  await steer(page, "y", -z);
  await page.waitForFunction(({ id, x, y }) => {
    const actor = window.venueRenderSnapshot()?.actors.find((item) => item.id === id);
    return actor?.target && Math.hypot(actor.target.x - x, actor.target.y - y) < 0.3
      && actor.target.clip === "Idle";
  }, { id: client.id, x, y: -z }, { timeout: 8_000 });

  // Finish the Playwright approach at the exact shared race fixture through the ordinary
  // server-bounded sync path. No teleport or seat state is injected.
  const heading = (await snap(page)).player.heading;
  let aligned = false;
  for (let attempt = 0; attempt < 5; attempt += 1) {
    const response = await post(client, { type: "sync", pose: { x, y: -z, heading, clip: "Idle" } });
    const guest = ownGuest(response.data, client.id);
    if (guest && Math.hypot(guest.x - x, guest.y + z) < 0.002) {
      aligned = true;
      break;
    }
    await pause(160);
  }
  assert.ok(aligned, "Server-bounded movement did not reach the exact seat approach.");
}

async function matchPrompt(client, seatId, state) {
  const { page } = client;
  await page.waitForFunction(({ seatId, state }) => {
    const prompt = window.venueRenderSnapshot?.().seatPrompt;
    return prompt?.seatId === seatId && prompt.state === state;
  }, { seatId, state }, { timeout: 10_000 });
  const action = button(page);
  await action.waitFor();
  assert.equal(await action.getAttribute("data-seat-id"), seatId);
  assert.equal(await action.getAttribute("data-seat-state"), state);
}

async function renderedSeat(page, actorId, seat) {
  const actor = await page.waitForFunction(({ actorId, seatId, x, y }) => {
    const item = window.venueRenderSnapshot()?.actors.find(({ id }) => id === actorId);
    if (!item || item.seat?.seatId !== seatId || item.seat.phase !== "seated"
      || !Number.isFinite(item.seatProgress) || item.seatProgress < 0.97
      || Math.hypot(item.x - x, item.y - y) > 0.08) return false;
    return item;
  }, { actorId, seatId: seat.seatId, x: seat.position[0], y: -seat.position[2] }, { timeout: 12_000 });
  const rendered = await actor.jsonValue();
  assert.equal(rendered.seatAnimation, seat.seatType === "sofa" ? "Sofa Sit Idle" : "Bar Stool Sit Idle");
  assert.ok(Math.abs(rendered.floor - seat.position[1]) < 0.06);
  return {
    seatId: rendered.seat.seatId, phase: rendered.seat.phase, animation: rendered.seatAnimation,
    progress: rendered.seatProgress, renderPosition: [rendered.x, rendered.floor, -rendered.y],
  };
}

async function observedTransition(page, seatId, phase) {
  const value = await page.waitForFunction(({ seatId, phase }) => {
    const actor = window.venueRenderSnapshot()?.actors.find((item) =>
      item.seat?.seatId === seatId && item.seat.phase === phase);
    const progress = actor?.seatProgress;
    return Number.isFinite(progress) && progress > 0 && progress < 1
      && { animation: actor.seatAnimation, progress };
  }, { seatId, phase }, { timeout: 5_000 });
  return value.jsonValue();
}

async function stand(client, observer, seat, input = "keyboard") {
  await matchPrompt(client, seat.seatId, "seated");
  await canvas(client.page).focus();
  const [data, transition] = await Promise.all([
    control(client.page, "stand", input),
    observedTransition(observer.page, seat.seatId, "standing"),
  ]);
  assert.equal(transition.animation, "Stand Up");
  assert.equal(ownGuest(data, client.id)?.seat?.phase, "standing");
  const [x, height, z] = seat.exitPosition;
  await observer.page.waitForFunction(({ id, x, y, height }) => {
    const actor = window.venueRenderSnapshot()?.actors.find((item) => item.id === id);
    return actor && !actor.seat && actor.seatAnimation === null
      && Math.hypot(actor.x - x, actor.y - y) <= 0.14 && Math.abs(actor.floor - height) <= 0.07;
  }, { id: client.id, x, y: -z, height }, { timeout: 12_000 });
  return { exit: [x, height, z], released: true, transition };
}

async function drag(page, dx = 115, dy = 16) {
  const box = await canvas(page).boundingBox();
  assert.ok(box);
  const x = box.x + box.width * 0.57;
  const y = box.y + box.height * 0.43;
  await page.mouse.move(x, y);
  await page.mouse.down();
  try {
    await page.mouse.move(x + dx, y + dy, { steps: 8 });
  } finally {
    await page.mouse.up();
  }
}

async function fullscreenAndCamera(client, seat) {
  const { page } = client;
  const full = page.getByTestId("world-toggle-fullscreen");
  assert.equal(await full.isEnabled(), true);
  const initial = await snap(page);
  await full.click();
  await page.waitForFunction(() => Boolean(document.fullscreenElement));
  await renderedSeat(page, client.id, seat);
  await drag(page);
  const yaw = (await snap(page)).camera.yaw;
  assert.ok(Math.abs(yaw - initial.camera.yaw) >= 0.1, "Mouse camera rotation must work while seated.");
  const position = plane(await ownActor(client));
  await canvas(page).focus();
  await page.keyboard.down("w");
  try {
    await pause(450);
  } finally {
    await page.keyboard.up("w");
  }
  const after = plane(await ownActor(client));
  assert.ok(difference(position, after) < 0.03, "WASD must not displace a seated actor.");
  await full.click();
  await page.waitForFunction(() => !document.fullscreenElement);
  await renderedSeat(page, client.id, seat);
  // Restore the original orientation before the next axis-aligned approach fixture.
  await drag(page, -115, -16);
  return { entered: true, exited: true, yawBefore: initial.camera.yaw, yawAfterDrag: yaw, seatedWASDDisplacement: rounded(difference(position, after)) };
}

async function seatedChat(sender, receiver) {
  const text = "Local seated /venue check";
  for (const { page } of [sender, receiver]) {
    if (!(await page.getByTestId("world-chat").isVisible())) await page.getByTestId("world-panel-chat").click();
  }
  await sender.page.getByTestId("world-chat-input").fill(text);
  const [response] = await Promise.all([
    sender.page.waitForResponse((response) => new URL(response.url()).pathname === "/api/venue/world/chat"
      && response.request().method() === "POST"),
    sender.page.getByTestId("world-chat-send").click(),
  ]);
  assert.equal(response.status(), 200);
  const row = receiver.page.locator("[data-world-chat-message]").filter({ hasText: text });
  const bubble = receiver.page.locator("[data-world-chat-bubble]").filter({ hasText: text });
  await row.waitFor();
  assert.equal(await row.getAttribute("data-sender-id"), sender.id);
  await bubble.waitFor({ timeout: 4_500 });
  assert.equal(await bubble.getAttribute("data-sender-id"), sender.id);
  for (const { page } of [sender, receiver]) {
    await page.getByTestId("world-chat-hide").click();
    await canvas(page).focus();
  }
  return { postStatus: 200, receivedRow: true, receivedAvatarBubble: true };
}

async function seatedMusic(browsers, origin, options, clients, browserContext) {
  process.env.KC_SHOWCASE_TEST_ORIGIN = origin;
  const track = await seedActiveShowcase({ newContext: () =>
    browserContext(browsers[0], origin, { width: 1440, height: 960 }, options) }, browserTestBase(origin));
  const waitPlaying = (page) => page.waitForFunction(({ selector, source }) => {
    const audio = document.querySelector(selector);
    return audio?.currentSrc === source && !audio.paused && !audio.seeking && audio.readyState >= 3;
  }, { selector: showcaseAudioSelector, source: track.src }, { timeout: 12_000 });
  const [left, right] = clients.map(({ page }) => page);
  await Promise.all([left, right].map((page) => page.getByRole("heading", { name: track.title, exact: true }).waitFor()));
  await left.getByRole("button", { name: "Join listening", exact: true }).click();
  await waitPlaying(left);
  await pause(1800);
  await right.getByRole("button", { name: "Join listening", exact: true }).click();
  for (let attempt = 0; attempt < 10; attempt += 1) {
    await waitPlaying(right);
    const [first, second] = await Promise.all([left, right].map((page) =>
      page.locator(showcaseAudioSelector).evaluate((audio) => ({
        epochMs: performance.timeOrigin + performance.now(), time: audio.currentTime, source: audio.currentSrc,
      }))));
    const driftMs = Math.abs((first.time - second.time) * 1000 - (first.epochMs - second.epochMs));
    if (first.source === track.src && second.source === track.src && second.time >= 1.2 && driftMs <= 500) {
      return { sameTrack: true, lateClientPositionSeconds: rounded(second.time), driftMs: rounded(driftMs) };
    }
    await pause(300);
  }
  throw new Error("Seated listeners did not align to the same late-join playback.");
}

async function seatPair(clients, seats) {
  const [first, second] = clients;
  const sameSeat = seats[0].seatId === seats[1].seatId;
  await Promise.all(clients.map((client, index) => matchPrompt(client, seats[index].seatId, "available")));
  await Promise.all(clients.map(({ page }) => canvas(page).focus()));
  const data = await Promise.all(clients.map(({ page }) => control(page, "sit")));
  if (sameSeat) {
    const accepted = data.map((response, i) => ownGuest(response, clients[i].id)?.seat?.seatId === seats[0].seatId);
    assert.equal(accepted.filter(Boolean).length, 1);
    const winnerIndex = accepted.findIndex(Boolean);
    const loserIndex = 1 - winnerIndex;
    assert.equal(data[loserIndex].seatRejection, "occupied");
    assert.equal(ownGuest(data[winnerIndex], clients[winnerIndex].id).seat.phase, "sitting");
    return { winner: clients[winnerIndex], loser: clients[loserIndex], rejection: data[loserIndex].seatRejection };
  }
  for (const [index, client] of clients.entries()) {
    const own = ownGuest(data[index], client.id);
    assert.equal(own.seat?.seatId, seats[index].seatId);
    assert.equal(own.seat?.phase, "sitting");
  }
  await Promise.all([
    renderedSeat(first.page, second.id, seats[1]),
    renderedSeat(second.page, first.id, seats[0]),
  ]);
}

async function resumedMovement(client, peer) {
  const before = await ownActor(client);
  await canvas(client.page).focus();
  await client.page.keyboard.down("d");
  try {
    await pause(310);
  } finally {
    await client.page.keyboard.up("d");
  }
  const value = await peer.page.waitForFunction(({ id, x }) => {
    const actor = window.venueRenderSnapshot()?.actors.find((item) => item.id === id);
    return actor && !actor.seat && actor.x > x + 0.28 && actor.x;
  }, { id: client.id, x: before.x });
  return rounded((await value.jsonValue()) - before.x);
}

async function reopen(client, page, origin, manifest, visit) {
  const next = { ...client, page, connectionId: null };
  page.on("request", (request) => {
    if (!endpoint(request)) return;
    const data = request.postDataJSON();
    if (data?.type === "join") next.connectionId = data.connectionId;
  });
  await visit(page, origin, manifest);
  await page.waitForFunction((id) => {
    const state = window.venueRenderSnapshot?.();
    return state?.ready && state.player?.id === id && document.querySelector('[data-world-connection="connected"]');
  }, client.id, { timeout: 30_000 });
  assert.match(next.connectionId, /^[0-9a-f-]{36}$/i);
  return next;
}

async function reconnectAndExpire(client, peer, seat, origin, manifest, visit) {
  const oldPage = client.page;
  const replacement = await client.context.newPage();
  const next = await reopen(client, replacement, origin, manifest, visit);
  assert.notEqual(next.connectionId, client.connectionId);
  await renderedSeat(next.page, next.id, seat);
  await renderedSeat(peer.page, next.id, seat);
  await oldPage.locator('[data-world-connection="replaced"]').waitFor();
  const stale = await post(client, { type: "stand" }, client.connectionId);
  assert.equal(stale.status, 200);
  assert.equal(stale.data.active, false);
  assert.equal(stale.data.seatRejection, "unavailable");
  assert.equal(ownGuest(stale.data, next.id)?.seat?.seatId, seat.seatId);
  await oldPage.close();
  Object.assign(client, next);

  const droppedAt = performance.now();
  await client.context.setOffline(true);
  try {
    await peer.page.waitForFunction((id) =>
      !window.venueRenderSnapshot()?.actors.some((actor) => actor.id === id), client.id, { timeout: 10_000 });
    const released = await post(peer, { type: "sync" });
    assert.equal(released.status, 200);
    assert.ok(!released.data.guests.some((guest) => guest.seat?.seatId === seat.seatId));
  } finally {
    await client.context.setOffline(false);
  }
  const cleanupMs = Math.round(performance.now() - droppedAt);
  await client.page.waitForFunction((id) => {
    const player = window.venueRenderSnapshot()?.player;
    return player?.id === id && player.seat === null && document.querySelector('[data-world-connection="connected"]');
  }, client.id, { timeout: 12_000 });
  return { sameAccountRetainedSeat: true, staleConnectionRejected: true, offlineCleanupMs: cleanupMs, rejoinedStanding: true };
}

async function boundedBarApproach(client, seat) {
  const first = await post(client, { type: "sync" });
  assert.equal(first.status, 200);
  let guest = ownGuest(first.data, client.id);
  assert.ok(first.data.active && guest && !guest.seat);

  const [x, , z] = seat.approachPosition;
  const waypoints = [[guest.x, -14.72], [x, -14.72], [x, -z]];
  for (const [targetX, targetY] of waypoints) {
    for (let step = 0; step < 42; step += 1) {
      const distance = Math.hypot(targetX - guest.x, targetY - guest.y);
      if (distance < 0.004) break;
      const ratio = Math.min(1, 0.36 / distance);
      await pause(145);
      const before = guest;
      const result = await post(client, { type: "sync", pose: {
        x: before.x + (targetX - before.x) * ratio,
        y: before.y + (targetY - before.y) * ratio,
        heading: before.heading, clip: "Idle",
      } });
      assert.equal(result.status, 200);
      guest = ownGuest(result.data, client.id);
      assert.ok(result.data.active && guest && difference(plane(before), plane(guest)) <= 0.42);
    }
    assert.ok(Math.hypot(targetX - guest.x, targetY - guest.y) < 0.045, "Bounded path could not reach the bar waypoint.");
  }
  await client.page.waitForFunction(({ id, x, y }) => {
    const player = window.venueRenderSnapshot()?.player;
    return player?.id === id && Math.hypot(player.x - x, player.y - y) < 0.16;
  }, { id: client.id, x, y: -z }, { timeout: 8_000 });
}

async function mobileClearance(page, viewport) {
  const action = await button(page).boundingBox();
  const movement = await page.getByRole("button", { name: "Move right", exact: true })
    .locator("xpath=ancestor::fieldset").boundingBox();
  assert.ok(action && action.x >= 0 && action.y >= 0 && action.x + action.width <= viewport.width + 1
    && action.y + action.height <= viewport.height + 1, "Seat action must fit within the mobile viewport.");
  assert.ok(movement, "The mobile movement fieldset must remain visible.");
  const overlapX = Math.min(action.x + action.width, movement.x + movement.width) - Math.max(action.x, movement.x);
  const overlapY = Math.min(action.y + action.height, movement.y + movement.height) - Math.max(action.y, movement.y);
  assert.ok(overlapX <= 0 || overlapY <= 0, "Seat action must not overlap the movement fieldset.");
  return { action, movement, verticalGap: rounded(movement.y - action.y - action.height) };
}

export async function mobileTrial({ browsers, client, peer, origin, manifest, options, browserContext, visit, bar, here }) {
  const storageState = await client.context.storageState();
  await client.page.goto("about:blank");
  await pause(5250);
  const viewport = { width: 390, height: 844 };
  const context = await browserContext(browsers[0], origin, viewport, { ...options, mobile: true, storageState });
  try {
    const page = await context.newPage();
    const session = await reopen({ ...client, context }, page, origin, manifest, visit);
    assert.equal(await page.evaluate(() => innerWidth), viewport.width);
    await pause(600);
    const setupName = "interaction-mobile-spawn.png";
    const setup = { name: setupName, sha256: sha(await page.screenshot({ path: join(here, setupName) })) };
    const before = await ownActor(session);
    let touchMove = false;
    await page.getByRole("button", { name: "Move right", exact: true }).tap();
    try {
      await page.waitForFunction(({ id, x, y }) => {
        const guest = window.venueRenderSnapshot().actors.find((actor) => actor.id === id);
        return guest && Math.hypot(guest.x - x, guest.y - y) > 0.1;
      }, { id: session.id, x: before.x, y: before.y }, { timeout: 3_000 });
      touchMove = true;
    } catch (error) {
      if (error.name !== "TimeoutError") throw error;
      console.warn("Mobile touch movement nudge was not observed; running the seat action check independently.");
    }
    await boundedBarApproach(session, bar);
    await matchPrompt(session, bar.seatId, "available");
    const availableClearance = await mobileClearance(page, viewport);
    const entered = await control(page, "sit", "touch");
    assert.equal(ownGuest(entered, session.id)?.seat?.phase, "sitting");
    const pose = await renderedSeat(peer.page, session.id, bar);
    await matchPrompt(session, bar.seatId, "seated");
    const seatedClearance = await mobileClearance(page, viewport);
    const captureName = "interaction-mobile-bar-seated.png";
    const capture = { name: captureName, sha256: sha(await page.screenshot({ path: join(here, captureName) })) };
    const stood = await stand(session, peer, bar, "touch");
    await matchPrompt(session, bar.seatId, "available");
    await control(page, "sit", "touch");
    await renderedSeat(peer.page, session.id, bar);
    await page.getByRole("link", { name: "Leave venue", exact: true }).tap();
    await peer.page.waitForFunction((id) =>
      !window.venueRenderSnapshot()?.actors.some((actor) => actor.id === id), session.id, { timeout: 8_000 });
    const left = await post(peer, { type: "sync" });
    assert.equal(left.status, 200);
    assert.ok(!left.data.guests.some((guest) => guest.seat?.seatId === bar.seatId));
    return { viewport, touchMove, approachSetup: "bounded-room-sync", touchSitAndStand: true, pose, stood, leaveReleased: true, availableClearance, seatedClearance, setup, capture };
  } finally {
    await context.close();
  }
}

export async function verifyMobileSeat({ browsers, clients, origin, manifest, options, browserContext, here, evidence, visit }) {
  const seats = (await (await fetch(origin + manifest.venue.seatAnchors.url)).json()).seats;
  const bar = seats.find(({ seatId }) => seatId === "BarStool2-01");
  assert.ok(bar);
  evidence.mobile = await mobileTrial({
    browsers, client: clients[0], peer: clients[1], origin, manifest, options, browserContext, visit, bar, here,
  });
}

export async function verifySeatScenarios({
  browsers, clients, origin, manifest, options, buffer, measure, browserContext, here, evidence, visit,
}) {
  const art = manifest.venue.seatAnchors;
  assert.ok(art?.url);
  const seats = (await (await fetch(origin + art.url)).json()).seats;
  const lookup = (id) => {
    const seat = seats.find(({ seatId }) => seatId === id);
    assert.ok(seat);
    return seat;
  };
  const sofa = lookup("FrontLoungeRear-05");
  const secondSofa = lookup("FrontLoungeRear-04");
  const bar = lookup("BarStool2-01");
  const result = evidence.interactions = {};

  const far = await post(clients[0], { type: "sit", seatId: sofa.seatId });
  assert.equal(far.status, 200);
  assert.equal(far.data.seatRejection, "too-far");
  result.farSeatRejected = true;

  await Promise.all(clients.map((client) => approach(client, sofa)));
  const [{ winner, loser, rejection }, ...transitions] = await Promise.all([
    seatPair(clients, [sofa, sofa]),
    ...clients.map(({ page }) => observedTransition(page, sofa.seatId, "sitting")),
  ]);
  assert.ok(transitions.every(({ animation }) => animation === "Sit Down"));
  const racePose = await renderedSeat(loser.page, winner.id, sofa);
  await matchPrompt(loser, sofa.seatId, "occupied");
  result.race = { winner: winner.channel, loser: loser.channel, rejection, pose: racePose, transitions };
  console.log("Seat race:", result.race);
  await matchPrompt(winner, sofa.seatId, "seated");
  await canvas(winner.page).focus();
  const blockedExit = await control(winner.page, "stand");
  assert.equal(blockedExit.seatRejection, "blocked");
  assert.equal(ownGuest(blockedExit, winner.id)?.seat?.phase, "seated");
  result.occupiedExitRejected = true;
  await steer(loser.page, "x", sofa.approachPosition[0] + 0.9);
  await loser.page.waitForFunction(({ id, minimum }) =>
    window.venueRenderSnapshot()?.actors.find((actor) => actor.id === id)?.target.x > minimum,
    { id: loser.id, minimum: sofa.exitPosition[0] + 0.66 });
  result.firstStand = await stand(winner, loser, sofa);
  result.standingRemoteDisplacement = await resumedMovement(winner, loser);

  await Promise.all([approach(winner, sofa), approach(loser, secondSofa)]);
  await pause(450);
  const seatedPair = [winner, loser];
  result.placementPerformance = {
    standing: await Promise.all(seatedPair.map(({ page }) => measure(page, 2, buffer))),
  };
  await seatPair(seatedPair, [sofa, secondSofa]);
  await pause(450);
  result.placementPerformance.seated = await Promise.all(seatedPair.map(({ page }) => measure(page, 2, buffer)));
  console.log("Authenticated standing and seated performance samples complete.");
  const couchName = "interaction-desktop-two-seated.png";
  result.couchCapture = {
    name: couchName, sha256: sha(await winner.page.screenshot({ path: join(here, couchName) })),
  };
  result.fullscreenCamera = await fullscreenAndCamera(winner, sofa);
  result.chatWhileSeated = await seatedChat(loser, winner);
  result.musicWhileSeated = await seatedMusic(browsers, origin, options, seatedPair, browserContext);
  await renderedSeat(winner.page, loser.id, secondSofa);
  await renderedSeat(loser.page, winner.id, sofa);

  result.reconnect = await reconnectAndExpire(winner, loser, sofa, origin, manifest, visit);
  result.mobile = await mobileTrial({
    browsers, client: winner, peer: loser, origin, manifest, options, browserContext, visit, bar, here,
  });
}
