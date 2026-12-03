import assert from "node:assert/strict";
import { execFile } from "node:child_process";
import { randomUUID } from "node:crypto";
import { access, mkdir, readFile, writeFile } from "node:fs/promises";
import path from "node:path";
import { setTimeout as wait } from "node:timers/promises";
import { promisify } from "node:util";
import { PGlite } from "@electric-sql/pglite";
import { chromium, request } from "playwright";
import sharp from "sharp";
import {
  browserTestBase,
  requireIsolatedShowcaseOrigin,
  showcaseAudioSelector,
} from "./showcase-browser-fixture.mjs";

const base = browserTestBase(process.argv[2]);
requireIsolatedShowcaseOrigin(base);
const phase = process.argv[3];
const proofPath = process.env.KC_OPERATIONS_REPORT;
const fixturePath = process.env.KC_OPERATIONS_FIXTURE;
const databasePath = process.env.KC_DATABASE_FILE;
const trackFolder = process.env.KC_TRACK_STORAGE_DIR;
assert.ok(proofPath && fixturePath && databasePath && trackFolder);
const isolatedRoot = path.resolve(".data/service-03-d");
for (const target of [proofPath, fixturePath, databasePath, trackFolder]) {
  const relative = path.relative(isolatedRoot, path.resolve(target));
  assert.ok(
    relative && relative.split(path.sep)[0] !== ".." && !path.isAbsolute(relative),
  );
}

const operations = "/api/showcase/operations";
const reservationPath = "/api/showcase/reservations";
const editionsPath = "/api/showcase/editions";
const operatorPath = "/api/showcase/operator";
const sessionPath = "/api/showcase/session";
const bookingPage = "/showcases/reservations";
const managePage = "/showcases/manage";
const voiceSelector = '[data-playback-engine="voice"]';
const reason = "schedule-change";
const figures = path.dirname(proofPath);
const absolute = (route) => new URL(route, base).href;
const audioPath = (id) => `/api/showcase/performances/${id}/audio`;
const coverPath = (id) => `/api/media/track-cover/${id}`;
const rightsPath = (id) => `/api/tracks/${id}/rights-withdrawal`;
const savedPath = "/api/engagement/saved-tracks";
const timestamp = (milliseconds) => new Date(milliseconds).toISOString();
const roles = {
  performer: {
    name: "Fixture Night Signal",
    tracks: [
      { key: "lead", title: "Open Stage Relay", seconds: 72, hz: 220 },
      { key: "withdraw", title: "Folding Horizons", seconds: 18, hz: 262 },
    ],
  },
  staff: {
    name: "Fixture Stage Operator",
    tracks: [
      { key: "followup", title: "First Light Study", seconds: 48, hz: 294 },
      { key: "warmup", title: "Finished Calibration", seconds: 4, hz: 351 },
    ],
  },
  reviewer: {
    name: "Fixture Content Reviewer",
    tracks: [{ key: "fixed", title: "Fixed Time Frequency", seconds: 20, hz: 330 }],
  },
};

function waitUntil(instant) {
  return wait(Math.max(0, Date.parse(instant) - Date.now()));
}

async function context(storageState) {
  return request.newContext({
    baseURL: base.origin,
    extraHTTPHeaders: { Origin: base.origin },
    storageState,
    maxRedirects: 0,
    timeout: 15_000,
  });
}

async function expectStatus(response, status, label) {
  if (response.status() !== status) {
    const body = await response.text().catch(() => "Response body unavailable");
    assert.equal(response.status(), status, `${label}: ${body}`);
  }
  return response;
}

async function read(api, route, status = 200) {
  return (
    await expectStatus(await api.get(absolute(route)), status, `GET ${route}`)
  ).json();
}

async function send(api, route, data, status = 200) {
  return (
    await expectStatus(
      await api.post(absolute(route), { data }),
      status,
      data.action ?? route,
    )
  ).json();
}

function save(target, value) {
  return writeFile(target, `${JSON.stringify(value, null, 2)}\n`);
}

async function stored(target) {
  return JSON.parse(await readFile(target, "utf8"));
}

function tone({ seconds, hz }) {
  const rate = 8_000;
  const samples = rate * seconds;
  const wav = Buffer.alloc(44 + samples * 2);
  wav.write("RIFF");
  wav.writeUInt32LE(wav.length - 8, 4);
  wav.write("WAVEfmt ", 8);
  wav.writeUInt32LE(16, 16);
  wav.writeUInt16LE(1, 20);
  wav.writeUInt16LE(1, 22);
  wav.writeUInt32LE(rate, 24);
  wav.writeUInt32LE(rate * 2, 28);
  wav.writeUInt16LE(2, 32);
  wav.writeUInt16LE(16, 34);
  wav.write("data", 36);
  wav.writeUInt32LE(samples * 2, 40);
  for (let sample = 0; sample < samples; sample++) {
    wav.writeInt16LE(
      Math.round(400 * Math.sin((2 * Math.PI * hz * sample) / rate)),
      44 + sample * 2,
    );
  }
  return wav;
}

async function upload(api, track) {
  return (
    await expectStatus(
      await api.post("/api/tracks", {
        multipart: {
          title: track.title,
          contentType: "human",
          rightsConfirmed: "true",
          file: {
            name: "original-test-tone.wav",
            mimeType: "audio/wav",
            buffer: tone(track),
          },
        },
      }),
      201,
      "Upload synthetic audio",
    )
  ).json();
}

async function uploadCover(api, trackId) {
  const buffer = await sharp({
    create: {
      width: 512,
      height: 512,
      channels: 3,
      background: { r: 86, g: 28, b: 51 },
    },
  })
    .png()
    .toBuffer();
  const response = await api.put(coverPath(trackId), {
    multipart: {
      file: { name: "synthetic-cover.png", mimeType: "image/png", buffer },
      crop: JSON.stringify({ x: 0, y: 0, width: 512, height: 512 }),
      rightsConfirmed: "true",
    },
  });
  assert.ok(
    response.ok(),
    `Upload artwork: ${response.status()} ${await response.text()}`,
  );
}

