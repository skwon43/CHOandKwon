import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { lstat, mkdir, readFile, realpath, rename, writeFile } from "node:fs/promises";
import path from "node:path";
import { PGlite } from "@electric-sql/pglite";
import { chromium, request } from "playwright";
import sharp from "sharp";
import {
  assertIdleAudio,
  browserTestBase,
  requireIsolatedShowcaseOrigin,
  showcaseAudioSelector,
} from "./showcase-browser-fixture.mjs";

const base = browserTestBase(process.argv[2]);
requireIsolatedShowcaseOrigin(base);
const phase = process.argv[3];
const proofPath = process.env.KC_SCHEDULE_REPORT;
const fixturePath = process.env.KC_SCHEDULE_FIXTURE;
const databasePath = process.env.KC_DATABASE_FILE;
const trackPath = process.env.KC_TRACK_STORAGE_DIR;
const mediaPath = process.env.KC_MEDIA_STORAGE_DIR;
const root = path.resolve(".data/service-03-e");
for (const target of [proofPath, fixturePath, databasePath, trackPath, mediaPath]) {
  assert.ok(target);
  const relative = path.relative(root, path.resolve(target));
  assert.ok(
    relative && !path.isAbsolute(relative) && relative.split(path.sep)[0] !== "..",
  );
}

const publicApi = "/api/showcase/schedule";
const ownApi = "/api/showcase/my-performances";
const reservations = "/api/showcase/reservations";
const scheduling = "/api/showcase/operator";
const bookingPage = "/showcases/reservations";
const nowPath = "/api/showcase/session";
const figureFolder = path.dirname(proofPath);
const performancePage = (id) => `/showcases/performances/${id}`;
const artistPage = (id) => `/discover/artists/${id}`;
const playbackPath = (id) => `/api/showcase/performances/${id}/audio`;
const coverPath = (id) => `/api/media/track-cover/${id}`;
const utc = (ms) => new Date(ms).toISOString();
const ownerName = "Signal Calendar Artist";
const stageName = "Late Night Stage Artist";
const deletedTitle = "Archived Recording to Remove";
const futureTitle = "Tomorrow in Stereo";
const currentTitle = "Current Signal in Stereo";
const hiddenTitle = "Private Rights Rehearsal";
const draftTitle = "Confidential Draft Rehearsal";
const viewports = [
  [1440, 900],
  [1280, 720],
  [768, 1024],
  [390, 844],
];

function save(target, value) {
  return writeFile(target, `${JSON.stringify(value, null, 2)}\n`);
}

async function stored(target) {
  return JSON.parse(await readFile(target, "utf8"));
}

function apiContext(storageState) {
  return request.newContext({
    baseURL: base.origin,
    extraHTTPHeaders: { Origin: base.origin },
    storageState,
    maxRedirects: 0,
    timeout: 15_000,
  });
}

async function check(response, status, label) {
  assert.equal(response.status(), status, `${label} (${response.status()})`);
  return response;
}

async function get(api, route, status = 200) {
  return (await check(await api.get(route), status, `GET ${route}`)).json();
}

async function post(api, route, data, status = 200) {
  return (await check(await api.post(route, { data }), status, `POST ${route}`)).json();
}

function wave(seconds, frequency) {
  const rate = 8_000;
  const length = seconds * rate * 2;
  const data = Buffer.alloc(length + 44);
  data.write("RIFF", 0);
  data.writeUInt32LE(length + 36, 4);
  data.write("WAVEfmt ", 8);
  data.writeUInt32LE(16, 16);
  data.writeUInt16LE(1, 20);
  data.writeUInt16LE(1, 22);
  data.writeUInt32LE(rate, 24);
  data.writeUInt32LE(rate * 2, 28);
  data.writeUInt16LE(2, 32);
  data.writeUInt16LE(16, 34);
  data.write("data", 36);
  data.writeUInt32LE(length, 40);
  for (let sample = 0; sample < length / 2; sample++) {
    data.writeInt16LE(
      Math.round(400 * Math.sin((sample * frequency * Math.PI * 2) / rate)),
      44 + sample * 2,
    );
  }
  return data;
}

async function upload(api, title, seconds, frequency) {
  const body = await check(
    await api.post("/api/tracks", {
      multipart: {
        title,
        contentType: "human",
        rightsConfirmed: "true",
        file: {
          name: "synthetic-schedule-tone.wav",
          mimeType: "audio/wav",
          buffer: wave(seconds, frequency),
        },
      },
    }),
    201,
    `Upload ${title}`,
  );
  return (await body.json()).publicId;
}

async function cover(api, id, color) {
  const buffer = await sharp({
    create: { width: 512, height: 512, channels: 3, background: color },
  })
    .png()
    .toBuffer();
  const response = await api.put(coverPath(id), {
    multipart: {
      file: { name: "isolated-calendar-cover.png", mimeType: "image/png", buffer },
      crop: JSON.stringify({ x: 0, y: 0, width: 512, height: 512 }),
      rightsConfirmed: "true",
    },
  });
  assert.ok(response.ok(), `Cover upload returned ${response.status()}`);
}

async function enrollment(key, name, tracks) {
  const api = await apiContext();
  try {
    const { user } = await post(api, "/api/auth/sign-up/email", {
      name,
      email: `calendar-fixture-${key}@example.test`,
      password: `CalendarTest!${randomUUID()}`,
    });
    const profile = await get(api, "/api/profile");
    const trackIds = {};
    for (const [track, title, seconds, frequency, color] of tracks) {
      const id = await upload(api, title, seconds, frequency);
      if (color) await cover(api, id, color);
      trackIds[track] = id;
    }
    return {
      userId: user.id,
      publicId: profile.publicId,
      tracks: trackIds,
      storage: await api.storageState(),
    };
  } finally {
    await api.dispose();
  }
}

