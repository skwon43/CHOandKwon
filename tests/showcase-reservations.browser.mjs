import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { lstat, mkdir, readFile, realpath, rename, writeFile } from "node:fs/promises";
import path from "node:path";
import { setTimeout as wait } from "node:timers/promises";
import { PGlite } from "@electric-sql/pglite";
import { chromium, request } from "playwright";
import {
  assertIdleAudio,
  browserTestBase,
  requireIsolatedShowcaseOrigin,
  showcaseAudioSelector,
} from "./showcase-browser-fixture.mjs";

const base = browserTestBase(process.argv[2]);
requireIsolatedShowcaseOrigin(base);
const phase = process.argv[3];
const proofPath = process.env.KC_RESERVATION_REPORT;
const fixturePath = process.env.KC_RESERVATION_FIXTURE;
const databasePath = process.env.KC_DATABASE_FILE;
assert.ok(proofPath && fixturePath && databasePath);
const directory = path.dirname(proofPath);
const isolatedRoot = path.resolve(".data/service-03-c");
for (const target of [proofPath, fixturePath, databasePath]) {
  assert.ok(
    path.relative(isolatedRoot, path.resolve(target)).split(path.sep)[0] !== "..",
  );
}

const reservationPath = "/api/showcase/reservations";
const editionsPath = "/api/showcase/editions";
const operatorPath = "/api/showcase/operator";
const sessionPath = "/api/showcase/session";
const bookingPage = "/showcases/reservations";
const miniPlayer = '[data-player="showcase"]';
const roles = {
  first: {
    title: "Late Night Frequency",
    artist: "Night Signal",
    seconds: 34,
    hz: 220,
  },
  second: { title: "Dawn Signal", artist: "Echo Relay", seconds: 18, hz: 330 },
  operator: { title: "Open Stage Intro", artist: "Signal Host", seconds: 12, hz: 420 },
};

const url = (route) => new URL(route, base).href;
const audioPath = (id) => `/api/showcase/performances/${id}/audio`;
const stamp = (ms) => new Date(ms).toISOString();

async function context(storageState) {
  return request.newContext({
    baseURL: base.origin,
    extraHTTPHeaders: { Origin: base.origin },
    storageState,
    maxRedirects: 0,
    timeout: 15_000,
  });
}

async function checked(response, status, label) {
  assert.equal(response.status(), status, `${label}: ${await response.text()}`);
  return response.json();
}

async function read(api, route) {
  return checked(await api.get(url(route)), 200, `GET ${route}`);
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
    const value = 400 * Math.sin((2 * Math.PI * hz * sample) / rate);
    wav.writeInt16LE(Math.round(value), 44 + sample * 2);
  }
  return wav;
}

async function setup() {
  const fixture = {};
  const guest = await context();
  try {
    const identity = await read(guest, "/api/venue/identity");
    assert.equal(identity.mode, "local");
    assert.deepEqual(identity.iceServers, []);
    assert.deepEqual((await read(guest, editionsPath)).editions, []);
    assert.deepEqual((await read(guest, sessionPath)).schedule, []);
  } finally {
    await guest.dispose();
  }

  for (const [key, metadata] of Object.entries(roles)) {
    const api = await context();
    try {
      const enrollment = await checked(
        await api.post("/api/auth/sign-up/email", {
          data: {
            name: metadata.artist,
            email: `scheduled-fixture-${key}@example.test`,
            password: `SyntheticScheduled!${randomUUID()}`,
          },
        }),
        200,
        `Register ${key}`,
      );
      const upload = await checked(
        await api.post("/api/tracks", {
          multipart: {
            title: metadata.title,
            contentType: "human",
            rightsConfirmed: "true",
            file: {
              name: "original-test-tone.wav",
              mimeType: "audio/wav",
              buffer: tone(metadata),
            },
          },
        }),
        201,
        `Upload ${key}`,
      );
      fixture[key] = {
        userId: enrollment.user.id,
        trackId: upload.publicId,
        storage: await api.storageState(),
      };
    } finally {
      await api.dispose();
    }
  }
  await save(fixturePath, fixture);
}