async function setup() {
  const fixture = {};
  const guest = await context();
  try {
    const identity = await read(guest, "/api/venue/identity");
    assert.equal(identity.mode, "local");
    assert.deepEqual(identity.iceServers, []);
    assert.deepEqual((await read(guest, sessionPath)).schedule, []);
  } finally {
    await guest.dispose();
  }
  for (const [key, metadata] of Object.entries(roles)) {
    const api = await context();
    try {
      const enrollment = await send(api, "/api/auth/sign-up/email", {
        name: metadata.name,
        email: `operation-fixture-${key}@example.test`,
        password: `SyntheticOperation!${randomUUID()}`,
      });
      const profile = await read(api, "/api/profile");
      const tracks = {};
      for (const track of metadata.tracks) {
        tracks[track.key] = (await upload(api, track)).publicId;
      }
      if (key === "performer") await uploadCover(api, tracks.withdraw);
      if (key === "staff") await uploadCover(api, tracks.followup);
      fixture[key] = {
        userId: enrollment.user.id,
        publicId: profile.publicId,
        tracks,
        storage: await api.storageState(),
      };
    } finally {
      await api.dispose();
    }
  }
  await save(fixturePath, fixture);
}

async function changeFixtureRole() {
  assert.equal(process.env.KC_OPERATIONS_OFFLINE, "server-stopped");
  const fixture = await stored(fixturePath);
  for (const [role, account] of [
    ["stage", fixture.staff],
    ["content", fixture.reviewer],
  ]) {
    const result = await promisify(execFile)(
      process.execPath,
      [
        "scripts/manage-showcase-operator.mjs",
        phase,
        account.userId,
        "--snapshot",
        databasePath,
        "--isolated",
        "--server-stopped",
        "--role",
        role,
      ],
      { windowsHide: true, timeout: 30_000 },
    );
    assert.match(result.stdout, /updated and audited/i);
  }
}

async function schedule(api, action, props, status = 201) {
  return send(api, operatorPath, { action, requestId: randomUUID(), ...props }, status);
}

async function makeEdition(api, title, firstStart, slotSeconds, slotCount) {
  const { id } = await schedule(api, "create-edition", {
    title,
    timeZone: "America/New_York",
    startsAt: timestamp(firstStart),
    endsAt: timestamp(firstStart + slotSeconds * slotCount * 1000),
  });
  const slots = [];
  for (let index = 0; index < slotCount; index++) {
    const startsAt = timestamp(firstStart + slotSeconds * index * 1000);
    const endsAt = timestamp(firstStart + slotSeconds * (index + 1) * 1000);
    const slot = await schedule(api, "add-slot", { editionId: id, startsAt, endsAt });
    slots.push({ id: slot.id, startsAt, endsAt });
  }
  await schedule(api, "publish-edition", { editionId: id }, 200);
  return { id, title, slots };
}

function operation(action, target, props = {}) {
  return { action, requestId: randomUUID(), reason, ...target, ...props };
}

function reserve(slotId, trackPublicId) {
  return { action: "reserve", requestId: randomUUID(), slotId, trackPublicId };
}

function move(reservationId, slotId, trackPublicId) {
  return { ...reserve(slotId, trackPublicId), action: "move", reservationId };
}

async function own(api, id) {
  const row = (await read(api, reservationPath)).reservations.find(
    ({ id: value }) => value === id,
  );
  assert.ok(row, `Receipt missing ${id}`);
  return row;
}

async function editPublicSlot(api, editionId, slotId) {
  const { editions } = await read(api, editionsPath);
  return editions
    .find(({ id }) => id === editionId)
    ?.slots.find(({ id }) => id === slotId);
}

async function screenshot(page, filename) {
  await page.evaluate(() => document.fonts.ready);
  await page.screenshot({
    path: path.join(figures, filename),
    animations: "disabled",
    fullPage: true,
  });
}

async function noOverflow(page) {
  assert.equal(await page.evaluate(() => document.documentElement.scrollWidth), 390);
}

function target(page, id) {
  return page.locator(`[data-operation-target="${id}"]`);
}

async function chooseOperation(page, id, label) {
  await target(page, id).getByRole("button", { name: label, exact: true }).click();
  const form = page.getByRole("form", { name: "Confirm operation", exact: true });
  await form.locator("select").first().selectOption(reason);
  return form;
}

async function waitAudio(page, performanceId) {
  await page.waitForFunction(
    ({ selector, expected }) => {
      const audio = document.querySelector(selector);
      return (
        audio instanceof HTMLMediaElement &&
        !audio.paused &&
        audio.readyState >= 2 &&
        audio.currentTime > 0 &&
        audio.getAttribute("data-performance-id") === expected
      );
    },
    { selector: showcaseAudioSelector, expected: performanceId },
    { timeout: 5000 },
  );
}

function audioPosition(page) {
  return page.locator(showcaseAudioSelector).evaluate((audio) => audio.currentTime);
}

async function measurePositionDifference(first, second) {
  const deadline = Date.now() + 4500;
  do {
    const [firstPosition, secondPosition] = await Promise.all([
      audioPosition(first),
      audioPosition(second),
    ]);
    const difference = Math.round(Math.abs(firstPosition - secondPosition) * 1000);
    if (difference <= 500) return difference;
    await wait(100);
  } while (Date.now() < deadline);
  assert.fail("Chrome and Edge were not within 500 ms on the same live performance");
}

