import assert from "node:assert/strict";
import { readFile, writeFile } from "node:fs/promises";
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
const reportPath = process.env.KC_SHOWCASE_HISTORY_REPORT;
assert.ok(reportPath, "Provide an isolated report path.");
const phase = process.argv[3];
const ownerEmail = "history-owner@example.test";
const secondEmail = "history-second@example.test";
const password = "LocalShowcaseHistory!1";
const firstTitle = "History fixture first";
const secondTitle = "History fixture second";
const updatedTitle = "History fixture renamed";
const updatedArtist = "History fixture artist renamed";
const sessionPath = "/api/showcase/session";

const trackPath = (id) => `/api/tracks/${id}`;
const audioPath = (id) => `/api/showcase/performances/${id}/audio`;

async function client() {
  return request.newContext({
    baseURL: base.origin,
    extraHTTPHeaders: { Origin: base.origin },
    maxRedirects: 0,
  });
}

async function register(api, email, name) {
  const response = await api.post("/api/auth/sign-up/email", {
    data: { email, password, name },
  });
  assert.equal(response.status(), 200);
}

async function readJson(api, path) {
  const response = await api.get(path);
  assert.equal(response.status(), 200, `GET ${path}`);
  return response.json();
}

function fixtureWav(seconds) {
  const rate = 8_000;
  const samples = rate * seconds;
  const bytes = Buffer.alloc(44 + 2 * samples);
  bytes.write("RIFF", 0);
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
  bytes.writeUInt32LE(samples * 2, 40);
  for (let sample = 0; sample < samples; sample++) {
    const amplitude = Math.sin((2 * Math.PI * 220 * sample) / rate) * 400;
    bytes.writeInt16LE(Math.round(amplitude), 44 + sample * 2);
  }
  return bytes;
}

async function upload(api, title, seconds) {
  const response = await api.post("/api/tracks", {
    multipart: {
      title,
      contentType: "human",
      rightsConfirmed: "true",
      file: {
        name: "history-fixture.wav",
        mimeType: "audio/wav",
        buffer: fixtureWav(seconds),
      },
    },
  });
  assert.equal(response.status(), 201);
  return (await response.json()).publicId;
}

async function queue(api, trackPublicId) {
  return api.post("/api/showcase/queue", { data: { trackPublicId } });
}

async function waitForPlayback(page, id) {
  await page.waitForFunction(
    ({ selector, source }) => {
      const audio = document.querySelector(selector);
      return (
        audio instanceof HTMLAudioElement &&
        audio.currentSrc === source &&
        audio.currentTime > 0.05 &&
        !audio.paused
      );
    },
    { selector: showcaseAudioSelector, source: new URL(audioPath(id), base).href },
    { timeout: 30_000 },
  );
}

function save(report) {
  return writeFile(reportPath, `${JSON.stringify(report, null, 2)}\n`);
}

async function schedule() {
  const owner = await client();
  const second = await client();
  const browser = await chromium.launch({ channel: "msedge" });
  try {
    assert.equal((await readJson(owner, "/api/venue/identity")).mode, "local");
    assert.deepEqual((await readJson(owner, sessionPath)).schedule, []);
    await register(owner, ownerEmail, "History fixture owner");
    await register(second, secondEmail, "History fixture second artist");
    const firstTrack = await upload(owner, firstTitle, 15);
    const secondTrack = await upload(second, secondTitle, 8);

    const viewer = await browser.newPage({ baseURL: base.origin });
    await viewer.goto(new URL("/venue", base).href);
    assert.equal((await queue(owner, firstTrack)).status(), 201);
    assert.equal((await queue(second, secondTrack)).status(), 201);
    const initial = await readJson(viewer.request, sessionPath);
    const [first, next] = initial.schedule;
    assert.equal(first.status, "live");
    assert.equal(next.status, "scheduled");
    assert.equal(next.startsAt, first.endsAt);

    assert.equal((await owner.delete(trackPath(firstTrack))).status(), 409);
    assert.equal((await second.delete(trackPath(secondTrack))).status(), 409);
    assert.equal((await viewer.request.get(audioPath(next.id))).status(), 404);
    await viewer.getByRole("button", { name: "Join listening", exact: true }).click();
    await waitForPlayback(viewer, first.id);
    await waitForPlayback(viewer, next.id);
    assert.equal((await viewer.request.get(audioPath(first.id))).status(), 404);

    const trackUpdate = await owner.put(trackPath(firstTrack), {
      data: { title: updatedTitle, contentType: "human", rightsConfirmed: true },
    });
    assert.equal(trackUpdate.status(), 200);
    const artistUpdate = await owner.put("/api/profile", {
      data: {
        displayName: "History fixture owner",
        artistName: updatedArtist,
        bio: "",
        location: "",
        timeZone: "UTC",
        preferredLocale: "en",
      },
    });
    assert.equal(artistUpdate.status(), 200);
    assert.equal((await queue(owner, firstTrack)).status(), 201);
    const replaySession = await readJson(viewer.request, sessionPath);
    const replay = replaySession.schedule.find((entry) => entry.title === updatedTitle);
    assert.ok(replay);
    assert.notEqual(replay.id, first.id);
    assert.equal(replay.artistName, updatedArtist);
    assert.equal(replay.startsAt, next.endsAt);
    await waitForPlayback(viewer, replay.id);
    await viewer.close();

    // Leave the final performance unpolled after its scheduled time expires.
    await delay(Math.max(0, Date.parse(replay.endsAt) - Date.now()) + 250);
    await save({
      browser: browser.version(),
      trackPublicId: firstTrack,
      secondTrackPublicId: secondTrack,
      performances: [first, next, replay].map(({ id, startsAt, endsAt }) => ({
        id,
        startsAt,
        endsAt,
      })),
      expiredWhileUnpolled: replay.id,
    });
  } finally {
    await browser.close();
    await second.dispose();
    await owner.dispose();
  }
}

