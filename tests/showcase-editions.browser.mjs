import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { mkdir, readFile, writeFile } from "node:fs/promises";
import path from "node:path";
import { setTimeout as delay } from "node:timers/promises";
import { PGlite } from "@electric-sql/pglite";
import { chromium, request } from "playwright";
import {
  browserTestBase,
  requireIsolatedShowcaseOrigin,
  showcaseAudioSelector,
} from "./showcase-browser-fixture.mjs";

const base = browserTestBase(process.argv[2]);
requireIsolatedShowcaseOrigin(base);
const reportPath = process.env.KC_EDITION_REPORT;
const accountsPath = process.env.KC_EDITION_ACCOUNTS;
assert.ok(reportPath && accountsPath, "Supply isolated report and account paths.");
const captures = path.dirname(reportPath);
const phase = process.argv[3];
const operatorEndpoint = "/api/showcase/operator";
const editionsEndpoint = "/api/showcase/editions";
const queueEndpoint = "/api/showcase/queue";
const sessionEndpoint = "/api/showcase/session";
const timeZone = "America/New_York";
const title = "New York Night Session";
const conflictingTitle = "Open Stage Overlap Rehearsal";
const longTrackTitle = "Long Open Stage Rehearsal";
const fixtureAccounts = {
  operator: "Schedule operator",
  reviewer: "Second schedule operator",
  artist: "Open Stage fixture artist",
};

function credentials(key) {
  return { email: `edition-${key}@example.test`, password: "LocalShowcaseEdition!1" };
}

function client() {
  return request.newContext({ baseURL: base.origin, maxRedirects: 0 });
}

function post(api, url, data) {
  return api.post(url, { data, headers: { Origin: base.origin } });
}

async function signIn(api, key) {
  const response = await post(api, "/api/auth/sign-in/email", credentials(key));
  assert.equal(response.status(), 200, `Sign in fixture ${key}`);
}

async function json(api, endpoint) {
  const response = await api.get(endpoint);
  assert.equal(response.status(), 200, endpoint);
  return response.json();
}

function startsIn(seconds, now = Date.now()) {
  return new Date(Math.floor(now / 1000) * 1000 + seconds * 1000).toISOString();
}

function createCommand(editionTitle, startsAt, endsAt) {
  return {
    action: "create-edition",
    requestId: randomUUID(),
    title: editionTitle,
    startsAt,
    endsAt,
    timeZone,
  };
}

function slotCommand(editionId, startsAt, endsAt, options = {}) {
  return {
    action: "add-slot",
    requestId: randomUUID(),
    editionId,
    startsAt,
    ...(endsAt ? { endsAt } : {}),
    ...options,
  };
}

function publicationCommand(editionId, action = "publish-edition") {
  return { action, requestId: randomUUID(), editionId };
}

async function successfulCommand(api, input) {
  const response = await post(api, operatorEndpoint, input);
  const body = await response.json();
  assert.ok(
    response.ok(),
    `${input.action}: ${response.status()} ${JSON.stringify(body)}`,
  );
  assert.equal(typeof body.id, "string");
  return body;
}

async function createAndSlot(api, name, start, end, slotStart, slotEnd) {
  const { id } = await successfulCommand(api, createCommand(name, start, end));
  await successfulCommand(api, slotCommand(id, slotStart, slotEnd));
  return id;
}

async function save(report) {
  await writeFile(reportPath, `${JSON.stringify(report, null, 2)}\n`);
}

async function fixtureSetup() {
  await mkdir(captures, { recursive: true });
  const guest = await client();
  try {
    assert.equal((await json(guest, "/api/venue/identity")).mode, "local");
    assert.deepEqual((await json(guest, editionsEndpoint)).editions, []);
    assert.equal((await guest.get(operatorEndpoint)).status(), 401);
    const marker = createCommand(
      "Private permission fixture",
      startsIn(600),
      startsIn(1800),
    );
    assert.equal((await post(guest, operatorEndpoint, marker)).status(), 401);
    const identities = {};
    for (const [key, name] of Object.entries(fixtureAccounts)) {
      const api = await client();
      try {
        const enrolled = await post(api, "/api/auth/sign-up/email", {
          ...credentials(key),
          name,
        });
        assert.equal(enrolled.status(), 200, `Register fixture ${key}`);
        const body = await enrolled.json();
        assert.ok(body.user?.id);
        identities[key] = body.user.id;
        assert.equal((await api.get(operatorEndpoint)).status(), 403);
        assert.equal((await post(api, operatorEndpoint, marker)).status(), 403);
      } finally {
        await api.dispose();
      }
    }
    await writeFile(accountsPath, `${JSON.stringify(identities)}\n`);
  } finally {
    await guest.dispose();
  }
}