async function endedRecordingAndVoice(page) {
  const sample = await page.waitForFunction(
    ({ audioSelector, streamSelector }) => {
      const recording = document.querySelector(audioSelector);
      const receiving = document.querySelector(streamSelector);
      return (
        recording?.paused &&
        !recording.getAttribute("src") &&
        !receiving?.srcObject &&
        Date.now()
      );
    },
    { audioSelector: showcaseAudioSelector, streamSelector: voiceSelector },
    { timeout: 5000 },
  );
  return sample.jsonValue();
}

async function endedMicrophone(page) {
  const sample = await page.waitForFunction(
    () => {
      const tracks = window.kcFixtureMicrophoneTracks;
      return (
        tracks?.length &&
        tracks.every((track) => track.readyState === "ended") &&
        Date.now()
      );
    },
    undefined,
    { timeout: 5000 },
  );
  return sample.jsonValue();
}

async function getCurrentByTitle(api, title) {
  const deadline = Date.now() + 5500;
  do {
    const session = await read(api, sessionPath);
    const active = session.schedule.find(
      (row) => row.status === "live" && row.title === title,
    );
    if (active) return active;
    await wait(150);
  } while (Date.now() < deadline);
  assert.fail(`The server did not make ${title} live by its assigned time`);
}

async function activeControls() {
  const fixture = await stored(fixturePath);
  const previous = await stored(proofPath);
  const staff = await context(fixture.staff.storage);
  const performer = await context(fixture.performer.storage);
  const reviewer = await context(fixture.reviewer.storage);
  const guest = await context();
  const chrome = await chromium.launch({
    channel: "chrome",
    args: ["--use-fake-device-for-media-stream", "--use-fake-ui-for-media-stream"],
  });
  const edge = await chromium.launch({ channel: "msedge" });

  const actorContext = await chrome.newContext({
    baseURL: base.origin,
    storageState: fixture.performer.storage,
  });
  await actorContext.grantPermissions(["microphone"], { origin: base.origin });
  await actorContext.addInitScript(() => {
    const openMedia = navigator.mediaDevices.getUserMedia.bind(navigator.mediaDevices);
    window.kcFixtureMicrophoneTracks = [];
    navigator.mediaDevices.getUserMedia = async (constraints) => {
      const stream = await openMedia(constraints);
      window.kcFixtureMicrophoneTracks.push(...stream.getAudioTracks());
      return stream;
    };
  });

  const staffPage = await chrome.newPage({
    baseURL: base.origin,
    storageState: fixture.staff.storage,
    viewport: { width: 1440, height: 900 },
  });
  const performerPage = await actorContext.newPage();
  const audience = await edge.newPage({
    baseURL: base.origin,
    viewport: { width: 1440, height: 900 },
  });

  try {
    await Promise.all([
      staffPage.goto(managePage),
      performerPage.goto("/venue"),
      audience.goto("/venue"),
    ]);
    await performerPage
      .getByRole("button", { name: "Join listening", exact: true })
      .click();

    await send(
      staff,
      "/api/showcase/queue",
      { trackPublicId: fixture.staff.tracks.warmup },
      201,
    );
    const warmup = await getCurrentByTitle(guest, roles.staff.tracks[1].title);
    await waitUntil(timestamp(Date.parse(warmup.endsAt) + 150));
    const warmupCancelled = await send(
      staff,
      operations,
      operation("cancel-performance", { performanceId: warmup.id }),
      409,
    );

    await send(
      performer,
      "/api/showcase/queue",
      { trackPublicId: fixture.performer.tracks.lead },
      201,
    );
    await send(
      staff,
      "/api/showcase/queue",
      { trackPublicId: fixture.staff.tracks.followup },
      201,
    );
    const live = await getCurrentByTitle(guest, roles.performer.tracks[0].title);
    const schedule = (await read(guest, sessionPath)).schedule;
    const next = schedule.find(({ title }) => title === roles.staff.tracks[0].title);
    assert.ok(next && Date.parse(next.startsAt) >= Date.parse(live.endsAt));
    assert.equal(
      schedule.find(({ id }) => id === previous.fixedBooking.performancePublicId)
        ?.startsAt,
      previous.fixedBooking.startsAt,
    );
    const audioBefore = await guest.get(audioPath(live.id), {
      headers: { Range: "bytes=0-9" },
    });
    assert.equal(audioBefore.status(), 206);
    assert.equal((await audioBefore.body()).length, 10);

    await staffPage.reload();
    const forceForm = await chooseOperation(
      staffPage,
      live.id,
      "Interrupt performance",
    );
    await screenshot(staffPage, "operator-interrupt-desktop-1440.png");
    await performerPage
      .getByRole("button", { name: "Start microphone", exact: true })
      .click();
    await performerPage
      .getByText("Your microphone is live for connected audience members.")
      .waitFor();
    const lateJoinAt = Date.now();
    await audience.getByRole("button", { name: "Join listening", exact: true }).click();
    await waitAudio(audience, live.id);
    const edgeLateJoinMs = Date.now() - lateJoinAt;
    assert.ok(edgeLateJoinMs <= 5000);
    await audience
      .getByText("Artist microphone connected.")
      .waitFor({ timeout: 12_000 });
    await Promise.all([
      waitAudio(performerPage, live.id),
      waitAudio(audience, live.id),
    ]);
    assert.ok(
      await performerPage.evaluate(() =>
        window.kcFixtureMicrophoneTracks.some((track) => track.readyState === "live"),
      ),
    );
    assert.equal(
      await audience
        .locator(voiceSelector)
        .evaluate((audio) => audio.srcObject instanceof MediaStream),
      true,
    );
    const chromeEdgePositionDifferenceMs = await measurePositionDifference(
      performerPage,
      audience,
    );
    await audience.context().setOffline(true);
    await audience
      .locator('[data-player="showcase"][data-connection="reconnecting"]')
      .waitFor();
    const reconnectAt = Date.now();
    await audience.context().setOffline(false);
    await waitAudio(audience, live.id);
    const edgeReconnectMs = Date.now() - reconnectAt;
    assert.ok(edgeReconnectMs <= 5000);
    await audience
      .getByText("Artist microphone connected.")
      .waitFor({ timeout: 12_000 });
    await screenshot(audience, "audience-live-before-interrupt.png");

    const observers = Promise.all([
      endedRecordingAndVoice(audience),
      endedMicrophone(performerPage),
    ]);
    const dispatchedAt = Date.now();
    await submitThroughBrowser(forceForm);
    const responseAt = Date.now();
    const [audienceStoppedAt, microphoneStoppedAt] = await observers;
    const interruption = {
      commandRoundTripMs: responseAt - dispatchedAt,
      audienceStoppedMs: audienceStoppedAt - dispatchedAt,
      microphoneStoppedMs: microphoneStoppedAt - dispatchedAt,
      chromeEdgePositionDifferenceMs,
      edgeLateJoinMs,
      edgeReconnectMs,
    };
    assert.ok(
      interruption.audienceStoppedMs >= 0 && interruption.audienceStoppedMs <= 5000,
    );
    assert.ok(
      interruption.microphoneStoppedMs >= 0 && interruption.microphoneStoppedMs <= 5000,
    );
    await screenshot(audience, "audience-waiting-after-interrupt.png");
    const stopped = await read(guest, sessionPath);
    assert.equal(stopped.track, null);
    assert.equal(
      stopped.schedule.find(({ id }) => id === next.id)?.startsAt,
      next.startsAt,
    );
    assert.equal(
      stopped.schedule.find(
        ({ id }) => id === previous.fixedBooking.performancePublicId,
      )?.startsAt,
      previous.fixedBooking.startsAt,
    );
    assert.equal((await guest.get(audioPath(live.id))).status(), 404);
    await send(
      performer,
      "/api/showcase/live",
      { type: "performer-ready", performanceId: live.id, senderId: randomUUID() },
      404,
    );
    await read(
      guest,
      `/api/showcase/live?performanceId=${live.id}&connectionId=${randomUUID()}`,
      404,
    );
    await save(proofPath, {
      ...previous,
      interrupted: {
        live,
        next,
        ...interruption,
        microphoneEnded: true,
        audienceVoiceReleased: true,
        freshAudioDenied: true,
        broadcastDenied: true,
      },
      completed: {
        publicId: warmup.id,
        endsAt: warmup.endsAt,
        cancellationRejected: warmupCancelled.code,
      },
    });
    console.log(
      `Normal client stopped audio and voice ${interruption.audienceStoppedMs} ms, microphone ${interruption.microphoneStoppedMs} ms from forced termination. Next remains ${next.startsAt}.`,
    );

    await waitUntil(next.startsAt);
    await getCurrentByTitle(guest, roles.staff.tracks[0].title);
    await waitAudio(audience, next.id);
    const staffAsset = fixture.staff.tracks.followup;
    assert.equal((await guest.get(coverPath(staffAsset))).status(), 200);
    const firstRead = await guest.get(audioPath(next.id), {
      headers: { Range: "bytes=0-9" },
    });
    assert.equal(firstRead.status(), 206);
    const block = operation(
      "block-content",
      { trackPublicId: staffAsset },
      { reason: "rights-claim" },
    );
    const blockedStopped = endedRecordingAndVoice(audience);
    const blockedAt = Date.now();
    const blockResult = await send(reviewer, operations, block);
    const blockedStoppedAt = await blockedStopped;
    assert.ok(
      blockedStoppedAt - blockedAt >= 0 && blockedStoppedAt - blockedAt <= 5000,
    );
    assert.equal((await guest.get(audioPath(next.id))).status(), 404);
    assert.equal((await guest.get(coverPath(staffAsset))).status(), 404);
    await send(staff, "/api/showcase/queue", { trackPublicId: staffAsset }, 404);
    await send(reviewer, operations, block);
    const stillFixed = await own(reviewer, previous.fixedBooking.id);
    assert.equal(stillFixed.status, "confirmed");
    assert.equal(stillFixed.startsAt, previous.fixedBooking.startsAt);
    const notAdvanced = await read(guest, sessionPath);
    assert.equal(notAdvanced.track, null);
    assert.equal(
      notAdvanced.schedule[0]?.id,
      previous.fixedBooking.performancePublicId,
    );
    assert.equal(notAdvanced.schedule[0]?.startsAt, previous.fixedBooking.startsAt);

    const auditResponses = await Promise.all([
      read(staff, operations),
      read(reviewer, operations),
    ]);
    const visibleAudits = auditResponses.flatMap(({ audit }) => audit);
    assert.ok(visibleAudits.length >= 4);
    assert.doesNotMatch(
      JSON.stringify(visibleAudits),
      /@example\.test|\b(?:storageKey|signedUrl|token|requestHash)\b/i,
    );
    await staffPage.reload();
    await screenshot(staffPage, "operations-audit-desktop-1440.png");
    await save(proofPath, {
      ...(await stored(proofPath)),
      blocked: {
        trackPublicId: staffAsset,
        performancePublicId: next.id,
        recordedClientStoppedMs: blockedStoppedAt - blockedAt,
        signedInContentScope: true,
        audioAndArtworkDenied: true,
        operationId: blockResult.operationId ?? blockResult.id,
      },
      auditReadCounts: auditResponses.map(({ audit }) => audit.length),
      environment: {
        chrome: chrome.version(),
        edge: edge.version(),
        microphone: "browser fake capture",
      },
    });
  } finally {
    await Promise.all([
      guest.dispose(),
      staff.dispose(),
      reviewer.dispose(),
      performer.dispose(),
      chrome.close(),
      edge.close(),
    ]);
  }
}