async function grantFixtureOperator() {
  assert.equal(process.env.KC_RESERVATION_OFFLINE, "server-stopped");
  const { operator } = await stored(fixturePath);
  const snapshot = path.resolve(databasePath);
  assert.equal(await realpath(snapshot), snapshot);
  const file = await lstat(snapshot);
  assert.ok(file.isFile() && file.nlink === 1 && snapshot.endsWith(".tar.gz"));
  const original = await readFile(snapshot);
  const database = new PGlite({ loadDataDir: new Blob([original]) });
  try {
    await database.transaction(async (tx) => {
      await tx.query("SELECT id FROM showcases WHERE id = 'community' FOR UPDATE");
      await tx.query("INSERT INTO showcase_operators (user_id) VALUES ($1)", [
        operator.userId,
      ]);
      await tx.query(
        "INSERT INTO showcase_operation_audit (id, action, subject_user_id) VALUES ($1, 'grant-operator', $2)",
        [randomUUID(), operator.userId],
      );
    });
    const staging = `${snapshot}.${randomUUID()}.tmp`;
    await writeFile(
      staging,
      Buffer.from(await (await database.dumpDataDir("gzip")).arrayBuffer()),
      { flag: "wx" },
    );
    assert.ok((await readFile(snapshot)).equals(original));
    await rename(staging, snapshot);
  } finally {
    await database.close();
  }
}

async function command(operator, action, fields, expected = 201) {
  return checked(
    await operator.post(operatorPath, {
      data: { action, requestId: randomUUID(), ...fields },
    }),
    expected,
    action,
  );
}

async function createEdition(operator, startsAt, endsAt) {
  return command(operator, "create-edition", {
    title: "First Stage Night Sessions",
    description: "Two recorded performances sharing the community stage.",
    timeZone: "America/New_York",
    startsAt: stamp(startsAt),
    endsAt: stamp(endsAt),
  });
}

async function addSlot(operator, editionId, start, seconds, options = {}) {
  return command(operator, "add-slot", {
    editionId,
    startsAt: stamp(start),
    endsAt: stamp(start + seconds * 1000),
    ...options,
  });
}

function reserve(slotId, trackPublicId, requestId = randomUUID()) {
  return { action: "reserve", slotId, trackPublicId, requestId };
}

function book(api, data, headers) {
  return api.post(reservationPath, { data, headers });
}

async function reject(api, data, status, code) {
  const result = await checked(await book(api, data), status, data.action);
  assert.equal(result.code, code);
}

function cancellation(reservationId) {
  return { action: "cancel", reservationId };
}

async function cancel(api, id) {
  const body = await checked(await book(api, cancellation(id)), 200, "Cancel");
  assert.equal(body.reservation.id, id);
  assert.equal(body.reservation.status, "cancelled");
  return body;
}

async function screenshot(page, filename) {
  await page.evaluate(() => document.fonts.ready);
  await page.screenshot({
    path: path.join(directory, filename),
    animations: "disabled",
    fullPage: true,
  });
}

async function finishForm(
  page,
  fixture,
  slotId,
  imageName,
  simulateResponseLoss = false,
) {
  await page.goto(url(`${bookingPage}?slot=${slotId}`));
  await page.getByRole("heading", { name: "Free performance reservations" }).waitFor();
  const slotControl = page.locator('select[name="slot"]');
  const trackControl = page.locator('select[name="track"]');
  await slotControl.selectOption(slotId);
  await trackControl.selectOption(fixture.trackId);
  let committed = null;
  const route = url(reservationPath);
  if (simulateResponseLoss) {
    await page.route(route, async (requestRoute) => {
      if (requestRoute.request().method() !== "POST") return requestRoute.continue();
      const response = await requestRoute.fetch();
      committed = await checked(
        response,
        201,
        "The server completed the lost response",
      );
      await requestRoute.abort("connectionfailed");
    });
  }
  await page.getByRole("button", { name: "Reserve for free", exact: true }).click();
  if (simulateResponseLoss) {
    const retry = page.getByRole("button", { name: "Retry reservation", exact: true });
    await retry.waitFor();
    assert.ok(committed);
    await page.unroute(route);
    await page.reload();
    await retry.click();
    await page
      .getByText("The original reservation was found.", { exact: true })
      .waitFor();
  } else {
    await page.getByText("Reservation confirmed.", { exact: true }).waitFor();
  }
  const confirmed = (await read(page.request, reservationPath)).reservations.filter(
    (item) => item.slotId === slotId && item.status === "confirmed",
  );
  assert.equal(confirmed.length, 1);
  const [result] = confirmed;
  if (committed) assert.equal(result.id, committed.reservation.id);
  const row = page.locator(`[data-reservation-id="${result.id}"]`);
  assert.equal(await row.getAttribute("data-booking-status"), "confirmed");
  const localOffset = await page.evaluate(
    (value) =>
      new Intl.DateTimeFormat("en", { timeZoneName: "shortOffset" })
        .formatToParts(new Date(value))
        .find(({ type }) => type === "timeZoneName")?.value,
    result.startsAt,
  );
  assert.ok(localOffset);
  assert.equal(
    await row
      .locator(`time[datetime="${result.startsAt}"]`)
      .first()
      .getAttribute("datetime"),
    result.startsAt,
  );
  await row
    .locator(`time[datetime="${result.startsAt}"]`)
    .filter({ hasText: localOffset })
    .first()
    .waitFor();
  if (imageName) await screenshot(page, imageName);
  return result;
}