function wav(seconds) {
  const rate = 8000;
  const bytes = Buffer.alloc(44 + 2 * rate * seconds);
  bytes.write("RIFF");
  bytes.writeUInt32LE(bytes.length - 8, 4);
  bytes.write("WAVEfmt ", 8);
  bytes.writeUInt32LE(16, 16);
  bytes.writeUInt16LE(1, 20);
  bytes.writeUInt16LE(1, 22);
  bytes.writeUInt32LE(rate, 24);
  bytes.writeUInt32LE(rate * 2, 28);
  bytes.writeUInt16LE(2, 32);
  bytes.writeUInt16LE(16, 34);
  bytes.write("data", 36);
  bytes.writeUInt32LE(bytes.length - 44, 40);
  const cycle = Array.from({ length: 400 }, (_, sample) =>
    Math.round(Math.sin((2 * Math.PI * 220 * sample) / rate) * 400),
  );
  for (let sample = 0; sample < rate * seconds; sample++) {
    bytes.writeInt16LE(cycle[sample % cycle.length], 44 + sample * 2);
  }
  return bytes;
}

async function upload(api, trackTitle, seconds) {
  const response = await api.post("/api/tracks", {
    headers: { Origin: base.origin },
    multipart: {
      title: trackTitle,
      contentType: "human",
      rightsConfirmed: "true",
      file: {
        name: "edition-fixture.wav",
        mimeType: "audio/wav",
        buffer: wav(seconds),
      },
    },
  });
  assert.equal(response.status(), 201, `Upload ${trackTitle}`);
  return (await response.json()).publicId;
}

function queue(api, trackPublicId, requestId) {
  return post(api, queueEndpoint, { trackPublicId, requestId });
}

async function waitForPlayback(page, performanceId) {
  await page.waitForFunction(
    ({ selector, source }) => {
      const audio = document.querySelector(selector);
      return (
        audio instanceof HTMLAudioElement &&
        audio.currentSrc === source &&
        audio.currentTime > 0.1 &&
        !audio.paused
      );
    },
    {
      selector: showcaseAudioSelector,
      source: new URL(`/api/showcase/performances/${performanceId}/audio`, base).href,
    },
    { timeout: 75_000 },
  );
}

async function waitForIdleStage(api) {
  const deadline = Date.now() + 35_000;
  while (Date.now() < deadline) {
    if ((await json(api, sessionEndpoint)).track === null) return;
    await delay(500);
  }
  assert.fail("The final confirmed performance did not exit the playback timeline.");
}

function capture(page, name) {
  return page.screenshot({
    path: path.join(captures, `${name}.png`),
    animations: "disabled",
  });
}