async function restartChecks() {
  const fixture = await stored(fixturePath);
  const proof = await stored(proofPath);
  const staff = await context(fixture.staff.storage);
  const performer = await context(fixture.performer.storage);
  const reviewer = await context(fixture.reviewer.storage);
  const guest = await context();
  try {
    const currentFixed = await own(reviewer, proof.fixedBooking.id);
    assert.equal(currentFixed.status, "confirmed");
    assert.equal(currentFixed.startsAt, proof.fixedBooking.startsAt);
    assert.equal(
      currentFixed.performancePublicId,
      proof.fixedBooking.performancePublicId,
    );
    assert.equal(
      (await own(performer, proof.rescheduled.id)).replacementReservationId,
      proof.firstMove.id,
    );
    assert.equal((await own(performer, proof.cancelled.id)).status, "cancelled");
    assert.equal(
      (await own(performer, proof.withdrawal.booking.id)).status,
      "cancelled",
    );
    assert.equal((await guest.get(audioPath(proof.interrupted.live.id))).status(), 404);
    assert.equal(
      (await guest.get(audioPath(proof.blocked.performancePublicId))).status(),
      404,
    );
    assert.equal(
      (await guest.get(coverPath(proof.withdrawal.trackPublicId))).status(),
      404,
    );
    assert.equal(
      (await guest.get(coverPath(proof.blocked.trackPublicId))).status(),
      404,
    );
    const audits = await Promise.all([
      read(staff, operations),
      read(reviewer, operations),
    ]);
    assert.deepEqual(
      audits.map(({ audit }) => audit.length),
      proof.auditReadCounts,
    );
    assert.ok(
      audits[0].audit.some(
        ({ action, targetId }) =>
          action === "interrupt-performance" && targetId === proof.interrupted.live.id,
      ),
    );
    assert.ok(
      audits[0].audit.some(
        ({ action, targetId }) =>
          action === "cancel-edition" && targetId === proof.edition.id,
      ),
    );
    assert.ok(
      audits[1].audit.some(
        ({ action, targetId }) =>
          action === "withdraw-rights" && targetId === proof.withdrawal.trackPublicId,
      ),
    );
    assert.ok(
      audits[1].audit.some(
        ({ action, targetId }) =>
          action === "block-content" && targetId === proof.blocked.trackPublicId,
      ),
    );
    await save(proofPath, {
      ...proof,
      restart: {
        restoredAuditAndStates: true,
        retainedReplacementChain: true,
        rightsStillEnforced: true,
      },
    });
  } finally {
    await Promise.all([
      staff.dispose(),
      performer.dispose(),
      reviewer.dispose(),
      guest.dispose(),
    ]);
  }
}