async function competition(first, second, args) {
  const responses = await Promise.all([book(first, args[0]), book(second, args[1])]);
  assert.deepEqual(responses.map((answer) => answer.status()).sort(), [201, 409]);
  return Promise.all(
    responses.map(async (answer) => ({
      status: answer.status(),
      ...(await answer.json()),
    })),
  );
}

async function bookPerformances() {
  const fixture = await stored(fixturePath);
  const guest = await context();
  const first = await context(fixture.first.storage);
  const second = await context(fixture.second.storage);
  const operator = await context(fixture.operator.storage);
  const chrome = await chromium.launch({ channel: "chrome" });
  try {
    assert.equal((await guest.get(reservationPath)).status(), 401);
    const guestPage = await chrome.newPage();
    const returnTo = `${bookingPage}?slot=${randomUUID()}`;
    await guestPage.goto(url(returnTo));
    assert.equal(new URL(guestPage.url()).pathname, "/auth");
    assert.equal(new URL(guestPage.url()).searchParams.get("returnTo"), returnTo);
    await guestPage.close();

    const firstStart = Math.ceil((Date.now() + 355_000) / 1000) * 1000;
    const secondStart = firstStart + 52_000;
    const { id: editionId } = await createEdition(
      operator,
      firstStart,
      firstStart + 235_000,
    );
    const { id: firstSlot } = await addSlot(operator, editionId, firstStart, 47, {
      turnoverSeconds: 5,
    });
    const { id: secondSlot } = await addSlot(operator, editionId, secondStart, 28);
    const { id: contestedSlot } = await addSlot(
      operator,
      editionId,
      firstStart + 90_000,
      40,
    );
    const { id: accountSlotA } = await addSlot(
      operator,
      editionId,
      firstStart + 135_000,
      25,
    );
    const { id: accountSlotB } = await addSlot(
      operator,
      editionId,
      firstStart + 175_000,
      25,
    );

    const firstDraft = reserve(firstSlot, fixture.first.trackId);
    await reject(first, firstDraft, 404, "slot-unavailable");
    await command(operator, "publish-edition", { editionId }, 200);
    await reject(guest, firstDraft, 401, "unauthorized");
    assert.equal(
      (await book(first, firstDraft, { Origin: "https://example.test" })).status(),
      403,
    );
    await reject(
      first,
      reserve(firstSlot, fixture.second.trackId),
      422,
      "track-unavailable",
    );
    await reject(
      first,
      reserve(accountSlotA, fixture.first.trackId),
      422,
      "track-too-long",
    );

    const raceInputs = [
      reserve(contestedSlot, fixture.first.trackId),
      reserve(contestedSlot, fixture.second.trackId),
    ];
    const sameSlot = await competition(first, second, raceInputs);
    const winner = sameSlot.findIndex(({ status }) => status === 201);
    const loser = 1 - winner;
    const sameSlotBooking = sameSlot[winner].reservation;
    assert.equal(sameSlot[loser].code, "slot-occupied");
    await reject(
      [first, second][loser],
      cancellation(sameSlotBooking.id),
      404,
      "not-found",
    );
    assert.ok(
      !(await read([first, second][loser], reservationPath)).reservations.some(
        ({ id }) => id === sameSlotBooking.id,
      ),
    );
    const repeated = await checked(
      await book([first, second][winner], raceInputs[winner]),
      200,
      "Replay committed request",
    );
    assert.equal(repeated.replayed, true);
    assert.equal(repeated.reservation.id, sameSlotBooking.id);
    await reject(
      [first, second][winner],
      { ...raceInputs[winner], slotId: firstSlot },
      409,
      "request-conflict",
    );
    const cancelledResult = await cancel([first, second][winner], sameSlotBooking.id);
    assert.equal(
      (await cancel([first, second][winner], sameSlotBooking.id)).reservation
        .cancelledAt,
      cancelledResult.reservation.cancelledAt,
    );
    const cancelledReplay = await checked(
      await book([first, second][winner], raceInputs[winner]),
      200,
      "Replay cancelled request",
    );
    assert.equal(cancelledReplay.reservation.id, sameSlotBooking.id);
    assert.equal(cancelledReplay.reservation.status, "cancelled");
    assert.equal(cancelledReplay.replayed, true);
    const publication = (await read(guest, editionsPath)).editions.find(
      ({ id }) => id === editionId,
    );
    assert.equal(
      publication.slots.find(({ id }) => id === contestedSlot).reservationAvailability,
      "open",
    );

    const sameAccount = await competition(operator, operator, [
      reserve(accountSlotA, fixture.operator.trackId),
      reserve(accountSlotB, fixture.operator.trackId),
    ]);
    assert.equal(
      sameAccount.find(({ status }) => status === 409).code,
      "active-request",
    );
    const operatorBooking = sameAccount.find(
      ({ status }) => status === 201,
    ).reservation;
    await cancel(operator, operatorBooking.id);

    const desktop = await chrome.newContext({
      viewport: { width: 1440, height: 900 },
      timezoneId: "America/New_York",
      storageState: fixture.first.storage,
    });
    const mobile = await chrome.newContext({
      viewport: { width: 390, height: 844 },
      deviceScaleFactor: 1,
      isMobile: true,
      hasTouch: true,
      timezoneId: "Asia/Seoul",
      storageState: fixture.second.storage,
    });
    let primary;
    let followup;
    const firstPage = await desktop.newPage();
    const secondPage = await mobile.newPage();
    try {
      primary = await finishForm(
        firstPage,
        fixture.first,
        firstSlot,
        "reservation-desktop-1440.png",
        true,
      );
      const mobileDraft = await finishForm(secondPage, fixture.second, contestedSlot);
      const mobileRow = secondPage.locator(`[data-reservation-id="${mobileDraft.id}"]`);
      await mobileRow
        .getByRole("button", { name: "Cancel reservation", exact: true })
        .click();
      await mobileRow
        .getByRole("button", { name: "Confirm cancellation", exact: true })
        .click();
      await secondPage
        .locator(
          `[data-reservation-id="${mobileDraft.id}"][data-booking-status="cancelled"]`,
        )
        .waitFor();
      followup = await finishForm(
        secondPage,
        fixture.second,
        secondSlot,
        "reservation-mobile-390.png",
      );
      assert.equal(
        await secondPage.evaluate(() => document.documentElement.scrollWidth),
        390,
      );
      await firstPage.reload();
      await firstPage
        .locator(
          `[data-reservation-id="${primary.id}"][data-booking-status="confirmed"]`,
        )
        .waitFor();
    } catch (error) {
      await Promise.allSettled([
        screenshot(firstPage, "desktop-booking-diagnostic.png"),
        screenshot(secondPage, "mobile-booking-diagnostic.png"),
      ]);
      console.error(
        await firstPage
          .locator("main")
          .ariaSnapshot({ timeout: 2000 })
          .catch(() => "No desktop main region"),
      );
      throw error;
    } finally {
      await Promise.all([desktop.close(), mobile.close()]);
    }

    assert.equal(primary.startsAt, stamp(firstStart));
    assert.equal(followup.startsAt, stamp(secondStart));
    assert.equal(primary.endsAt, stamp(firstStart + roles.first.seconds * 1000));
    assert.equal(followup.endsAt, stamp(secondStart + roles.second.seconds * 1000));
    const withdrawal = await command(operator, "withdraw-edition", { editionId }, 409);
    const busy = (await read(guest, editionsPath)).editions.find(
      ({ id }) => id === editionId,
    );
    for (const id of [firstSlot, secondSlot]) {
      const publicSlot = busy.slots.find((slot) => slot.id === id);
      assert.equal(publicSlot.reservationAvailability, "occupied");
      for (const privateKey of [
        "userId",
        "trackId",
        "reservationId",
        "performanceId",
        "email",
      ]) {
        assert.ok(!Object.hasOwn(publicSlot, privateKey));
      }
    }
    assert.equal(
      (await guest.get(audioPath(primary.performancePublicId))).status(),
      404,
    );

    const queue = (api, trackPublicId) =>
      api.post("/api/showcase/queue", {
        data: { trackPublicId, requestId: randomUUID() },
      });
    assert.equal((await queue(first, fixture.first.trackId)).status(), 409);
    assert.equal((await queue(operator, fixture.operator.trackId)).status(), 201);
    const immediate = await read(guest, sessionPath);
    assert.equal(immediate.track.title, roles.operator.title);
    assert.deepEqual(
      immediate.schedule.slice(1).map(({ id }) => id),
      [primary.performancePublicId, followup.performancePublicId],
    );
    assert.ok(Date.parse(immediate.schedule[0].endsAt) < firstStart);

    await save(proofPath, {
      fixture:
        "Loopback PGlite with original generated WAV fixture tones and no real credentials.",
      reservationChrome: chrome.version(),
      editionId,
      primary,
      followup,
      openStage: immediate.schedule[0],
      simultaneousDifferentAccounts: sameSlot.map(({ status, code }) => ({
        status,
        code,
      })),
      simultaneousSameAccount: sameAccount.map(({ status, code }) => ({
        status,
        code,
      })),
      idempotency: {
        sameOriginalId: true,
        browserRecoveredDroppedResponseAfterReload: true,
        differentInputRejected: true,
        cancelledRequestCannotRebook: true,
      },
      cancellation: {
        repeatedUsesOriginalTimestamp: true,
        reopenedBeforeDeadline: true,
        mobileConfirmed: true,
      },
      security: {
        guestMutation401: true,
        foreignSlotReservation404: true,
        origin403: true,
        foreignTrack422: true,
        futureAudio404: true,
      },
      activeEditionWithdrawalCode: withdrawal.code,
      mobile: { width: 390, horizontalOverflow: false, timeZone: "Asia/Seoul" },
    });
    console.log(
      `Booked UTC ${primary.startsAt} and ${followup.startsAt}; returning after the isolated server restart.`,
    );
  } finally {
    await chrome.close();
    await Promise.all([
      guest.dispose(),
      first.dispose(),
      second.dispose(),
      operator.dispose(),
    ]);
  }
}