async function manageThroughUi(op, api) {
  await op.goto("/showcases/manage", { waitUntil: "domcontentloaded" });
  await op.getByRole("heading", { name: "Manage showcase schedule" }).waitFor();
  const now = Date.now();
  const startsAt = startsIn(420, now);
  const endsAt = startsIn(1620, now);
  const secondStartsAt = startsIn(1020, now);
  const form = op.getByRole("form", { name: "Create an edition" });
  async function fillEdition() {
    await form.getByLabel("Edition title").fill(title);
    await form
      .getByLabel("Description")
      .fill("Two protected windows for the shared stage.");
    await form.getByLabel("Time zone (IANA)").fill(timeZone);
    await form.getByLabel("Starts at (ISO 8601)", { exact: true }).fill(startsAt);
    await form.getByLabel("Ends at (ISO 8601)", { exact: true }).fill(endsAt);
  }
  await fillEdition();
  await form.getByRole("button", { name: "Create draft" }).click();
  console.log("Submitted the operator draft form.");

  const card = op.getByRole("article", { name: title, exact: true });
  await card.getByText("Draft", { exact: true }).waitFor();
  console.log("Draft card confirmed in the operator UI.");
  assert.equal(await card.count(), 1);
  let managed = (await json(api, operatorEndpoint)).editions.find(
    (item) => item.title === title,
  );
  assert.ok(managed);
  assert.equal(managed.status, "draft");
  assert.equal(managed.publishedAt, null);
  assert.deepEqual((await json(api, editionsEndpoint)).editions, []);

  const slot = card.getByRole("form", { name: "Add a slot" });
  await slot.getByLabel("Slot starts at (ISO 8601)").fill(startsAt);
  await slot.getByRole("button", { name: "Add slot" }).click();
  await card.getByText("10 min", { exact: true }).waitFor();
  managed = (await json(api, operatorEndpoint)).editions.find(
    (item) => item.id === managed.id,
  );
  assert.equal(managed.slots.length, 1);
  assert.equal(managed.slots[0].stageSeconds, 600);
  assert.equal(managed.slots[0].endsAt, secondStartsAt);
  console.log("Scheduled the default 10-minute stage slot from the operator UI.");
  const next = slotCommand(managed.id, secondStartsAt, endsAt, {
    turnoverSeconds: 60,
    bookable: false,
  });
  const first = await successfulCommand(api, next);
  const repeat = await successfulCommand(api, next);
  assert.deepEqual(repeat, { id: first.id, replayed: true });
  assert.equal(
    (await post(api, operatorEndpoint, { ...next, turnoverSeconds: 30 })).status(),
    409,
  );
  assert.equal(
    (
      await post(
        api,
        operatorEndpoint,
        slotCommand(managed.id, startsAt, secondStartsAt),
      )
    ).status(),
    409,
  );
  const outside = await post(
    api,
    operatorEndpoint,
    slotCommand(managed.id, endsAt, startsIn(1860, now)),
  );
  assert.ok(
    [400, 409].includes(outside.status()),
    "A slot cannot extend beyond the edition",
  );

  await op.reload({ waitUntil: "domcontentloaded" });
  await card.getByRole("button", { name: "Publish edition" }).click();
  await card.getByText("Published", { exact: true }).waitFor();
  await capture(op, "01-operator-published");
  const [edition] = (await json(api, editionsEndpoint)).editions;
  assert.equal(edition.id, managed.id);
  assert.equal(edition.startsAt, startsAt);
  assert.equal(edition.endsAt, endsAt);
  assert.equal(edition.timeZone, timeZone);
  assert.equal(edition.slots.length, 2);
  assert.equal(edition.slots[1].startsAt, secondStartsAt);
  assert.equal(edition.slots[1].stageSeconds, 540);
  assert.equal(edition.slots[1].bookable, false);
  assert.deepEqual(Object.keys(edition).sort(), [
    "description",
    "endsAt",
    "id",
    "publishedAt",
    "slots",
    "startsAt",
    "timeZone",
    "title",
  ]);
  assert.deepEqual(Object.keys(edition.slots[1]).sort(), [
    "bookable",
    "endsAt",
    "id",
    "occupied",
    "reservationAvailability",
    "reservationClosesAt",
    "stageSeconds",
    "startsAt",
    "turnoverSeconds",
  ]);
  assert.equal(edition.slots[0].occupied, false);
  assert.equal(edition.slots[0].reservationAvailability, "open");
  assert.equal(edition.slots[1].reservationAvailability, "unavailable");
  assert.equal(
    (
      await post(
        api,
        operatorEndpoint,
        slotCommand(edition.id, startsAt, secondStartsAt),
      )
    ).status(),
    409,
  );
  return edition;
}

function firstSunday(year, month) {
  return 1 + ((7 - new Date(Date.UTC(year, month - 1, 1)).getUTCDay()) % 7);
}