async function revokedChecks() {
  const fixture = await stored(fixturePath);
  const proof = await stored(proofPath);
  const staff = await context(fixture.staff.storage);
  const reviewer = await context(fixture.reviewer.storage);
  try {
    await read(staff, operations, 403);
    await read(reviewer, operations, 403);
    await send(
      staff,
      operations,
      operation("cancel-performance", {
        performanceId: proof.fixedBooking.performancePublicId,
      }),
      403,
    );
    await send(
      reviewer,
      operations,
      operation(
        "block-content",
        { trackPublicId: fixture.reviewer.tracks.fixed },
        { reason: "rights-claim" },
      ),
      403,
    );
    assert.equal(
      (await read(reviewer, "/api/profile")).publicId,
      fixture.reviewer.publicId,
    );
    const fixed = await own(reviewer, proof.fixedBooking.id);
    assert.equal(fixed.status, "confirmed");
    assert.equal(fixed.startsAt, proof.fixedBooking.startsAt);
    await save(proofPath, {
      ...proof,
      revoked: {
        stageAuditAndCommandsDenied: true,
        contentAuditAndCommandsDenied: true,
        originalSessionsAndBookingRetained: true,
      },
    });
  } finally {
    await Promise.all([staff.dispose(), reviewer.dispose()]);
  }
}

async function stoppedAudit() {
  assert.equal(process.env.KC_OPERATIONS_OFFLINE, "server-stopped");
  const proof = await stored(proofPath);
  const database = new PGlite({
    loadDataDir: new Blob([await readFile(databasePath)]),
  });
  try {
    const { rows: performances } = await database.query(
      `
      SELECT public_id AS id, status, starts_at AS "startsAt", ends_at AS "endsAt", interrupted_at AS "interruptedAt"
      FROM performances WHERE public_id = ANY($1::uuid[]) ORDER BY starts_at
    `,
      [
        [
          proof.completed.publicId,
          proof.interrupted.live.id,
          proof.interrupted.next.id,
          proof.fixedBooking.performancePublicId,
        ],
      ],
    );
    const [complete, interrupted, blocked, fixed] = performances;
    assert.equal(complete.status, "completed");
    assert.equal(complete.endsAt.toISOString(), proof.completed.endsAt);
    assert.equal(interrupted.status, "interrupted");
    assert.ok(
      interrupted.interruptedAt && interrupted.interruptedAt < interrupted.endsAt,
    );
    assert.equal(interrupted.startsAt.toISOString(), proof.interrupted.live.startsAt);
    assert.equal(interrupted.endsAt.toISOString(), proof.interrupted.live.endsAt);
    assert.equal(blocked.status, "interrupted");
    assert.ok(blocked.interruptedAt && blocked.interruptedAt < blocked.endsAt);
    assert.equal(blocked.startsAt.toISOString(), proof.interrupted.next.startsAt);
    assert.equal(blocked.endsAt.toISOString(), proof.interrupted.next.endsAt);
    assert.equal(fixed.status, "scheduled");
    assert.equal(fixed.startsAt.toISOString(), proof.fixedBooking.startsAt);

    const { rows: tracks } = await database.query(
      `
      SELECT public_id AS id, active, rights_confirmed AS "rightsConfirmed", storage_key AS "storageKey"
      FROM tracks WHERE public_id = ANY($1::uuid[])
    `,
      [[proof.withdrawal.trackPublicId, proof.blocked.trackPublicId]],
    );
    assert.equal(tracks.length, 2);
    for (const track of tracks) {
      assert.equal(track.active, false);
      assert.equal(track.rightsConfirmed, false);
      const binary = path.resolve(trackFolder, track.storageKey);
      const relative = path.relative(path.resolve(trackFolder), binary);
      assert.ok(
        relative && relative.split(path.sep)[0] !== ".." && !path.isAbsolute(relative),
      );
      await access(binary);
    }

    const { rows: audit } = await database.query(`
      SELECT action, count(*)::int AS count FROM showcase_control_actions GROUP BY action ORDER BY action
    `);
    for (const action of [
      "cancel-performance",
      "interrupt-performance",
      "cancel-edition",
      "withdraw-rights",
      "block-content",
    ]) {
      assert.equal(
        audit.find((entry) => entry.action === action)?.count,
        action === "cancel-performance" ? 2 : 1,
      );
    }
    await save(proofPath, {
      ...proof,
      snapshot: { performances, keptBothSourceFiles: true, audit },
    });
  } finally {
    await database.close();
  }
}