async function waitUntil(iso, offset = 0) {
  const ms = Date.parse(iso) - Date.now() + offset;
  if (ms > 0) await wait(ms);
}

async function waitAudio(page, performanceId, timeout = 6_000) {
  await page.waitForFunction(
    ({ selector, source }) => {
      const audio = document.querySelector(selector);
      return (
        audio instanceof HTMLAudioElement &&
        audio.currentSrc === source &&
        audio.currentTime > 0.03 &&
        !audio.paused
      );
    },
    { selector: showcaseAudioSelector, source: url(audioPath(performanceId)) },
    { polling: 120, timeout },
  );
}

function samples(page) {
  return page.locator(showcaseAudioSelector).evaluate((audio) => ({
    id: audio.getAttribute("data-performance-id"),
    source: new URL(audio.currentSrc || location.href).pathname,
    atMs: Date.now(),
    position: audio.currentTime,
    paused: audio.paused,
  }));
}

function join(page) {
  return page
    .locator(miniPlayer)
    .getByRole("button", { name: "Join listening", exact: true });
}

async function waitForGap(page) {
  await page
    .locator(`${miniPlayer}[data-connection="connected"]`)
    .getByRole("status", { name: "Playback status" })
    .filter({ hasText: /^Waiting for the next performance\.$/ })
    .waitFor({ timeout: 6500 });
  assert.equal(await page.locator(showcaseAudioSelector).getAttribute("src"), null);
}