async function timeBoundaryChecks(api) {
  const year = new Date().getUTCFullYear() + 1;
  const autumn = `${year}-11-${String(firstSunday(year, 11)).padStart(2, "0")}`;
  const spring = `${year}-03-${String(firstSunday(year, 3) + 7).padStart(2, "0")}`;
  const repeated = await successfulCommand(
    api,
    createCommand(
      "Repeated autumn hour",
      `${autumn}T01:30:00-04:00`,
      `${autumn}T01:30:00-05:00`,
    ),
  );
  const springGap = createCommand(
    "Nonexistent spring hour",
    `${spring}T02:15:00-05:00`,
    `${spring}T03:30:00-04:00`,
  );
  assert.equal((await post(api, operatorEndpoint, springGap)).status(), 400);
  assert.equal(
    (
      await post(api, operatorEndpoint, {
        ...springGap,
        requestId: randomUUID(),
        startsAt: `${spring}T02:15:00-04:00`,
      })
    ).status(),
    400,
  );
  const naive = createCommand(
    "Ambiguous without offset",
    `${autumn}T01:30:00`,
    `${autumn}T02:30:00-05:00`,
  );
  assert.equal((await post(api, operatorEndpoint, naive)).status(), 400);
  const same = startsIn(3000);
  assert.equal(
    (
      await post(api, operatorEndpoint, createCommand("Zero duration", same, same))
    ).status(),
    400,
  );
  const midnight = await successfulCommand(api, {
    ...createCommand(
      "Crossing local midnight",
      `${year}-01-01T23:45:00+09:00`,
      `${year}-01-02T00:15:00+09:00`,
    ),
    timeZone: "Asia/Seoul",
  });
  const { editions } = await json(api, operatorEndpoint);
  const fall = editions.find((item) => item.id === repeated.id);
  const seoul = editions.find((item) => item.id === midnight.id);
  assert.equal(Date.parse(fall.endsAt) - Date.parse(fall.startsAt), 3_600_000);
  assert.equal(seoul.startsAt, `${year}-01-01T14:45:00.000Z`);
  assert.equal(seoul.endsAt, `${year}-01-01T15:15:00.000Z`);
  return {
    repeated: { startsAt: fall.startsAt, endsAt: fall.endsAt },
    midnight: { startsAt: seoul.startsAt, endsAt: seoul.endsAt },
    rejectedSpringGapAndOffsetless: true,
  };
}

async function publishRaceChecks(operator, reviewer) {
  const now = Date.now();
  const range = [
    startsIn(3600, now),
    startsIn(4800, now),
    startsIn(3600, now),
    startsIn(4200, now),
  ];
  const first = await createAndSlot(operator, "Concurrent edition A", ...range);
  const second = await successfulCommand(
    reviewer,
    createCommand("Concurrent edition B", ...range.slice(0, 2)),
  );
  const slots = await Promise.all([
    post(operator, operatorEndpoint, slotCommand(second.id, ...range.slice(2))),
    post(reviewer, operatorEndpoint, slotCommand(second.id, ...range.slice(2))),
  ]);
  const placementStatuses = slots.map((response) => response.status()).sort();
  assert.ok([200, 201].includes(placementStatuses[0]));
  assert.equal(placementStatuses[1], 409);

  const responses = await Promise.all([
    post(operator, operatorEndpoint, publicationCommand(first)),
    post(reviewer, operatorEndpoint, publicationCommand(second.id)),
  ]);
  const publicationStatuses = responses.map((response) => response.status()).sort();
  assert.deepEqual(publicationStatuses, [200, 409]);
  const published = (await json(operator, editionsEndpoint)).editions.filter(({ id }) =>
    [first, second.id].includes(id),
  );
  assert.equal(published.length, 1);
  const withdrawal = publicationCommand(published[0].id, "withdraw-edition");
  await successfulCommand(operator, withdrawal);
  assert.equal((await successfulCommand(operator, withdrawal)).replayed, true);
  assert.equal(
    (await json(operator, editionsEndpoint)).editions.some(
      ({ id }) => id === published[0].id,
    ),
    false,
  );
  return { placementStatuses, publicationStatuses, withdrawalPersisted: true };
}