async function screenshot(page, filename, fullPage = false) {
  await page.evaluate(() => document.fonts.ready);
  await page.screenshot({
    path: path.join(figureFolder, filename),
    fullPage,
    animations: "disabled",
  });
}

async function assertWidth(page, width) {
  const actual = await page.evaluate(() => ({
    viewport: innerWidth,
    page: document.documentElement.scrollWidth,
  }));
  assert.equal(actual.viewport, width);
  assert.ok(
    actual.page <= width + 1,
    `Unexpected horizontal overflow at ${width}px: ${actual.page}px`,
  );
}

function row(page, id, status) {
  return page.locator(
    `[data-performance-id="${id}"][data-performance-status="${status}"]:visible`,
  );
}

async function expectSingleRow(page, id, status) {
  const selector = `[data-performance-id="${id}"][data-performance-status]`;
  await page.waitForFunction(
    async ({ selector, status }) => {
      // Streamed React segments may still contain inert UTC HTML during local-time hydration.
      function displayedStatus() {
        const matches = Array.from(document.querySelectorAll(selector)).filter(
          (element) =>
            element.getClientRects().length &&
            getComputedStyle(element).visibility === "visible",
        );
        return matches.length === 1 && matches[0].dataset.performanceStatus === status;
      }
      if (!displayedStatus()) return false;
      await new Promise((done) =>
        requestAnimationFrame(() => requestAnimationFrame(done)),
      );
      return displayedStatus();
    },
    { selector, status },
  );
  assert.equal(await page.locator(`${selector}:visible`).count(), 1);
}

async function setup() {
  const guest = await apiContext();
  const browser = await chromium.launch({ channel: "chrome" });
  try {
    assert.equal((await get(guest, "/api/venue/identity")).mode, "local");
    assert.deepEqual((await get(guest, publicApi)).items, []);
    await get(guest, `${publicApi}?page=0`, 400);
    await get(guest, ownApi, 401);
    const page = await browser.newPage({
      baseURL: base.origin,
      viewport: { width: 1440, height: 900 },
    });
    await page.goto("/showcases");
    await page.getByRole("heading", { name: "Live & Upcoming", exact: true }).waitFor();
    await page
      .getByText("No upcoming performances are scheduled.", { exact: true })
      .waitFor();
    await assertIdleAudio(page);
    assert.equal(await page.locator("[data-performance-status]").count(), 0);
    await screenshot(page, "public-schedule-empty-desktop-1440.png");
    const missingId = randomUUID();
    await get(guest, `${publicApi}/${missingId}`, 404);
    await page.goto(performancePage(missingId));
    await page
      .getByText(
        /not found|not be found|not available|could not find|no longer listed/i,
      )
      .first()
      .waitFor();
    await screenshot(page, "public-performance-not-found-desktop-1440.png");
  } finally {
    await Promise.all([guest.dispose(), browser.close()]);
  }

  const owner = await enrollment("owner", ownerName, [
    ["future", futureTitle, 28, 244, "#8c3941"],
    ["removed", deletedTitle, 16, 286, "#5e4470"],
    ["withdrawn", hiddenTitle, 18, 377],
  ]);
  const follower = await enrollment("follower", "Calendar Listener", []);
  const operator = await enrollment("operator", stageName, [
    ["live", currentTitle, 360, 197, "#552f4d"],
    ["cancelled", "Calendar Slot to Cancel", 25, 195],
  ]);
  await save(fixturePath, { owner, follower, operator });
}