async function playback() {
  const proof = await stored(proofPath);
  const fixture = await stored(fixturePath);
  const first = await context(fixture.first.storage);
  const second = await context(fixture.second.storage);
  const { primary, followup } = proof;
  const chrome = await chromium.launch({ channel: "chrome" });
  const edge = await chromium.launch({ channel: "msedge" });
  try {
    const home = await chrome.newPage({
      baseURL: base.origin,
      viewport: { width: 1440, height: 900 },
    });
    const venue = await edge.newPage({
      baseURL: base.origin,
      viewport: { width: 1440, height: 900 },
    });
    const previous = (await read(first, reservationPath)).reservations.find(
      ({ id }) => id === primary.id,
    );
    assert.deepEqual(
      previous,
      primary,
      "Confirmed receipt survives server restart unchanged",
    );
    assert.ok(
      Date.parse(primary.startsAt) - Date.now() > 8000,
      "Browser plan must restart before the scheduled start",
    );
    await waitUntil(proof.openStage.endsAt, 500);
    await home.goto(url("/"));
    await assertIdleAudio(home);
    await join(home).click();
    await waitForGap(home);
    const preShow = await read(home.request, sessionPath);
    assert.equal(preShow.track, null);
    assert.deepEqual(
      preShow.schedule.map(({ id }) => id),
      [primary.performancePublicId, followup.performancePublicId],
    );
    assert.equal(
      (await home.request.get(audioPath(primary.performancePublicId))).status(),
      404,
    );
    await save(proofPath, {
      ...proof,
      restartReceiptUnchanged: true,
      waitingBeforeStart: true,
    });
    console.log(
      `Listener opted in before ${primary.startsAt}; waiting on the actual UTC schedule.`,
    );

    await waitUntil(primary.startsAt, -2400);
    await waitAudio(home, primary.performancePublicId, 8000);
    const firstPlayback = await samples(home);
    const firstSession = await read(home.request, sessionPath);
    assert.equal(firstPlayback.id, primary.performancePublicId);
    assert.equal(firstSession.track.id, primary.performancePublicId);
    assert.equal(firstSession.startedAtMs, Date.parse(primary.startsAt));
    assert.ok(firstPlayback.atMs - firstSession.startedAtMs <= 5000);
    assert.equal(
      (await home.request.get(audioPath(followup.performancePublicId))).status(),
      404,
    );
    await reject(first, cancellation(primary.id), 409, "already-started");
    await screenshot(home, "scheduled-first-playing-desktop.png");

    await venue.goto(url("/venue"));
    const venueOptInAt = Date.now();
    await join(venue).click();
    await waitAudio(venue, primary.performancePublicId);
    const [homePosition, venuePosition] = await Promise.all([
      samples(home),
      samples(venue),
    ]);
    const lateJoinMs = venuePosition.atMs - venueOptInAt;
    const differenceMs = Math.round(
      Math.abs(homePosition.position - venuePosition.position) * 1000,
    );
    assert.ok(lateJoinMs <= 5000, `Late join ${lateJoinMs} ms`);
    assert.ok(differenceMs <= 500, `Chrome and Edge difference ${differenceMs} ms`);
    assert.equal(venuePosition.source, firstPlayback.source);
    await screenshot(venue, "scheduled-first-venue-edge.png");

    await venue.context().setOffline(true);
    await venue
      .locator(`${miniPlayer}[data-connection="reconnecting"]`)
      .waitFor({ timeout: 7000 });
    const restoredAt = Date.now();
    await venue.context().setOffline(false);
    await venue
      .locator(`${miniPlayer}[data-connection="connected"]`)
      .waitFor({ timeout: 5000 });
    await waitAudio(venue, primary.performancePublicId, 5000);
    const reconnected = await samples(venue);
    assert.ok(reconnected.atMs - restoredAt <= 5000);

    await waitUntil(primary.endsAt, 900);
    await waitForGap(home);
    const gap = await read(home.request, sessionPath);
    assert.equal(gap.track, null);
    assert.equal(gap.schedule[0].id, followup.performancePublicId);
    assert.equal(gap.schedule[0].status, "scheduled");
    assert.equal(gap.schedule[0].startsAt, followup.startsAt);
    assert.equal(
      (await home.request.get(audioPath(primary.performancePublicId))).status(),
      404,
    );
    await screenshot(home, "waiting-between-reservations.png");

    await waitUntil(followup.startsAt, -2000);
    await waitAudio(home, followup.performancePublicId, 8000);
    const secondPlayback = await samples(home);
    const secondSession = await read(home.request, sessionPath);
    assert.equal(secondPlayback.id, followup.performancePublicId);
    assert.equal(secondSession.startedAtMs, Date.parse(followup.startsAt));
    assert.ok(secondPlayback.atMs - secondSession.startedAtMs <= 5000);
    await screenshot(home, "scheduled-second-playing-desktop.png");

    await waitUntil(followup.endsAt, 900);
    await waitForGap(home);
    const finished = await read(home.request, sessionPath);
    assert.equal(finished.track, null);
    assert.equal(
      (await home.request.get(audioPath(followup.performancePublicId))).status(),
      404,
    );
    assert.equal(
      (await read(second, reservationPath)).reservations.find(
        ({ id }) => id === followup.id,
      ).status,
      "completed",
    );
    const completedProof = {
      ...proof,
      restartReceiptUnchanged: true,
      listeningWithoutPerformer: true,
      waitingBeforeStart: true,
      playback: {
        chrome: chrome.version(),
        edge: edge.version(),
        first: {
          ...firstPlayback,
          serverStart: primary.startsAt,
          startedAfterMs: firstPlayback.atMs - firstSession.startedAtMs,
        },
        edgeMidEntry: { ...venuePosition, differenceMs, lateJoinMs },
        edgeNetworkRecoveryMs: reconnected.atMs - restoredAt,
        gap: { atMs: gap.serverTimeMs, nextStartsAt: followup.startsAt, noAudio: true },
        second: {
          ...secondPlayback,
          serverStart: followup.startsAt,
          startedAfterMs: secondPlayback.atMs - secondSession.startedAtMs,
        },
        completedAtMs: finished.serverTimeMs,
        cancellationAfterStartRejected: true,
      },
    };
    await save(proofPath, completedProof);
    const {
      first: firstTiming,
      edgeMidEntry,
      edgeNetworkRecoveryMs,
      second: secondTiming,
    } = completedProof.playback;
    console.log(
      `Measured start ${firstTiming.startedAfterMs} ms, Edge late join ${edgeMidEntry.lateJoinMs} ms and difference ${edgeMidEntry.differenceMs} ms, reconnect ${edgeNetworkRecoveryMs} ms, next start ${secondTiming.startedAfterMs} ms.`,
    );

    assert.equal(
      (await first.delete(`/api/tracks/${fixture.first.trackId}`)).status(),
      204,
    );
    const retained = (await read(first, reservationPath)).reservations.find(
      ({ id }) => id === primary.id,
    );
    assert.equal(retained.status, "completed");
    assert.equal(retained.performancePublicId, primary.performancePublicId);
    assert.equal(retained.startsAt, primary.startsAt);
    assert.equal(retained.endsAt, primary.endsAt);
    assert.equal(retained.trackPublicId, null);
    assert.equal(retained.trackTitle, null);
    await save(proofPath, { ...completedProof, retainedAfterTrackDelete: retained });
  } finally {
    await Promise.all([
      chrome.close(),
      edge.close(),
      first.dispose(),
      second.dispose(),
    ]);
  }
}