async function queueRaceChecks(operator, contestant, raceTrack) {
  const now = Date.now();
  const raceEdition = await createAndSlot(
    operator,
    "Concurrent publication and queue",
    startsIn(35, now),
    startsIn(160, now),
    startsIn(38, now),
    startsIn(80, now),
  );
  const [publication, queued] = await Promise.all([
    post(operator, operatorEndpoint, publicationCommand(raceEdition)),
    queue(contestant, raceTrack),
  ]);
  const pair = `${publication.status()}/${queued.status()}`;
  assert.ok(
    ["200/409", "409/201"].includes(pair),
    `Unexpected publication/queue result ${pair}`,
  );
  const publicResult = (await json(operator, editionsEndpoint)).editions.some(
    ({ id }) => id === raceEdition,
  );
  const liveResult = (await json(contestant, sessionEndpoint)).schedule.some(
    ({ title: name }) => name === "Concurrent queue rehearsal",
  );
  assert.equal(Number(publicResult) + Number(liveResult), 1);
  return { pair, published: publicResult, queued: liveResult };
}

async function schedule() {
  const browser = await chromium.launch({ channel: "chrome" });
  let operatorPage;
  try {
    const operatorContext = await browser.newContext({
      baseURL: base.origin,
      viewport: { width: 1440, height: 1000 },
      timezoneId: timeZone,
    });
    operatorContext.setDefaultTimeout(16_000);
    operatorPage = await operatorContext.newPage();
    const artistStudio = await operatorContext.newPage();
    operatorPage.setDefaultTimeout(16_000);
    operatorPage.setDefaultNavigationTimeout(16_000);
    artistStudio.setDefaultTimeout(16_000);
    const viewer = await browser.newPage({
      baseURL: base.origin,
      viewport: { width: 1440, height: 1000 },
    });
    const artist = await browser.newContext({ baseURL: base.origin });
    const reviewer = await browser.newContext({ baseURL: base.origin });
    await signIn(operatorPage.request, "operator");
    await signIn(reviewer.request, "reviewer");
    await signIn(artist.request, "artist");
    const api = operatorPage.request;
    assert.deepEqual((await json(api, operatorEndpoint)).editions, []);
    assert.equal((await artist.request.get(operatorEndpoint)).status(), 403);
    const deniedMemberPage = await artist.newPage();
    await deniedMemberPage.goto("/showcases/manage");
    await deniedMemberPage
      .getByText("Showcase operator access is required.", { exact: true })
      .waitFor();
    assert.equal(
      await deniedMemberPage.getByRole("button", { name: "Create draft" }).count(),
      0,
    );
    await deniedMemberPage.close();
    assert.equal(
      (
        await api.post(operatorEndpoint, {
          headers: { Origin: "http://localhost:1" },
          data: createCommand("Cross origin", startsIn(600), startsIn(1800)),
        })
      ).status(),
      403,
    );

    const initial = await upload(artist.request, "Open Stage First Rehearsal", 45);
    const next = await upload(reviewer.request, "Open Stage Next Rehearsal", 12);
    await upload(artistStudio.request, longTrackTitle, 540);
    const raceTrack = await upload(artist.request, "Concurrent queue rehearsal", 90);
    const protectedEdition = await manageThroughUi(operatorPage, api);
    const idleWithPublishedSlots = await json(viewer.request, sessionEndpoint);
    assert.equal(idleWithPublishedSlots.track, null);
    assert.deepEqual(idleWithPublishedSlots.schedule, []);

    const publicPage = await browser.newPage({
      baseURL: base.origin,
      viewport: { width: 1440, height: 1000 },
    });
    await publicPage.goto("/showcases");
    await publicPage.getByRole("heading", { name: "Scheduled showcases" }).waitFor();
    await publicPage.getByRole("article", { name: title, exact: true }).waitFor();
    const bookingLink = `/showcases/reservations?slot=${protectedEdition.slots[0].id}`;
    const unavailableLink = `/showcases/reservations?slot=${protectedEdition.slots[1].id}`;
    await publicPage.locator(`a[href="${bookingLink}"]`).waitFor();
    assert.equal(await publicPage.locator(`a[href="${unavailableLink}"]`).count(), 0);
    await capture(publicPage, "02-public-protected-schedule");
    const mobile = await browser.newPage({
      baseURL: base.origin,
      viewport: { width: 390, height: 844 },
      isMobile: true,
      hasTouch: true,
      deviceScaleFactor: 1,
    });
    await mobile.goto("/showcases");
    await mobile.getByRole("article", { name: title, exact: true }).waitFor();
    assert.ok(
      await mobile.evaluate(
        () => document.documentElement.scrollWidth <= window.innerWidth + 1,
      ),
    );
    await capture(mobile, "03-public-protected-schedule-mobile");

    await viewer.goto("/venue");
    const now = Date.now();
    const conflict = await createAndSlot(
      api,
      conflictingTitle,
      startsIn(20, now),
      startsIn(150, now),
      startsIn(22, now),
      startsIn(40, now),
    );
    const queueRequestId = randomUUID();
    assert.equal((await queue(artist.request, initial, queueRequestId)).status(), 201);
    assert.equal((await queue(artist.request, initial, queueRequestId)).status(), 201);
    assert.equal((await queue(reviewer.request, next)).status(), 201);
    const performance = (await json(viewer.request, sessionEndpoint)).schedule;
    assert.equal(performance.length, 2);
    assert.equal(performance[0].endsAt, performance[1].startsAt);
    assert.ok(
      Date.parse(performance[1].endsAt) <=
        Date.parse(protectedEdition.slots[0].startsAt),
    );
    await viewer.getByRole("button", { name: "Join listening", exact: true }).click();
    await waitForPlayback(viewer, performance[0].id);
    await capture(viewer, "04-open-stage-before-protected-window");

    await operatorPage.reload();
    const conflictedCard = operatorPage.getByRole("article", {
      name: conflictingTitle,
      exact: true,
    });
    const [rejectPublish] = await Promise.all([
      operatorPage.waitForResponse(
        (response) =>
          new URL(response.url()).pathname === operatorEndpoint &&
          response.request().method() === "POST",
      ),
      conflictedCard.getByRole("button", { name: "Publish edition" }).click(),
    ]);
    assert.equal(rejectPublish.status(), 409);
    assert.equal((await rejectPublish.json()).code, "performance-overlap");
    const publishAlert = operatorPage.getByRole("alert").filter({
      hasText: "A slot overlaps an existing Open Stage performance.",
    });
    await publishAlert.scrollIntoViewIfNeeded();
    await capture(operatorPage, "05-publish-conflict-rejected");
    assert.equal(
      (await json(api, editionsEndpoint)).editions.some(({ id }) => id === conflict),
      false,
    );

    await artistStudio.goto("/tracks");
    const [rejectQueue] = await Promise.all([
      artistStudio.waitForResponse(
        (response) =>
          new URL(response.url()).pathname === queueEndpoint &&
          response.request().method() === "POST",
      ),
      artistStudio
        .getByRole("article", { name: longTrackTitle, exact: true })
        .getByRole("button", { name: "Perform in showcase" })
        .click(),
    ]);
    assert.equal(rejectQueue.status(), 409);
    const queueError = await rejectQueue.json();
    assert.equal(queueError.code, "protected-slot");
    assert.equal(queueError.protectedUntil, protectedEdition.slots[0].endsAt);
    const protectedAlert = artistStudio.getByRole("alert").filter({
      hasText: "This track overlaps a protected showcase slot.",
    });
    await protectedAlert.scrollIntoViewIfNeeded();
    await capture(artistStudio, "06-protected-slot-queue-rejected");
    assert.equal(
      (await json(artistStudio.request, sessionEndpoint)).schedule.some(
        ({ title: name }) => name === longTrackTitle,
      ),
      false,
    );

    await waitForPlayback(viewer, performance[1].id);
    const nowPlaying = await json(viewer.request, sessionEndpoint);
    assert.equal(nowPlaying.track.id, performance[1].id);
    await waitForIdleStage(viewer.request);
    assert.equal((await queue(artist.request, initial, queueRequestId)).status(), 201);
    assert.equal((await json(viewer.request, sessionEndpoint)).track, null);
    const timeBoundaries = await timeBoundaryChecks(api);
    await operatorPage.reload();
    const fallTimes = operatorPage
      .getByRole("article", { name: "Repeated autumn hour", exact: true })
      .locator("time");
    await fallTimes.nth(1).waitFor();
    assert.equal(
      await fallTimes.first().getAttribute("datetime"),
      timeBoundaries.repeated.startsAt,
    );
    assert.equal(
      await fallTimes.last().getAttribute("datetime"),
      timeBoundaries.repeated.endsAt,
    );
    assert.match((await fallTimes.first().textContent()) ?? "", /01:30 GMT-4$/);
    assert.match((await fallTimes.last().textContent()) ?? "", /01:30 GMT-5$/);
    const scheduleRace = await publishRaceChecks(api, reviewer.request);
    const publishQueueRace = await queueRaceChecks(api, artist.request, raceTrack);
    const expected = (await json(api, editionsEndpoint)).editions;
    await save({
      browser: browser.version(),
      protectedEdition,
      openStage: performance.map(({ id, startsAt, endsAt, title: name }) => ({
        id,
        startsAt,
        endsAt,
        title: name,
      })),
      rejectedPublishStatus: rejectPublish.status(),
      rejectedQueue: { status: rejectQueue.status(), ...queueError },
      autoTransition: true,
      queueReplayAfterCompletion: true,
      publishedSlotsNeverCreatedPlayback: true,
      timeBoundaries,
      scheduleRace,
      publishQueueRace,
      expected,
      captureCount: 6,
    });
  } catch (error) {
    if (operatorPage) {
      await capture(operatorPage, "fixture-diagnostic").catch(() => undefined);
    }
    throw error;
  } finally {
    await browser.close();
  }
}