async function seedExpiredHistory() {
  assert.equal(process.env.KC_SCHEDULE_OFFLINE, "server-stopped");
  const fixture = await stored(fixturePath);
  const target = path.resolve(databasePath);
  assert.equal(await realpath(target), target);
  const metadata = await lstat(target);
  assert.ok(metadata.isFile() && metadata.nlink === 1);
  const original = await readFile(target);
  const database = new PGlite({ loadDataDir: new Blob([original]) });
  const now = Date.now();
  const history = {};
  try {
    await database.transaction(async (tx) => {
      assert.equal(
        (await tx.query('SELECT count(*)::int AS count FROM "user"')).rows[0].count,
        3,
      );
      assert.equal(
        (await tx.query("SELECT count(*)::int AS count FROM performances")).rows[0]
          .count,
        0,
      );
      const security = await tx.query(`SELECT relrowsecurity AS rls,
        NOT EXISTS(SELECT FROM information_schema.table_privileges
          WHERE table_schema='public' AND table_name='showcase_metrics'
            AND grantee IN ('PUBLIC','anon','authenticated')) AS private
        FROM pg_class WHERE oid='public.showcase_metrics'::regclass`);
      assert.deepEqual(security.rows, [{ rls: true, private: true }]);
      console.log("PASS local metrics RLS and grants");
      await tx.query(`insert into venue_retention_status(trigger_kind,completed_at,removed,batch_limit_reached) values
        ('scheduled',now()-interval '27 hours',37,true),('manual',now(),12,false)`);
      for (const table of ["showcase_operators", "showcase_content_operators"]) {
        await tx.query(
          `INSERT INTO ${table} (user_id,granted_at,expires_at)
          VALUES ($1, now() - interval '2 hours', now() - interval '1 hour')`,
          [fixture.follower.userId],
        );
      }
      await tx.query(
        "INSERT INTO showcase_operators (user_id, expires_at) VALUES ($1, now()+interval '1 hour')",
        [fixture.operator.userId],
      );
      await tx.query(
        "INSERT INTO showcase_operation_audit (id, action, subject_user_id) VALUES ($1, 'grant-operator', $2)",
        [randomUUID(), fixture.operator.userId],
      );
      const states = [
        { key: "completed", state: "completed", track: "removed" },
        { key: "elapsed", state: "scheduled", track: "future" },
        { key: "interrupted", state: "interrupted", track: "future" },
        { key: "cancelled", state: "cancelled", track: "future" },
      ];
      for (const [index, { key, state, track }] of states.entries()) {
        const start = now - (index + 2) * 1000 * 3600;
        const id = randomUUID();
        const result = await tx.query(
          `INSERT INTO performances
            (id, public_id, showcase_id, track_id, artist_user_id, position, starts_at, ends_at, status, cancelled_at, interrupted_at)
           SELECT $1, $2, 'community', id, user_id, $3, $4, $5, $6, $7, $8 FROM tracks WHERE public_id = $9 AND user_id = $10`,
          [
            randomUUID(),
            id,
            index + 1,
            utc(start),
            utc(start + 28_000),
            state,
            state === "cancelled" ? utc(start - 10_000) : null,
            state === "interrupted" ? utc(start + 14_000) : null,
            fixture.owner.tracks[track],
            fixture.owner.userId,
          ],
        );
        assert.equal(result.affectedRows, 1);
        if (state === "interrupted") {
          const episode = randomUUID();
          const slot = randomUUID();
          const published = utc(start - 3_600_000);
          await tx.query(
            `INSERT INTO showcase_editions (id, showcase_id, title, starts_at, ends_at, time_zone, status, published_at)
             VALUES ($1, 'community', 'Earlier Public Showcase', $2, $3, 'UTC', 'published', $4)`,
            [episode, utc(start), utc(start + 60_000), published],
          );
          await tx.query(
            "INSERT INTO performance_slots (id, edition_id, starts_at, ends_at) VALUES ($1, $2, $3, $4)",
            [slot, episode, utc(start), utc(start + 60_000)],
          );
          await tx.query(
            `INSERT INTO performance_reservations
              (id, public_id, edition_id, slot_id, user_id, track_id, performance_id, status, reserved_at, starts_at, ends_at, request_id, request_hash, policy_version)
             SELECT $1, $2, $3, $4, artist_user_id, track_id, id, 'confirmed', $5, starts_at, ends_at, $6, $7, 'free-first-come-v1'
             FROM performances WHERE public_id = $8`,
            [
              randomUUID(),
              randomUUID(),
              episode,
              slot,
              published,
              randomUUID(),
              "0".repeat(64),
              id,
            ],
          );
        }
        history[key] = id;
      }
    });
    const staged = `${target}.${randomUUID()}.tmp`;
    const dump = await database.dumpDataDir("gzip");
    assert.ok(
      (await readFile(target)).equals(original),
      "No running process may mutate the seed snapshot",
    );
    await writeFile(staged, Buffer.from(await dump.arrayBuffer()), { flag: "wx" });
    await rename(staged, target);
  } finally {
    await database.close();
  }
  await save(fixturePath, { ...fixture, history });
}

async function schedule(api, action, props, status = 201) {
  return post(api, scheduling, { action, requestId: randomUUID(), ...props }, status);
}

async function edition(api, title, firstStart, slotCount, publish = true) {
  const step = 120_000;
  const { id } = await schedule(api, "create-edition", {
    title,
    timeZone: "UTC",
    startsAt: utc(firstStart),
    endsAt: utc(firstStart + step * slotCount),
  });
  const slots = [];
  for (let index = 0; index < slotCount; index++) {
    const startsAt = utc(firstStart + step * index);
    const endsAt = utc(firstStart + step * (index + 1));
    const slot = await schedule(api, "add-slot", { editionId: id, startsAt, endsAt });
    slots.push({ id: slot.id, startsAt, endsAt });
  }
  if (publish) await schedule(api, "publish-edition", { editionId: id }, 200);
  return { id, slots, title };
}

async function reserve(api, slotId, trackPublicId) {
  return (
    await post(
      api,
      reservations,
      { action: "reserve", requestId: randomUUID(), slotId, trackPublicId },
      201,
    )
  ).reservation;
}

function safePublic(value, fixture) {
  const json = JSON.stringify(value);
  assert.doesNotMatch(
    json,
    /storageKey|storage_url|signedUrl|"email"|actorUserId|reasonCode|artist_user_id|\/api\/tracks\/[^/]+\/audio|CalendarTest!/i,
  );
  for (const account of [fixture.owner, fixture.operator, fixture.follower]) {
    assert.ok(
      !json.includes(account.userId),
      "Public response includes an internal account ID",
    );
  }
}