async function audit() {
  assert.equal(process.env.KC_RESERVATION_OFFLINE, "server-stopped");
  const proof = await stored(proofPath);
  const database = new PGlite({
    loadDataDir: new Blob([await readFile(databasePath)]),
  });
  try {
    const { rows } = await database.query(
      `SELECT reservation.public_id AS "reservationId", reservation.status AS "reservationState",
              performance.public_id AS "performanceId", performance.status AS "performanceState",
              reservation.starts_at AS "reservationStartsAt", reservation.ends_at AS "reservationEndsAt",
              performance.starts_at AS "performanceStartsAt", performance.ends_at AS "performanceEndsAt",
              reservation.track_id IS NULL AS "reservationTrackRemoved",
              performance.track_id IS NULL AS "performanceTrackRemoved"
         FROM performance_reservations reservation
         JOIN performances performance ON performance.id = reservation.performance_id
        WHERE reservation.public_id IN ($1, $2)
        ORDER BY reservation.starts_at`,
      [proof.primary.id, proof.followup.id],
    );
    assert.equal(rows.length, 2);
    for (const [index, expected] of [proof.primary, proof.followup].entries()) {
      const row = rows[index];
      assert.equal(row.reservationId, expected.id);
      assert.equal(row.performanceId, expected.performancePublicId);
      assert.equal(row.performanceState, "completed");
      assert.equal(row.reservationState, "confirmed");
      assert.equal(new Date(row.reservationStartsAt).toISOString(), expected.startsAt);
      assert.equal(new Date(row.reservationEndsAt).toISOString(), expected.endsAt);
      assert.equal(new Date(row.performanceStartsAt).toISOString(), expected.startsAt);
      assert.equal(new Date(row.performanceEndsAt).toISOString(), expected.endsAt);
      assert.equal(row.reservationTrackRemoved, index === 0);
      assert.equal(row.performanceTrackRemoved, index === 0);
    }
    await save(proofPath, { ...proof, stoppedServerSnapshot: rows });
  } finally {
    await database.close();
  }
}

