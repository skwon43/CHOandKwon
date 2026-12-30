import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { readFile } from "node:fs/promises";
import { chromium, expect } from "playwright/test";
import {
  browserTestBase,
  requireIsolatedShowcaseOrigin,
} from "./showcase-browser-fixture.mjs";

const base = browserTestBase(process.argv[2]);
requireIsolatedShowcaseOrigin(base);
const url = (path) => new URL(path, base).href;
const headers = { Origin: base.origin };
const browser = await chromium.launch({ channel: "chrome" });
const token = randomUUID().slice(0, 8);
const artistName = "Stage guest";
const artist = await browser.newPage();
const audienceContext = await browser.newContext({
  viewport: { width: 390, height: 844 },
  reducedMotion: "reduce",
});
const fan = await audienceContext.newPage();
const button = (target, name) => target.getByRole("button", { name, exact: true });
const tour = (page) => page.getByTestId("world-venue-tour");
const alert = fan.getByTestId("follow-live-alert");

async function register(page, role, name) {
  page.setDefaultTimeout(18000);
  await page.goto(url("/auth"));
  await page.getByRole("tab", { name: "Create account" }).click();
  await page.getByLabel("Display name").fill(name);
  await page.getByLabel("Email").fill(`journey-${role}-${token}@example.test`);
  await page.getByLabel("Password").fill(`LocalFirstShow!${token}`);
  await button(page, "Create account").click();
  await page.waitForURL("**/profile");
  await page.goto(url("/venue"));
  await tour(page).waitFor();
}

async function upload() {
  const original = await readFile(
    new URL("../public/audio/basement-signal.wav", import.meta.url),
  );
  const wav = original.subarray(0, 44 + original.readUInt32LE(28) * 25);
  wav.writeUInt32LE(wav.length - 8, 4);
  wav.writeUInt32LE(wav.length - 44, 40);
  const response = await artist.request.post(url("/api/tracks"), {
    headers,
    multipart: {
      title: "Twenty five",
      contentType: "human",
      rightsConfirmed: "true",
      file: { name: "local.wav", mimeType: "audio/wav", buffer: wav },
    },
  });
  assert.equal(response.status(), 201);
  return (await response.json()).publicId;
}

async function queue(trackPublicId) {
  const response = await artist.request.post(url("/api/showcase/queue"), {
    headers,
    data: { trackPublicId },
  });
  assert.equal(response.status(), 201);
  const session = await (await artist.request.get(url("/api/showcase/session"))).json();
  return session.track.id;
}