const phases = {
  setup,
  grant: changeFixtureRole,
  planned: reservationsAndEditionControl,
  live: activeControls,
  restart: restartChecks,
  revoke: changeFixtureRole,
  revoked: revokedChecks,
  audit: stoppedAudit,
};
assert.ok(Object.hasOwn(phases, phase));
await mkdir(figures, { recursive: true });
await phases[phase]();

async function submitThroughBrowser(form) {
  const result = form
    .page()
    .waitForResponse(
      (response) =>
        new URL(response.url()).pathname === operations &&
        response.request().method() === "POST",
    );
  await form.getByRole("button", { name: "Confirm operation", exact: true }).click();
  return (
    await expectStatus(await result, 200, "Operator command from browser")
  ).json();
}

async function reservationsAndEditionControl() {
  const fixture = await stored(fixturePath);
  const staff = await context(fixture.staff.storage);
  const reviewer = await context(fixture.reviewer.storage);
  const performer = await context(fixture.performer.storage);
  const guest = await context();
  const browser = await chromium.launch({ channel: "chrome" });
  const firstStart = Math.ceil((Date.now() + 12 * 60_000) / 1000) * 1000;
  try {
    await read(guest, operations, 401);
    await read(performer, operations, 403);
    const stageConsole = await read(staff, operations);
    const contentConsole = await read(reviewer, operations);
    assert.notDeepEqual(stageConsole.permissions, contentConsole.permissions);
    const nearStart = Math.ceil((Date.now() + 330_000) / 1000) * 1000;
    const cutoffEdition = await makeEdition(
      staff,
      "Booking cutoff rehearsal",
      nearStart,
      65,
      1,
    );
    const cutoffBooking = (
      await send(
        staff,
        reservationPath,
        reserve(cutoffEdition.slots[0].id, fixture.staff.tracks.followup),
        201,
      )
    ).reservation;
    const edition = await makeEdition(
      staff,
      "Operations rehearsal",
      firstStart,
      120,
      4,
    );
    const separate = await makeEdition(
      staff,
      "Rights review rehearsal",
      firstStart + 540_000,
      70,
      1,
    );
    const fixed = await makeEdition(
      staff,
      "Protected follow-up",
      firstStart + 700_000,
      70,
      1,
    );
    const [originalSlot, contestedSlot, replacementSlot, spareSlot] = edition.slots;
    const artistTrack = fixture.performer.tracks.lead;
    const reviewerTrack = fixture.reviewer.tracks.fixed;
    const { reservation: original } = await send(
      performer,
      reservationPath,
      reserve(originalSlot.id, artistTrack),
      201,
    );
    const cancelOriginal = operation("cancel-performance", {
      performanceId: original.performancePublicId,
    });
    await send(reviewer, operations, cancelOriginal, 403);
    await send(performer, operations, cancelOriginal, 403);
    await send(
      staff,
      operations,
      operation(
        "block-content",
        { trackPublicId: artistTrack },
        { reason: "rights-claim" },
      ),
      403,
    );
    const crossOrigin = await staff.post(operations, {
      data: cancelOriginal,
      headers: { Origin: "http://localhost:1" },
    });
    assert.equal(crossOrigin.status(), 403);
    assert.equal((await own(performer, original.id)).status, "confirmed");

    const failed = move(original.id, contestedSlot.id, reviewerTrack);
    const failedResponse = await performer.post(reservationPath, { data: failed });
    assert.ok([404, 409, 422].includes(failedResponse.status()));
    assert.equal((await own(performer, original.id)).status, "confirmed");
    assert.equal(
      (await editPublicSlot(guest, edition.id, originalSlot.id)).occupied,
      true,
    );

    const moveCommand = move(original.id, contestedSlot.id, artistTrack);
    const competingCommand = reserve(contestedSlot.id, reviewerTrack);
    const [moveResponse, competingResponse] = await Promise.all([
      performer.post(reservationPath, { data: moveCommand }),
      reviewer.post(reservationPath, { data: competingCommand }),
    ]);
    const competition = [moveResponse.status(), competingResponse.status()];
    assert.deepEqual(
      [...competition].sort((a, b) => a - b),
      [201, 409],
    );
    let firstMove;
    if (moveResponse.status() === 201) {
      firstMove = (await moveResponse.json()).reservation;
    } else {
      assert.equal((await own(performer, original.id)).status, "confirmed");
      const competingBooking = (await competingResponse.json()).reservation;
      await send(reviewer, reservationPath, {
        action: "cancel",
        reservationId: competingBooking.id,
      });
      firstMove = (await send(performer, reservationPath, moveCommand, 201))
        .reservation;
    }
    const rescheduled = await own(performer, original.id);
    assert.equal(rescheduled.status, "rescheduled");
    assert.equal(rescheduled.performancePublicId, original.performancePublicId);
    assert.equal(rescheduled.replacementReservationId, firstMove.id);
    assert.equal(rescheduled.startsAt, original.startsAt);
    assert.equal(
      (await send(performer, reservationPath, moveCommand)).reservation.id,
      firstMove.id,
    );
    assert.equal(
      (await editPublicSlot(guest, edition.id, originalSlot.id)).occupied,
      false,
    );

    const artistContext = await browser.newContext({
      viewport: { width: 390, height: 844 },
      deviceScaleFactor: 1,
      isMobile: true,
      hasTouch: true,
      timezoneId: "Asia/Seoul",
      baseURL: base.origin,
      storageState: fixture.performer.storage,
    });
    const staffContext = await browser.newContext({
      viewport: { width: 1440, height: 900 },
      baseURL: base.origin,
      storageState: fixture.staff.storage,
    });
    const staffPage = await staffContext.newPage();
    const artistPage = await artistContext.newPage();
    let replacement;
    try {
      await artistPage.goto(bookingPage);
      const oldCard = artistPage.locator(`[data-reservation-id="${firstMove.id}"]`);
      await oldCard
        .getByRole("button", { name: "Change reservation", exact: true })
        .click();
      const replacementForm = artistPage.locator("form").filter({
        has: artistPage.getByRole("button", { name: "Confirm change", exact: true }),
      });
      const editionSelect = replacementForm.locator('select[name="edition"]');
      await editionSelect.selectOption(edition.id);
      await replacementForm
        .locator('select[name="slot"]')
        .selectOption(replacementSlot.id);
      await replacementForm.locator('select[name="track"]').selectOption(artistTrack);
      await screenshot(artistPage, "artist-change-mobile-390.png");
      const moveResult = artistPage.waitForResponse(
        (response) =>
          new URL(response.url()).pathname === reservationPath &&
          response.request().method() === "POST",
      );
      await replacementForm
        .getByRole("button", { name: "Confirm change", exact: true })
        .click();
      replacement = (
        await (
          await expectStatus(await moveResult, 201, "Mobile artist reservation change")
        ).json()
      ).reservation;
      await artistPage
        .locator(
          `[data-reservation-id="${firstMove.id}"][data-booking-status="rescheduled"]`,
        )
        .waitFor();
      await artistPage
        .locator(
          `[data-reservation-id="${replacement.id}"][data-booking-status="confirmed"]`,
        )
        .waitFor();
      await noOverflow(artistPage);
      await screenshot(artistPage, "artist-rescheduled-mobile-390.png");

      const desktopArtist = await browser.newPage({
        viewport: { width: 1440, height: 900 },
        baseURL: base.origin,
        storageState: fixture.performer.storage,
      });
      await desktopArtist.goto(bookingPage);
      await desktopArtist
        .locator(
          `[data-reservation-id="${replacement.id}"][data-booking-status="confirmed"]`,
        )
        .waitFor();
      await screenshot(desktopArtist, "artist-rescheduled-desktop-1440.png");
      await desktopArtist.close();

      await staffPage.goto(managePage);
      const cancelForm = await chooseOperation(
        staffPage,
        replacement.performancePublicId,
        "Cancel performance",
      );
      await screenshot(staffPage, "operator-cancel-performance-desktop-1440.png");
      await submitThroughBrowser(cancelForm);
      const cancelled = await own(performer, replacement.id);
      assert.equal(cancelled.status, "cancelled");
      assert.equal(cancelled.startsAt, replacement.startsAt);
      assert.equal(cancelled.performancePublicId, replacement.performancePublicId);
      assert.equal(
        (await editPublicSlot(guest, edition.id, replacementSlot.id))
          .reservationAvailability,
        "open",
      );

      const formerFirst = (
        await send(performer, reservationPath, reserve(spareSlot.id, artistTrack), 201)
      ).reservation;
      const formerSecond = (
        await send(
          reviewer,
          reservationPath,
          reserve(originalSlot.id, reviewerTrack),
          201,
        )
      ).reservation;
      const stageMobile = await browser.newPage({
        baseURL: base.origin,
        viewport: { width: 390, height: 844 },
        deviceScaleFactor: 1,
        isMobile: true,
        hasTouch: true,
        storageState: fixture.staff.storage,
      });
      await stageMobile.goto(managePage);
      const cancelEditionForm = await chooseOperation(
        stageMobile,
        edition.id,
        "Cancel edition",
      );
      await noOverflow(stageMobile);
      await screenshot(stageMobile, "operator-cancel-edition-mobile-390.png");
      await submitThroughBrowser(cancelEditionForm);
      await stageMobile.close();
      assert.equal((await own(performer, formerFirst.id)).status, "cancelled");
      assert.equal((await own(reviewer, formerSecond.id)).status, "cancelled");
      assert.ok(
        (
          await performer.post(reservationPath, {
            data: reserve(spareSlot.id, artistTrack),
          })
        ).status() >= 400,
      );
      const publicCancelledSlot = await editPublicSlot(guest, edition.id, spareSlot.id);
      assert.notEqual(publicCancelledSlot?.reservationAvailability, "open");
      await save(proofPath, {
        competition,
        rescheduled,
        firstMove,
        replacement,
        cancelled,
        edition: {
          id: edition.id,
          title: edition.title,
          cancelled: [formerFirst.id, formerSecond.id],
        },
        reopenedBeforeCutoff: true,
        rollbackRetainedOriginal: true,
        operatorAndContentRolesSeparated: true,
        foreignOriginRejected: true,
      });
    } finally {
      await Promise.all([artistContext.close(), staffContext.close()]);
    }

    const cutoffSlotId = cutoffEdition.slots[0].id;
    const cutoffSlot = await editPublicSlot(guest, cutoffEdition.id, cutoffSlotId);
    await waitUntil(timestamp(Date.parse(cutoffSlot.reservationClosesAt) + 300));
    const cutoffCancel = operation("cancel-performance", {
      performanceId: cutoffBooking.performancePublicId,
    });
    const afterCutoff = await send(staff, operations, cutoffCancel);
    const cutoffRetry = await send(staff, operations, cutoffCancel);
    assert.equal(cutoffRetry.id, afterCutoff.id);
    assert.equal(cutoffRetry.replayed, true);
    const unavailable = await editPublicSlot(guest, cutoffEdition.id, cutoffSlotId);
    assert.equal(unavailable.occupied, false);
    assert.equal(unavailable.reservationAvailability, "closed");
    assert.equal(
      (
        await send(
          staff,
          reservationPath,
          reserve(cutoffSlotId, fixture.staff.tracks.followup),
          409,
        )
      ).code,
      "booking-closed",
    );

    const withdrawalTrack = fixture.performer.tracks.withdraw;
    const withdrawalTitle = roles.performer.tracks[1].title;
    assert.equal((await guest.get(coverPath(withdrawalTrack))).status(), 200);
    assert.ok(
      (
        await read(
          guest,
          `/api/discovery/tracks?q=${encodeURIComponent(withdrawalTitle)}`,
        )
      ).items.some(({ publicId }) => publicId === withdrawalTrack),
    );
    await expectStatus(
      await reviewer.put(`${savedPath}/${withdrawalTrack}`),
      200,
      "Save public track",
    );
    assert.ok(
      (await read(reviewer, savedPath)).items.some(
        ({ publicId }) => publicId === withdrawalTrack,
      ),
    );

    const { reservation: withdrawalBooking } = await send(
      performer,
      reservationPath,
      reserve(separate.slots[0].id, withdrawalTrack),
      201,
    );
    const rightsRequest = { requestId: randomUUID() };
    await send(reviewer, rightsPath(withdrawalTrack), rightsRequest, 404);
    await send(guest, rightsPath(withdrawalTrack), rightsRequest, 401);
    const studio = await browser.newPage({
      baseURL: base.origin,
      viewport: { width: 390, height: 844 },
      deviceScaleFactor: 1,
      isMobile: true,
      hasTouch: true,
      storageState: fixture.performer.storage,
    });
    try {
      await studio.goto("/tracks");
      const card = studio.getByRole("article", { name: withdrawalTitle, exact: true });
      await card.getByRole("button", { name: "Withdraw rights", exact: true }).click();
      await screenshot(studio, "artist-rights-withdrawal-mobile-390.png");
      const result = studio.waitForResponse(
        (response) =>
          new URL(response.url()).pathname === rightsPath(withdrawalTrack) &&
          response.request().method() === "POST",
      );
      await card
        .getByRole("button", { name: "Confirm rights withdrawal", exact: true })
        .click();
      const response = await expectStatus(
        await result,
        200,
        "Owner rights withdrawal from Studio",
      );
      const replay = await send(
        performer,
        rightsPath(withdrawalTrack),
        response.request().postDataJSON(),
      );
      assert.equal(replay.replayed, true);
      const panel = await read(reviewer, operations);
      assert.ok(
        panel.audit.some(
          ({ id, action, targetId }) =>
            id === replay.id &&
            action === "withdraw-rights" &&
            targetId === withdrawalTrack,
        ),
      );
    } finally {
      await studio.close();
    }
    assert.equal((await own(performer, withdrawalBooking.id)).status, "cancelled");
    assert.ok(
      !(
        await read(
          guest,
          `/api/discovery/tracks?q=${encodeURIComponent(withdrawalTitle)}`,
        )
      ).items.some(({ publicId }) => publicId === withdrawalTrack),
    );
    assert.ok(
      !(
        await read(guest, `/api/discovery/artists/${fixture.performer.publicId}`)
      ).tracks.items.some(({ publicId }) => publicId === withdrawalTrack),
    );
    assert.ok(
      !(await read(reviewer, savedPath)).items.some(
        ({ publicId }) => publicId === withdrawalTrack,
      ),
    );
    assert.equal((await guest.get(coverPath(withdrawalTrack))).status(), 404);
    assert.equal(
      (await performer.get(`/api/tracks/${withdrawalTrack}/audio`)).status(),
      404,
    );
    assert.equal(
      (await guest.get(audioPath(withdrawalBooking.performancePublicId))).status(),
      404,
    );
    assert.ok(
      (
        await performer.post(reservationPath, {
          data: reserve(separate.slots[0].id, withdrawalTrack),
        })
      ).status() >= 400,
    );
    assert.equal(
      (
        await performer.post("/api/showcase/queue", {
          data: { trackPublicId: withdrawalTrack },
        })
      ).status(),
      404,
    );

    const { reservation: fixedBooking } = await send(
      reviewer,
      reservationPath,
      reserve(fixed.slots[0].id, reviewerTrack),
      201,
    );
    await save(proofPath, {
      ...(await stored(proofPath)),
      withdrawal: {
        booking: withdrawalBooking,
        trackPublicId: withdrawalTrack,
        hiddenInSearch: true,
        hiddenInProfile: true,
        hiddenInLibrary: true,
        publicCoverDenied: true,
        newQueueAndReservationDenied: true,
      },
      fixedBooking,
      cutoff: {
        afterClose: unavailable.reservationAvailability,
        cancelledReservationId: cutoffBooking.id,
        replayed: true,
      },
    });
    console.log(
      `Scheduled operation evidence recorded. Frozen follow-up starts ${fixedBooking.startsAt}.`,
    );
  } finally {
    await Promise.all([
      guest.dispose(),
      staff.dispose(),
      reviewer.dispose(),
      performer.dispose(),
      browser.close(),
    ]);
  }
}