async function verifyReturnBooking() {
  const fixture = await stored(fixturePath);
  const operator = await context(fixture.operator.storage);
  const first = await context(fixture.first.storage);
  const chrome = await chromium.launch({ channel: "chrome" });
  const start = Math.ceil((Date.now() + 380000) / 1000) * 1000;
  try {
    const { id: editionId } = await createEdition(operator, start, start + 170000);
    const a = await addSlot(operator, editionId, start, 40);
    const b = await addSlot(operator, editionId, start + 51000, 40);
    await command(operator, "publish-edition", { editionId }, 200);
    const fanContext = await chrome.newContext({
      storageState: fixture.second.storage,
      timezoneId: "Asia/Seoul",
      reducedMotion: "reduce",
      viewport: { width: 390, height: 844 },
    });
    const fan = await fanContext.newPage();
    const performer = await chrome.newPage({
      storageState: fixture.first.storage,
      reducedMotion: "reduce",
    });
    const btn = (page, name) => page.getByRole("button", { name, exact: true });
    await fan.goto(url("/venue"));
    await btn(fan, "Skip").click();
    await btn(fan, "Join listening").click();
    await checked(
      await first.post("/api/showcase/queue", {
        data: { trackPublicId: fixture.first.trackId },
      }),
      201,
      "Open Stage",
    );
    const stage = fan.getByTestId("world-stage-card");
    await stage.getByRole("link", { name: roles.first.title, exact: true }).waitFor();
    await stage.getByTestId("world-stage-follow").click();
    await stage.locator('[aria-pressed="true"]').waitFor();
    const recap = fan.getByTestId("world-after-show");
    await recap.getByText("No next set announced yet.").waitFor({ timeout: 48000 });
    assert.match(
      await recap.getByTestId("after-artist").getAttribute("href"),
      /^\/discover\/artists\//,
    );
    const initial = performance.now();
    const firstBooking = await finishForm(performer, fixture.first, a.id);
    const link = recap.getByRole("link", { name: /Next set/ });
    const verifyLink = async (booking) => {
      const href = `/showcases/performances/${booking.performancePublicId}`;
      await stage.locator(`h2 a[href="${href}"]`).waitFor({ timeout: 8000 });
      await link.waitFor({ timeout: 8500 });
      assert.equal(await link.getAttribute("href"), href);
      assert.equal(
        await link.locator("time").getAttribute("datetime"),
        booking.startsAt,
      );
      const time = new Intl.DateTimeFormat("en", {
        timeZone: "Asia/Seoul",
        month: "short",
        day: "numeric",
        hour: "2-digit",
        minute: "2-digit",
        hourCycle: "h23",
      }).format(new Date(booking.startsAt));
      assert.equal(await link.locator("time").textContent(), time);
    };
    await verifyLink(firstBooking);
    console.log(
      "First live booking visible after end, ms",
      Math.round(performance.now() - initial),
    );
    await cancel(first, firstBooking.id);
    await recap.getByText("No next set announced yet.").waitFor({ timeout: 8000 });
    const second = await finishForm(performer, fixture.first, b.id);
    await verifyLink(second);
    await recap.getByTestId("set-going").click();
    await recap.locator('[data-testid="set-going"][aria-pressed="true"]').waitFor();
    console.log("Cancelled and rebooked, starting", second.startsAt);
    await link.click();
    await fan.waitForURL(url(`/showcases/performances/${second.performancePublicId}`));
    await fan.getByRole("heading", { name: roles.first.title, exact: true }).waitFor();
    const standby = await fan.context().newPage();
    try {
      await standby.goto(url("/listen"));
      const going = standby.getByTestId("set-going");
      await standby
        .locator('[data-testid="set-going"][aria-pressed="true"]')
        .waitFor({ timeout: 8000 });
      await going.click();
      await fan
        .locator('[data-testid="set-going"][aria-pressed="false"]')
        .waitFor({ timeout: 4000 });
      await going.click();
      await fan
        .locator('[data-testid="set-going"][aria-pressed="true"]')
        .waitFor({ timeout: 4000 });
      console.log("PASS aftershow to standby and cross-tab reminders");
    } finally {
      await standby.close();
    }
    await fan.goto(url("/venue"));
    if (await btn(fan, "Join listening").isVisible())
      await btn(fan, "Join listening").click();
    await stage.getByText("Up next", { exact: true }).waitFor();
    await performer.goto(url("/venue"));
    await btn(performer, "Skip").click();
    await btn(performer, "Join listening").click();
    const starts = Date.parse(second.startsAt);
    const live = fan.getByTestId("follow-live-alert");
    await live.waitFor({ timeout: Math.max(15000, starts - Date.now() + 16000) });
    const alertMs = Date.now() - starts;
    const waitPlaying = (page) =>
      page.waitForFunction(
        () => {
          const a = document.querySelector('[data-playback-engine="showcase"]');
          return a && !a.paused && a.currentTime > 0;
        },
        undefined,
        { timeout: 10000 },
      );
    await Promise.all([waitPlaying(fan), waitPlaying(performer)]);
    const startMs = Date.now() - starts;
    await performer.getByTestId("world-set-stats").waitFor();
    const deltas = [];
    for (let i = 0; i < 5; i++) {
      await wait(800);
      const positions = await Promise.all(
        [fan, performer].map((p) =>
          p.locator(showcaseAudioSelector).evaluate((a) => a.currentTime),
        ),
      );
      deltas.push(Math.round(Math.abs(positions[0] - positions[1]) * 1000));
    }
    console.log(JSON.stringify({ alertMs, startMs, deltas }));
    assert.ok(Math.max(...deltas) <= 500);
    await recap.waitFor({ timeout: 43000 });
    const history = (await read(first, reservationPath)).reservations;
    assert.equal(history.find((r) => r.id === second.id).status, "completed");
    console.log("Scheduled playback completed");
  } finally {
    await Promise.all([chrome.close(), first.dispose(), operator.dispose()]);
  }
}

const phases = {
  returnBooking: verifyReturnBooking,
  setup,
  grant: grantFixtureOperator,
  book: bookPerformances,
  playback,
  audit,
};
assert.ok(Object.hasOwn(phases, phase));
await mkdir(directory, { recursive: true });
await phases[phase]();