try {
  await register(artist, "artist", artistName);
  const chat = artist.getByTestId("world-chat");
  for (const [width, height] of [
    [1280, 720],
    [1440, 900],
    [960, 540],
  ]) {
    await artist.setViewportSize({ width, height });
    if (height === 540) {
      await expect(chat).toBeHidden();
      await artist.getByTestId("world-panel-chat").click();
      await expect(chat).toBeVisible();
      await expect(tour(artist)).toBeHidden();
      await artist.getByTestId("world-panel-chat").click();
    } else {
      await expect(chat).toBeVisible();
    }
    await button(tour(artist), "Skip").click({ trial: true, timeout: 4000 });
  }
  await button(tour(artist), "Skip").click();
  await artist.setViewportSize({ width: 1280, height: 720 });
  await register(fan, "fan", "Stage listener");
  await button(tour(fan), "Next").click();
  await expect(tour(fan)).toContainText("Participants");
  await button(tour(fan), "Next").click();
  await button(tour(fan), "Done").click();
  await fan.reload();
  await fan.getByTestId("world-panel-help").click();
  await button(fan, "Replay venue tour").click();
  await button(tour(fan), "Skip").click();
  await fan.reload();
  await expect(fan.getByTestId("world-hud-status")).toContainText("Connected", {
    timeout: 15000,
  });
  await expect(tour(fan)).toHaveCount(0);
  await button(fan, "Join listening").click();
  console.log("Guide complete, skip, replay and persistence", browser.version());

  const track = await upload();
  const cue = fan.getByTestId("set-cue");
  const start = Date.now() + 9500;
  const next = {
    id: randomUUID(),
    artistPublicId: randomUUID(),
    artistName: "Soundcheck",
    title: "Ten seconds",
    durationSeconds: 12,
    startsAt: new Date(start).toISOString(),
    endsAt: new Date(start + 12000).toISOString(),
    status: "scheduled",
  };
  const timeline = "**/api/showcase/session";
  await artist.route(timeline, async (route) => {
    const response = await route.fetch();
    const json = await response.json();
    await route.fulfill({ response, json: { ...json, schedule: [next] } });
  });
  const counter = artist.getByTestId("stage-countdown");
  await expect(counter).toBeVisible({ timeout: 5500 });
  await expect(counter).toContainText("Soundcheck");
  const before = await counter.textContent();
  await expect(counter).not.toHaveText(before, { timeout: 2500 });
  await artist.unroute(timeline);
  await expect(counter).toHaveCount(0, { timeout: 4000 });
  console.log("PASS scheduled countdown and removal using timeline fixture");
  const id = await queue(track);
  await expect(cue).toHaveAttribute("data-start", "true", { timeout: 10000 });
  await expect(cue).toContainText(artistName);
  const stats = url(`/api/engagement/performances/${id}`);
  const anon = await browser.newContext();
  assert.equal((await anon.request.get(stats)).status(), 401);
  assert.equal((await anon.request.get(url("/api/engagement/on-stage"))).status(), 401);
  assert.equal((await anon.request.get(`${stats}?recap=1`)).status(), 401);
  assert.equal((await fan.request.get(`${stats}?recap=1`)).status(), 404);
  await anon.close();
  assert.equal((await fan.request.get(stats)).status(), 404);
  assert.deepEqual(await (await artist.request.get(stats)).json(), { newFollowers: 0 });
  await expect(artist.getByTestId("set-room")).toHaveText("1", { timeout: 10000 });
  await expect(fan.getByTestId("world-set-stats")).toHaveCount(0);
  const follow = fan.getByTestId("world-stage-follow");
  await follow.click();
  await expect(follow).toHaveAttribute("aria-pressed", "true");
  assert.deepEqual(
    await (await fan.request.get(url("/api/engagement/on-stage"))).json(),
    { live: null },
  );
  await fan.getByTestId("world-panel-schedule").click();
  await fan.getByRole("button", { name: /Applause/ }).click();
  await fan.getByTestId("world-dock-close").click();
  await expect(artist.getByTestId("set-reactions")).toHaveText("1", { timeout: 8000 });
  await expect(artist.getByTestId("set-follows")).toHaveText("1", { timeout: 13000 });
  console.log("Stats audience 1, applause 1, active new follows 1, access 401/404");
  const recap = fan.getByTestId("world-after-show");
  await expect(recap).toContainText(artistName, { timeout: 30000 });
  await expect(cue).toHaveAttribute("data-start", "false");
  await expect(cue).toContainText(artistName);
  console.log("PASS opening and closing cues");
  await expect(recap).toContainText("No next set announced yet.");
  await expect(artist.getByTestId("world-after-show")).toHaveCount(0);
  await expect(
    artist.getByTestId("artist-after-show").getByRole("link"),
  ).toHaveAttribute("href", "/tracks#my-performances", { timeout: 6000 });
  await expect(artist.getByTestId("world-set-stats")).toHaveCount(0, { timeout: 5000 });
  const summary = await (await artist.request.get(`${stats}?recap=1`)).json();
  assert.equal(summary.newFollowers, 1);
  assert.equal(summary.totals.peak, 1);
  assert.equal(summary.totals.reactions, 1);
  assert.deepEqual(Object.keys(summary).sort(), [
    "artistName",
    "artistPublicId",
    "newFollowers",
    "totals",
  ]);
  console.log("PASS private artist recap", summary.totals);
  const recapFollow = recap.getByTestId("world-stage-follow");
  await recapFollow.click();
  await expect(recapFollow).toHaveAttribute("aria-pressed", "false");
  await recapFollow.click();
  await expect(recapFollow).toHaveAttribute("aria-pressed", "true");
  await button(recap, "Dismiss").click();
  assert.deepEqual(await (await artist.request.get(stats)).json(), { newFollowers: 0 });
  console.log("Real end, post-set unfollow/refollow, later follows excluded");

  const id2 = await queue(track);
  assert.notEqual(id2, id);
  try {
    await expect(alert).toContainText(artistName, { timeout: 10000 });
  } catch (error) {
    // Separate timeline changes, API eligibility and alert rendering on failure.
    const api = await fan.request.get(url("/api/engagement/on-stage"));
    const timeline = await fan.request.get(url("/api/showcase/session"));
    console.error("Follow alert diagnostics", {
      eligible: api.ok() && (await api.json()).live?.id === id2,
      active: timeline.ok() && (await timeline.json()).track?.id === id2,
      seen: await fan.evaluate((id) => Object.values(sessionStorage).includes(id), id2),
      card: await fan.getByTestId("world-stage-card").textContent(),
    });
    throw error;
  }
  await expect(artist.getByTestId("follow-live-alert")).toHaveCount(0);
  await expect(artist.getByTestId("set-follows")).toHaveText("0");
  await button(alert, "Dismiss").click();
  await fan.reload();
  await expect(fan.getByTestId("world-stage-follow")).toHaveAttribute(
    "aria-pressed",
    "true",
    { timeout: 10000 },
  );
  await expect(alert).toHaveCount(0);
  const library = await audienceContext.newPage();
  await library.goto(url("/library"));
  const outside = library.getByTestId("follow-live-alert");
  await expect(outside).toContainText(artistName, { timeout: 10000 });
  await expect(outside.getByRole("link")).toHaveAttribute("href", "/venue");
  const checked = library.waitForResponse(
    (response) => new URL(response.url()).pathname === "/api/engagement/on-stage",
  );
  await library.reload();
  await checked;
  await expect(library.getByTestId("follow-live-alert")).toHaveCount(0);
  await library.close();
  console.log("Followed set alert once per tab, library link, counters reset");

  // Open Stage only allows one active appearance per artist. Simulate a future booking.
  const future = randomUUID();
  const startsAt = new Date(Date.now() + 3600000).toISOString();
  await fan.route("**/api/showcase/schedule?artist=*", (route) => {
    const artistPublicId = new URL(route.request().url()).searchParams.get("artist");
    return route.fulfill({
      json: {
        items: [
          { status: "cancelled", artistPublicId, id: randomUUID(), startsAt },
          { status: "scheduled", artistPublicId, id: future, startsAt },
        ],
      },
    });
  });
  const booking = recap.getByRole("link", { name: /Next set/ });
  await expect(booking).toHaveAttribute("href", `/showcases/performances/${future}`, {
    timeout: 32000,
  });
  await expect(booking.locator("time")).toHaveAttribute("datetime", startsAt);
  console.log(
    "Simulated future booking after real second set, cancelled entry skipped",
  );
} finally {
  await browser.close();
}