async function readSnapshot() {
  const snapshotPath = process.env.KC_DATABASE_FILE;
  assert.ok(snapshotPath, "Read a stopped test server's explicit snapshot.");
  const database = new PGlite({
    loadDataDir: new Blob([await readFile(snapshotPath)]),
  });
  try {
    const { rows } = await database.query(
      `SELECT p.id AS "internalId", p.public_id AS id,
              p.showcase_id AS "showcaseId", p.position,
              p.starts_at AS "startsAt", p.ends_at AS "endsAt", p.status,
              t.public_id AS "trackPublicId"
         FROM performances p LEFT JOIN tracks t ON t.id = p.track_id
        ORDER BY p.position`,
    );
    return rows.map((row) => ({
      ...row,
      startsAt: new Date(row.startsAt).toISOString(),
      endsAt: new Date(row.endsAt).toISOString(),
    }));
  } finally {
    await database.close();
  }
}

async function deleteAfterExpiry(report) {
  const owner = await client();
  const guest = await client();
  try {
    const login = await owner.post("/api/auth/sign-in/email", {
      data: { email: ownerEmail, password },
    });
    assert.equal(login.status(), 200);
    for (const { id } of report.performances) {
      assert.equal((await guest.get(audioPath(id))).status(), 404);
    }
    assert.equal(
      (await owner.get(`${trackPath(report.trackPublicId)}/audio`)).status(),
      200,
    );
    assert.equal((await owner.delete(trackPath(report.trackPublicId))).status(), 204);
    assert.equal(
      (await owner.get(`${trackPath(report.trackPublicId)}/audio`)).status(),
      404,
    );
    assert.equal(
      (await guest.get(audioPath(report.expiredWhileUnpolled))).status(),
      404,
    );

    const raceTrack = await upload(owner, "History fixture race", 8);
    const [queued, removed] = await Promise.all([
      queue(owner, raceTrack),
      owner.delete(trackPath(raceTrack)),
    ]);
    const pair = `${queued.status()}/${removed.status()}`;
    assert.ok(
      ["201/409", "404/204"].includes(pair),
      `Unexpected queue/delete result ${pair}`,
    );
    await save({ ...report, afterDelete: { raceTrack, pair } });
  } finally {
    await guest.dispose();
    await owner.dispose();
  }
}

async function verifyRestart(report) {
  const guest = await client();
  try {
    for (const { id } of report.performances) {
      assert.equal((await guest.get(audioPath(id))).status(), 404);
    }
    assert.equal(
      (await guest.get(`/api/tracks/public/${report.trackPublicId}`)).status(),
      404,
    );
  } finally {
    await guest.dispose();
  }
}

if (phase === "schedule") {
  await schedule();
} else {
  const report = JSON.parse(await readFile(reportPath, "utf8"));
  if (phase === "before-delete") {
    const before = await readSnapshot();
    assert.equal(before.length, report.performances.length);
    for (const [index, expected] of report.performances.entries()) {
      const row = before[index];
      assert.equal(row.id, expected.id);
      assert.equal(row.startsAt, expected.startsAt);
      assert.equal(row.endsAt, expected.endsAt);
      assert.equal(row.showcaseId, "community");
    }
    assert.deepEqual(
      before.map((row) => row.status),
      ["completed", "completed", "live"],
    );
    assert.deepEqual(
      before.map((row) => row.trackPublicId),
      [report.trackPublicId, report.secondTrackPublicId, report.trackPublicId],
    );
    await save({ ...report, before });
  } else if (phase === "delete") {
    await deleteAfterExpiry(report);
  } else if (phase === "restart") {
    await verifyRestart(report);
  } else {
    assert.equal(phase, "after-restart", "Specify a history verification phase.");
    const after = await readSnapshot();
    const expected = report.before.map((row) => ({
      ...row,
      status: "completed",
      trackPublicId:
        row.trackPublicId === report.trackPublicId ? null : row.trackPublicId,
    }));
    assert.deepEqual(after.slice(0, expected.length), expected);
    const queued = report.afterDelete.pair === "201/409";
    const race = after.find(
      (row) => row.trackPublicId === report.afterDelete.raceTrack,
    );
    assert.equal(Boolean(race), queued);
    assert.equal(after.length, expected.length + Number(queued));
    await save({ ...report, after, restartedAndVerified: true });
    console.log(
      JSON.stringify({
        browser: report.browser,
        comparedPerformances: expected.length,
        deletedTrackPerformanceCount: 2,
        statusAfterUnpolledExpiryAndDelete: expected.at(-1).status,
        queueDeleteRace: report.afterDelete.pair,
        persistedAfterRestart: true,
      }),
    );
  }
}