async function prepare(browser, fixture, api) {
  const { owner, operator, follower, guest } = api;
  const firstStart = Math.ceil((Date.now() + 20 * 60_000) / 1000) * 1000;
  const boundary = new Date(Date.now() + 2 * 86_400_000);
  boundary.setUTCHours(3, 10, 0, 0);
  const cancelledEdition = await edition(
    operator,
    "Notice Calendar Session",
    firstStart,
    2,
  );
  const future = await edition(
    operator,
    "Crossing Midnight Sessions",
    boundary.getTime(),
    3,
  );
  const draft = await edition(
    operator,
    draftTitle,
    boundary.getTime() + 8 * 3600_000,
    1,
    false,
  );
  const booking = await mobileReserve(browser, fixture, owner, future);
  const cancelled = await reserve(
    operator,
    cancelledEdition.slots[0].id,
    fixture.operator.tracks.cancelled,
  );
  await post(operator, "/api/showcase/operations", {
    action: "cancel-performance",
    performanceId: cancelled.performancePublicId,
    reason: "schedule-change",
    requestId: randomUUID(),
  });
  await post(owner, `/api/tracks/${fixture.owner.tracks.withdrawn}/rights-withdrawal`, {
    requestId: randomUUID(),
  });
  await check(
    await owner.delete(`/api/tracks/${fixture.owner.tracks.removed}`),
    204,
    "Delete historical fixture recording",
  );
  await check(
    await follower.put(`/api/engagement/follows/${fixture.owner.publicId}`),
    200,
    "Follow artist",
  );
  await get(guest, `${publicApi}/editions/${draft.id}`, 404);
  await get(guest, `${publicApi}/${fixture.history.completed}`, 404);
  assert.equal(
    (await guest.get(coverPath(fixture.owner.tracks.removed))).status(),
    404,
  );

  const scheduled = await get(guest, `${publicApi}/${booking.performancePublicId}`);
  assert.equal(scheduled.trackPublicId, fixture.owner.tracks.future);
  assert.equal(scheduled.title, futureTitle);
  assert.equal(scheduled.status, "scheduled");
  assert.equal(scheduled.canEnter, false);
  assert.equal((await guest.get(playbackPath(scheduled.id))).status(), 404);
  const notice = await get(guest, `${publicApi}/${cancelled.performancePublicId}`);
  assert.equal(notice.status, "cancelled");
  assert.equal(notice.canEnter, false);
  assert.equal(notice.trackPublicId, null);
  assert.equal(notice.title, null);
  assert.equal((await guest.get(playbackPath(notice.id))).status(), 404);
  const interrupted = await get(guest, `${publicApi}/${fixture.history.interrupted}`);
  assert.equal(interrupted.status, "interrupted");
  assert.equal(interrupted.canEnter, false);
  assert.equal(interrupted.trackPublicId, null);
  assert.equal(interrupted.title, null);
  assert.equal((await guest.get(playbackPath(interrupted.id))).status(), 404);
  safePublic([scheduled, notice, interrupted], fixture);

  const privateRows = await get(owner, ownApi);
  assert.equal(privateRows.counts.completed, 2);
  assert.equal(privateRows.counts.cancelled, 1);
  assert.equal(privateRows.counts.interrupted, 1);
  assert.equal(privateRows.counts.scheduled, 1);
  const deleted = privateRows.items.find(({ id }) => id === fixture.history.completed);
  assert.ok(deleted);
  assert.equal(deleted.trackPublicId, null);
  assert.equal(deleted.title, null);
  assert.ok(!deleted.coverUrl);
  assert.ok(
    privateRows.items.every(
      ({ participationEvidence }) => participationEvidence === "unknown",
    ),
  );
  assert.ok(!JSON.stringify(privateRows).includes(deletedTitle));
  assert.doesNotMatch(
    JSON.stringify(privateRows),
    /listenerCount|listeningTime|audienceCount|fanConversion/,
  );
  const fanRows = await get(follower, ownApi);
  assert.deepEqual(fanRows.items, []);
  const forced = await follower.get(`${ownApi}?userId=${fixture.owner.userId}`);
  if (forced.ok()) assert.deepEqual((await forced.json()).items, []);
  else assert.equal(forced.status(), 400);
  return { future, draft, booking, cancelled, cancelledEdition, interrupted };
}