async function restart() {
  const operator = await client();
  const reviewer = await client();
  try {
    await signIn(operator, "operator");
    await signIn(reviewer, "reviewer");
    const report = JSON.parse(await readFile(reportPath, "utf8"));
    assert.equal((await operator.get(operatorEndpoint)).status(), 403);
    assert.equal(
      (
        await post(
          operator,
          operatorEndpoint,
          publicationCommand(report.protectedEdition.id, "withdraw-edition"),
        )
      ).status(),
      403,
    );
    assert.equal((await reviewer.get(operatorEndpoint)).status(), 200);
    const publicEditions = (await json(reviewer, editionsEndpoint)).editions;
    // Availability advances with the server clock; the underlying schedule must survive restart.
    const schedule = (editions) =>
      editions.map(({ slots, ...edition }) => ({
        ...edition,
        slots: slots.map(({ reservationAvailability: _, ...slot }) => slot),
      }));
    assert.deepEqual(schedule(publicEditions), schedule(report.expected));
    await save({ ...report, restartedAndVerified: true, revokedOperatorDenied: true });
  } finally {
    await reviewer.dispose();
    await operator.dispose();
  }
}

async function audit() {
  const snapshotPath = process.env.KC_DATABASE_FILE;
  assert.ok(snapshotPath, "Use the stopped isolated snapshot for the audit check.");
  const database = new PGlite({
    loadDataDir: new Blob([await readFile(snapshotPath)]),
  });
  try {
    const { rows } = await database.query(`
      SELECT action, count(*)::int AS count
      FROM showcase_operation_audit
      GROUP BY action ORDER BY action
    `);
    const counts = Object.fromEntries(rows.map(({ action, count }) => [action, count]));
    assert.equal(counts["grant-operator"], 2);
    assert.equal(counts["revoke-operator"], 1);
    assert.equal(counts["withdraw-edition"], 1);
    assert.ok(counts["publish-edition"] >= 2);
    const report = JSON.parse(await readFile(reportPath, "utf8"));
    await save({ ...report, auditCounts: counts });
    console.log(
      JSON.stringify({
        browser: report.browser,
        captures: report.captureCount,
        restartedAndVerified: report.restartedAndVerified,
        auditCounts: counts,
      }),
    );
  } finally {
    await database.close();
  }
}

if (phase === "setup") await fixtureSetup();
else if (phase === "schedule") await schedule();
else if (phase === "restart") await restart();
else if (phase === "audit") await audit();
else assert.fail("Specify setup, schedule, restart, or audit.");