function calendarKey(instant, timeZone) {
  const parts = new Intl.DateTimeFormat("en", {
    timeZone,
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).formatToParts(new Date(instant));
  return ["year", "month", "day"]
    .map((key) => parts.find(({ type }) => type === key).value)
    .join("-");
}

async function browserPage(browser, size, timeZone = "America/New_York", storageState) {
  const [width, height] = size;
  return browser.newPage({
    viewport: { width, height },
    deviceScaleFactor: 1,
    isMobile: width === 390,
    hasTouch: width === 390,
    baseURL: base.origin,
    timezoneId: timeZone,
    storageState,
  });
}

async function mobileReserve(browser, fixture, api, publishedEdition) {
  const page = await browserPage(
    browser,
    viewports[3],
    "Asia/Seoul",
    fixture.owner.storage,
  );
  try {
    const slotId = publishedEdition.slots[0].id;
    const route = `/showcases/editions/${publishedEdition.id}`;
    await page.goto(route);
    await page.locator(`a[href="${bookingPage}?slot=${slotId}"]`).click();
    await page.waitForURL(
      (url) => url.pathname === bookingPage && url.searchParams.get("slot") === slotId,
    );
    const submit = page.getByRole("button", { name: "Reserve for free", exact: true });
    const form = page.locator("form").filter({ has: submit });
    await form.locator('select[name="edition"]').selectOption(publishedEdition.id);
    await form.locator('select[name="slot"]').selectOption(slotId);
    await form
      .locator('select[name="track"]')
      .selectOption(fixture.owner.tracks.future);
    await assertWidth(page, 390);
    await screenshot(page, "mobile-reservation-form-390x844.png", true);
    const change = page.waitForResponse(
      (response) =>
        new URL(response.url()).pathname === reservations &&
        response.request().method() === "POST",
    );
    await submit.click();
    await check(await change, 201, "Mobile initial reservation");
    const result = (await get(api, reservations)).reservations.find(
      (entry) => entry.slotId === slotId,
    );
    assert.ok(result);
    await page
      .locator(`[data-reservation-id="${result.id}"][data-booking-status="confirmed"]`)
      .waitFor();
    return result;
  } finally {
    await page.close();
  }
}

async function verifyLayout(browser, fixture, prepared, current) {
  const expectedGroups = {};
  for (const [profile, allowed] of [
    [fixture.operator, true],
    [fixture.follower, false],
  ]) {
    const check = await browserPage(
      browser,
      [1280, 800],
      "Asia/Seoul",
      profile.storage,
    );
    try {
      await check.goto("/showcases/manage");
      assert.equal(await check.getByTestId("operator-pulse").count(), allowed ? 1 : 0);
      assert.equal(await check.getByTestId("cleanup-history").count(), allowed ? 1 : 0);
      assert.equal(
        await check.getByTestId("weekly-connections").count(),
        allowed ? 1 : 0,
      );
      for (const field of [
        "weekly-rates",
        "weekly-delta",
        "opening-review",
        "voice-budget",
        "floor-count",
      ])
        assert.equal(await check.getByTestId(field).count(), allowed ? 1 : 0);
      if (allowed) {
        const budget = check.getByTestId("voice-budget");
        await budget.locator("summary").click();
        assert.match(await budget.textContent(), /0.480 Mbps/);
        await budget.getByLabel("Remaining GB").fill("0.10");
        assert.match(await budget.textContent(), /Over remaining traffic/);
        await budget.locator("summary").click();
        console.log("PASS operator-only rates and voice budget warning");
      }
      const activation = check.getByTestId("activation");
      assert.equal(await activation.count(), allowed ? 1 : 0);
      if (allowed) {
        assert.match(await activation.textContent(), /\d+ → \d+ → \d+/);
        console.log(
          "PASS operator-only grouped activation",
          await activation.locator("strong").textContent(),
        );
        const cleanups = await check.getByTestId("cleanup-history").textContent();
        assert.match(cleanups, /Scheduled.+\/ 37/);
        assert.match(cleanups, /Manual.+\/ 12/);
        assert.match(cleanups, /batch limit reached/);
        assert.match(
          await check.getByTestId("operator-readiness").textContent(),
          /Chat cleanup · 26h · Review/,
        );
        assert.equal(await check.getByTestId("weekly-pairs").textContent(), "1");
      }
      assert.equal(
        await check.getByTestId("operator-readiness").count(),
        allowed ? 1 : 0,
      );
      assert.equal(
        (await check.request.get("/api/showcase/operations")).status(),
        allowed ? 200 : 403,
      );
      if (!allowed)
        await check.getByText("Showcase operator access is required.").waitFor();
    } finally {
      await check.close();
    }
  }
  console.log("PASS operator metrics permission");
  for (const size of viewports) {
    const [width] = size;
    const timeZone = width === 390 ? "Asia/Seoul" : "America/New_York";
    const page = await browserPage(browser, size, timeZone);
    try {
      if (width === 390)
        await page.addInitScript(() => {
          Object.defineProperty(navigator, "share", {
            configurable: true,
            value: async ({ url }) => {
              window.lastShared = url;
            },
          });
        });
      await page.goto("/showcases");
      await page
        .getByRole("heading", { name: "Live & Upcoming", exact: true })
        .waitFor();
      await expectSingleRow(page, current.id, "live");
      const futureRow = row(page, prepared.booking.performancePublicId, "scheduled");
      const key = calendarKey(prepared.booking.startsAt, timeZone);
      await page
        .locator(`[data-schedule-date="${key}"]`)
        .filter({ has: futureRow })
        .waitFor();
      await expectSingleRow(page, prepared.booking.performancePublicId, "scheduled");
      expectedGroups[timeZone] = key;
      await assertIdleAudio(page);
      await assertWidth(page, width);
      await screenshot(
        page,
        `public-schedule-${size.join("x")}.png`,
        width === 390 || width === 1440,
      );
      await expectSingleRow(page, prepared.booking.performancePublicId, "scheduled");
      await futureRow
        .getByRole("link", { name: "View performance", exact: true })
        .click();
      await page.waitForURL(
        `**${performancePage(prepared.booking.performancePublicId)}`,
      );
      await expectSingleRow(page, prepared.booking.performancePublicId, "scheduled");
      assert.equal(
        await row(page, prepared.booking.performancePublicId, "scheduled")
          .getByRole("link", { name: "Enter venue", exact: true })
          .count(),
        0,
      );
      await assertIdleAudio(page);
      await assertWidth(page, width);
      if (width === 390 || width === 1440) {
        await screenshot(
          page,
          `public-performance-${size.join("x")}.png`,
          width === 390,
        );
      }
      if (width === 390) {
        await page.getByTestId("set-countdown").waitFor();
        await page.getByTestId("set-share").first().click();
        assert.equal(await page.evaluate(() => window.lastShared), page.url());
        const title = await page
          .locator('meta[property="og:title"]')
          .getAttribute("content");
        assert.ok(title.includes(" · "));
        console.log("PASS native share URL via browser stub and public metadata");
        await page.getByTestId("set-going").click();
        await page.reload();
        await page.locator('[data-testid="set-going"][aria-pressed="true"]').waitFor();
        for (const name of ["set-calendar", "poster-story", "poster-feed"]) {
          const download = page.waitForEvent("download");
          await page.getByTestId(name).click();
          const data = await readFile(await (await download).path());
          if (name === "set-calendar") {
            assert.match(data.toString(), /BEGIN:VALARM/);
            assert.ok(
              data
                .toString()
                .replaceAll("\r\n ", "")
                .includes(prepared.booking.performancePublicId),
            );
          } else {
            const img = await sharp(data).metadata();
            assert.deepEqual(
              [img.width, img.height],
              [1080, name === "poster-story" ? 1920 : 1350],
            );
          }
        }
        console.log("PASS mobile countdown, attendance, ICS, story and feed PNG");
      }
      await page.goto(`/showcases/editions/${prepared.future.id}`);
      await page
        .getByRole("heading", { name: prepared.future.title, exact: true })
        .waitFor();
      await assertWidth(page, width);
      if (width === 390 || width === 1440) {
        await screenshot(page, `public-edition-${size.join("x")}.png`, width === 390);
      }
    } finally {
      await page.close();
    }
  }
  assert.notEqual(expectedGroups["America/New_York"], expectedGroups["Asia/Seoul"]);

  for (const size of viewports) {
    const [width] = size;
    const timeZone = width === 390 ? "Asia/Seoul" : "America/New_York";
    for (const [route, title, storage] of [
      [artistPage(fixture.owner.publicId), "artist-schedule", undefined],
      ["/library", "library-schedule", fixture.follower.storage],
      ["/tracks", "studio-performances", fixture.owner.storage],
    ]) {
      const page = await browserPage(browser, size, timeZone, storage);
      try {
        await page.goto(route);
        if (route === "/tracks") {
          await page
            .getByRole("heading", { name: "My performances", exact: false })
            .waitFor();
          await expectSingleRow(page, fixture.history.completed, "completed");
          await expectSingleRow(page, fixture.history.interrupted, "interrupted");
          assert.equal(await page.getByText(deletedTitle, { exact: true }).count(), 0);
        } else {
          await page
            .getByRole("heading", { name: "Upcoming performances", exact: false })
            .waitFor();
        }
        await expectSingleRow(page, prepared.booking.performancePublicId, "scheduled");
        await assertWidth(page, width);
        if (width === 390 || width === 1440) {
          await screenshot(page, `${title}-${size.join("x")}.png`, true);
        }
      } finally {
        await page.close();
      }
    }
  }
  return expectedGroups;
}

async function verifyPlayingNavigation(browser, prepared, current) {
  const page = await browserPage(browser, viewports[0]);
  const requested = [];
  page.on("request", (entry) => {
    if (
      /\/api\/showcase\/performances\/[^/]+\/audio$/.test(new URL(entry.url()).pathname)
    )
      requested.push(entry.url());
  });
  try {
    await page.goto("/showcases");
    await expectSingleRow(page, current.id, "live");
    await assertIdleAudio(page);
    assert.deepEqual(requested, []);
    await page.getByRole("button", { name: "Join listening", exact: true }).click();
    await page.waitForFunction(
      ({ selector, id }) => {
        const audio = document.querySelector(selector);
        return (
          audio?.dataset.performanceId === id &&
          !audio.paused &&
          audio.currentTime > 0.2
        );
      },
      { selector: showcaseAudioSelector, id: current.id },
      { timeout: 5000 },
    );
    const before = await page.locator(showcaseAudioSelector).evaluate((audio) => {
      window.eScheduleOriginalAudio = audio;
      return { source: audio.currentSrc, time: audio.currentTime };
    });
    await row(page, prepared.booking.performancePublicId, "scheduled")
      .getByRole("link", { name: "View performance", exact: true })
      .click();
    await page.waitForURL(`**${performancePage(prepared.booking.performancePublicId)}`);
    await expectSingleRow(page, prepared.booking.performancePublicId, "scheduled");
    const after = await page.locator(showcaseAudioSelector).evaluate((audio) => ({
      source: audio.currentSrc,
      time: audio.currentTime,
      paused: audio.paused,
      sameElement: window.eScheduleOriginalAudio === audio,
    }));
    assert.equal(after.sameElement, true);
    assert.equal(after.source, before.source);
    assert.equal(after.paused, false);
    assert.ok(after.time >= before.time);
    assert.ok(
      requested.every((url) => new URL(url).pathname === playbackPath(current.id)),
    );

    await page.context().grantPermissions(["clipboard-read", "clipboard-write"]);
    await page.getByRole("button", { name: "Copy link", exact: true }).click();
    const copiedMessage = page.getByText("Link copied.", { exact: true });
    const shareInput = page.getByRole("textbox", { name: "Share link", exact: true });
    await copiedMessage.or(shareInput).first().waitFor();
    assert.equal(
      (await shareInput.count()) > 0
        ? await shareInput.inputValue()
        : await page.evaluate(() => navigator.clipboard.readText()),
      new URL(performancePage(prepared.booking.performancePublicId), base).href,
    );

    await page.goto(performancePage(prepared.cancelled.performancePublicId));
    const notice = row(page, prepared.cancelled.performancePublicId, "cancelled");
    await expectSingleRow(page, prepared.cancelled.performancePublicId, "cancelled");
    assert.equal(
      await notice.getByRole("link", { name: "Enter venue", exact: true }).count(),
      0,
    );
    await assertIdleAudio(page);
    await screenshot(page, "public-cancelled-performance-desktop-1440.png");
    await page.goto(performancePage(prepared.interrupted.id));
    await expectSingleRow(page, prepared.interrupted.id, "interrupted");
    await assertIdleAudio(page);
    await screenshot(page, "public-interrupted-performance-desktop-1440.png");
    await page.goto(performancePage(current.id));
    const active = row(page, current.id, "live");
    await expectSingleRow(page, current.id, "live");
    await active.getByRole("link", { name: "Enter venue", exact: true }).waitFor();
    await screenshot(page, "public-live-performance-desktop-1440.png");
    return {
      continuous: true,
      noAutoplay: true,
      copied: true,
      beforeSeconds: before.time,
      afterSeconds: after.time,
    };
  } finally {
    await page.close();
  }
}

async function mobileMove(browser, fixture, prepared, api) {
  const page = await browserPage(
    browser,
    viewports[3],
    "Asia/Seoul",
    fixture.owner.storage,
  );
  try {
    await page.goto("/tracks");
    const ownedRow = row(page, prepared.booking.performancePublicId, "scheduled");
    await expectSingleRow(page, prepared.booking.performancePublicId, "scheduled");
    await ownedRow
      .getByRole("link", { name: "Change reservation", exact: true })
      .click();
    await page.waitForURL(
      (url) =>
        url.pathname === bookingPage &&
        url.searchParams.get("reservation") === prepared.booking.id &&
        url.searchParams.get("action") === "change",
    );
    const form = page.locator("form").filter({
      has: page.getByRole("button", { name: "Confirm change", exact: true }),
    });
    await form.locator('select[name="edition"]').selectOption(prepared.future.id);
    await form.locator('select[name="slot"]').selectOption(prepared.future.slots[1].id);
    await form
      .locator('select[name="track"]')
      .selectOption(fixture.owner.tracks.future);
    await assertWidth(page, 390);
    await screenshot(page, "mobile-reservation-change-390x844.png", true);
    const write = page.waitForResponse(
      (response) =>
        new URL(response.url()).pathname === reservations &&
        response.request().method() === "POST",
    );
    await form.getByRole("button", { name: "Confirm change", exact: true }).click();
    await check(await write, 201, "Mobile reservation move");
    await page
      .locator(
        `[data-reservation-id="${prepared.booking.id}"][data-booking-status="rescheduled"]`,
      )
      .waitFor();
    // The navigation can release the old page's response body. Check durable server state independently.
    const { reservations: owned } = await get(api.owner, reservations);
    const anchor = owned.find(({ id }) => id === prepared.booking.id);
    const moved = owned.find(({ id }) => id === anchor?.replacementReservationId);
    assert.ok(moved);
    assert.equal(anchor.status, "rescheduled");
    assert.equal(moved.startsAt, prepared.future.slots[1].startsAt);
    await screenshot(page, "mobile-reservation-rescheduled-390x844.png", true);
    return moved;
  } finally {
    await page.close();
  }
}

async function verifyUpdatedPages(browser, fixture, prepared, replacement, api) {
  const view = await get(
    api.guest,
    `${publicApi}/${prepared.booking.performancePublicId}`,
  );
  assert.equal(view.status, "rescheduled");
  assert.equal(view.canEnter, false);
  assert.equal(view.trackPublicId, null);
  assert.ok(!JSON.stringify(view).includes(prepared.booking.id));
  const revised = await get(
    api.guest,
    `${publicApi}/${replacement.performancePublicId}`,
  );
  assert.equal(revised.status, "scheduled");
  assert.equal(revised.startsAt, replacement.startsAt);
  const privateRows = await get(api.owner, ownApi);
  assert.deepEqual(privateRows.counts, {
    scheduled: 1,
    live: 0,
    completed: 2,
    cancelled: 1,
    interrupted: 1,
    rescheduled: 1,
  });
  assert.ok(
    privateRows.items.every(
      ({ participationEvidence }) => participationEvidence === "unknown",
    ),
  );
  const openStage = await get(api.owner, `${ownApi}?kind=open-stage`);
  assert.ok(
    openStage.items.length > 0 &&
      openStage.items.every(({ kind }) => kind === "open-stage"),
  );
  const scheduledShowcase = await get(api.owner, `${ownApi}?kind=scheduled-showcase`);
  assert.ok(
    scheduledShowcase.items.length > 0 &&
      scheduledShowcase.items.every(({ kind }) => kind === "scheduled-showcase"),
  );
  safePublic([view, revised], fixture);

  for (const [route, storage] of [
    ["/showcases", undefined],
    [artistPage(fixture.owner.publicId), undefined],
    ["/library", fixture.follower.storage],
    ["/tracks", fixture.owner.storage],
  ]) {
    const page = await browserPage(browser, viewports[0], "America/New_York", storage);
    try {
      await page.goto(route);
      if (route === "/showcases") {
        await page
          .getByText("Local time · America/New_York", { exact: true })
          .waitFor();
      }
      await expectSingleRow(page, prepared.booking.performancePublicId, "rescheduled");
      await expectSingleRow(page, revised.id, "scheduled");
    } finally {
      await page.close();
    }
  }
  for (const route of ["/", "/discover"]) {
    const page = await browserPage(browser, viewports[0]);
    try {
      await page.goto(route);
      await page
        .locator(`a[href="${performancePage(revised.id)}"]`)
        .first()
        .waitFor();
      const oldLink = page.locator(`a[href="${performancePage(view.id)}"]`);
      if (await oldLink.count()) await expectSingleRow(page, view.id, "rescheduled");
    } finally {
      await page.close();
    }
  }
  return privateRows.counts;
}

async function exercise() {
  const fixture = await stored(fixturePath);
  const apis = {
    owner: await apiContext(fixture.owner.storage),
    operator: await apiContext(fixture.operator.storage),
    follower: await apiContext(fixture.follower.storage),
    guest: await apiContext(),
  };
  // A restart reopens the local PGlite archive. Record this separately
  // from the latency of the operator write and the 360s live set.
  const cold = Date.now();
  const ready = await apis.guest.get(publicApi, { timeout: 60000 });
  assert.equal(ready.status(), 200);
  await ready.dispose();
  console.log("Cold schedule read ms", Date.now() - cold);
  const browser = await chromium.launch({ channel: "chrome" });
  try {
    const prepared = await prepare(browser, fixture, apis);
    // Complete writes and slower setup before starting the time-limited real recording.
    await post(
      apis.operator,
      "/api/showcase/queue",
      { trackPublicId: fixture.operator.tracks.live, requestId: randomUUID() },
      201,
    );
    const session = await get(apis.guest, nowPath);
    assert.equal(session.track?.title, currentTitle);
    const current = await get(apis.guest, `${publicApi}/${session.track.id}`);
    assert.equal(current.status, "live");
    assert.equal(current.kind, "open-stage");
    assert.equal(current.canEnter, true);
    const publicSchedule = await get(apis.guest, publicApi);
    assert.equal(publicSchedule.items[0].id, current.id);
    assert.ok(
      publicSchedule.items.some(
        ({ id }) => id === prepared.booking.performancePublicId,
      ),
    );
    assert.ok(!JSON.stringify(publicSchedule).includes(draftTitle));
    assert.ok(!JSON.stringify(publicSchedule).includes(hiddenTitle));
    safePublic(publicSchedule, fixture);
    const artistSchedule = await get(
      apis.guest,
      `${publicApi}?artist=${fixture.owner.publicId}`,
    );
    assert.ok(
      artistSchedule.items.some(
        ({ id }) => id === prepared.booking.performancePublicId,
      ),
    );
    assert.ok(
      artistSchedule.items.every(
        ({ artistPublicId }) => artistPublicId === fixture.owner.publicId,
      ),
    );
    const continuity = await verifyPlayingNavigation(browser, prepared, current);
    console.log("Public details, no-autoplay and persistent playback passed.");
    const timeZones = await verifyLayout(browser, fixture, prepared, current);
    const replacement = await mobileMove(browser, fixture, prepared, apis);
    console.log("Four viewports and real mobile booking and change passed.");
    const counts = await verifyUpdatedPages(
      browser,
      fixture,
      prepared,
      replacement,
      apis,
    );
    console.log("Schedule/artist/library/Studio/home and Discover updates passed.");
    await save(proofPath, {
      fixture: "isolated loopback with original generated WAV and PNG fixtures",
      browser: browser.version(),
      viewports: viewports.map((size) => size.join("x")),
      responsivePages: [
        "public schedule",
        "performance",
        "edition",
        "artist",
        "library",
        "Studio",
      ],
      timeZones,
      continuity,
      counts,
      current,
      initial: prepared.booking,
      replacement,
      cancelled: prepared.cancelled.performancePublicId,
      draft: prepared.draft.id,
      privateHistory: fixture.history,
      publicPrivacy: true,
      uniqueVisibleTimelineRows: true,
      cancelledAudioDenied: true,
      unpublishedEditionDenied: true,
      deletedTrackMetadataRemoved: true,
      mobileReservationCreate: true,
      mobileReservationChange: true,
      uncollectedParticipation: "unknown",
    });
  } finally {
    await Promise.all([
      browser.close(),
      ...Object.values(apis).map((api) => api.dispose()),
    ]);
  }
}

async function restart() {
  const proof = await stored(proofPath);
  const fixture = await stored(fixturePath);
  const owner = await apiContext(fixture.owner.storage);
  const follower = await apiContext(fixture.follower.storage);
  const guest = await apiContext();
  const browser = await chromium.launch({ channel: "chrome" });
  try {
    assert.deepEqual((await get(owner, ownApi)).counts, proof.counts);
    assert.deepEqual((await get(follower, ownApi)).items, []);
    await get(guest, ownApi, 401);
    const moved = await get(
      guest,
      `${publicApi}/${proof.replacement.performancePublicId}`,
    );
    assert.equal(moved.startsAt, proof.replacement.startsAt);
    assert.equal(moved.status, "scheduled");
    assert.equal(
      (await get(guest, `${publicApi}/${proof.initial.performancePublicId}`)).status,
      "rescheduled",
    );
    assert.equal(
      (await get(guest, `${publicApi}/${proof.cancelled}`)).status,
      "cancelled",
    );
    await get(guest, `${publicApi}/editions/${proof.draft}`, 404);
    const page = await browserPage(
      browser,
      viewports[3],
      "Asia/Seoul",
      fixture.owner.storage,
    );
    try {
      await page.goto(bookingPage);
      const receipt = page.locator(`[data-reservation-id="${proof.replacement.id}"]`);
      await receipt
        .getByRole("button", { name: "Cancel reservation", exact: true })
        .click();
      const write = page.waitForResponse(
        (response) =>
          new URL(response.url()).pathname === reservations &&
          response.request().method() === "POST",
      );
      await receipt
        .getByRole("button", { name: "Confirm cancellation", exact: true })
        .click();
      await check(await write, 200, "Mobile reservation cancellation");
      await page
        .locator(
          `[data-reservation-id="${proof.replacement.id}"][data-booking-status="cancelled"]`,
        )
        .waitFor();
      await screenshot(page, "mobile-reservation-cancelled-390x844.png", true);
    } finally {
      await page.close();
    }
    const { counts } = await get(owner, ownApi);
    assert.deepEqual(counts, {
      ...proof.counts,
      scheduled: 0,
      cancelled: proof.counts.cancelled + 1,
    });
    assert.equal(
      (await get(guest, `${publicApi}/${proof.replacement.performancePublicId}`))
        .status,
      "cancelled",
    );
    assert.equal(
      (await guest.get(playbackPath(proof.replacement.performancePublicId))).status(),
      404,
    );
    await save(proofPath, {
      ...proof,
      restart: true,
      mobileReservationCancel: true,
      countsAfterCancellation: counts,
    });
  } finally {
    await Promise.all([
      owner.dispose(),
      follower.dispose(),
      guest.dispose(),
      browser.close(),
    ]);
  }
}

const phases = { setup, seed: seedExpiredHistory, exercise, restart };
assert.ok(Object.hasOwn(phases, phase));
await mkdir(figureFolder, { recursive: true });
await phases[phase]();
