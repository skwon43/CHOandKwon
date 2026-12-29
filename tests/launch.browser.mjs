import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { readFile } from "node:fs/promises";
import { chromium, expect } from "playwright/test";
import sharp from "sharp";
import {
  browserTestBase,
  fixtureWav,
  requireIsolatedShowcaseOrigin,
} from "./showcase-browser-fixture.mjs";

const base = browserTestBase(process.argv[2]);
requireIsolatedShowcaseOrigin(base);
const url = (p) => new URL(p, base).href;
const headers = { Origin: base.origin };
const browser = await chromium.launch({ channel: "chrome" });
try {
  const artist = await browser.newPage({ viewport: { width: 1280, height: 720 } });
  const fan = await browser.newPage({
    viewport: { width: 390, height: 844 },
    hasTouch: true,
    isMobile: true,
  });
  const errors = [];
  for (const page of [fan, artist]) page.on("pageerror", (e) => errors.push(e.message));
  const r = await artist.request.post(url("/api/auth/sign-up/email"), {
    headers,
    data: {
      email: `${randomUUID()}@example.test`,
      name: "Launch artist",
      password: `${randomUUID()}!01`,
    },
  });
  assert.equal(r.status(), 200);
  await fan.goto(base.href);
  const eventId = randomUUID(),
    startsAt = new Date(Date.now() + 300000).toISOString();
  const eventUrl = `**/api/showcase/schedule/${eventId}`;
  await fan.route(eventUrl, (route) =>
    route.fulfill({
      json: {
        id: eventId,
        startsAt,
        artistName: "Reminder artist",
        status: "scheduled",
      },
    }),
  );
  await fan.evaluate(
    ({ eventId, startsAt }) => {
      localStorage.setItem(`kc:attend:${eventId}`, startsAt);
    },
    { eventId, startsAt },
  );
  await fan.reload();
  await expect(fan.getByTestId("set-reminder")).toContainText("Reminder artist", {
    timeout: 12000,
  });
  await fan.getByTestId("set-reminder").getByRole("button").click();
  await fan.reload();
  await fan
    .getByRole("link", { name: "Listen as a guest", exact: true })
    .first()
    .waitFor();
  assert.equal(await fan.getByTestId("set-reminder").count(), 0);
  await fan.unroute(eventUrl);
  console.log("PASS upcoming reminder using fixture and tab deduplication");
  await fan
    .getByRole("link", { name: "Listen as a guest", exact: true })
    .first()
    .click();
  await fan.getByTestId("listen-room").filter({ hasText: "STANDBY" }).waitFor();
  assert.equal((await fan.request.get(url("/api/venue/world"))).status(), 401);
  assert.equal(
    await fan.locator('[data-playback-engine="showcase"]').evaluate((a) => a.paused),
    true,
  );
  const upload = await artist.request.post(url("/api/tracks"), {
    headers,
    multipart: {
      title: "Opening night",
      rightsConfirmed: "true",
      contentType: "human",
      file: { name: "stage.wav", mimeType: "audio/wav", buffer: fixtureWav(24) },
    },
  });
  assert.equal(upload.status(), 201);
  await fan.reload();
  await expect(fan.getByTestId("room-discovery")).toContainText("Opening night", {
    timeout: 12000,
  });
  const queued = await artist.request.post(url("/api/showcase/queue"), {
    headers,
    data: { trackPublicId: (await upload.json()).publicId },
  });
  assert.equal(queued.status(), 201);
  const id = (await (await fan.request.get(url("/api/showcase/session"))).json()).track
    .id;
  await fan.getByTestId("listen-now").click();
  await fan.waitForFunction(() => {
    const a = document.querySelector('[data-playback-engine="showcase"]');
    return !a.paused && a.currentTime > 0;
  });
  assert.ok(
    await fan.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1),
  );
  console.log(
    "PASS guest listening, protected floor, mobile layout",
    browser.version(),
  );
  const recap = url(`/api/engagement/performances/${id}?recap=1`);
  assert.equal((await fan.request.get(recap)).status(), 401);
  const post = await artist.request.post(url("/api/showcase/live"), {
    headers,
    data: {
      type: "reaction",
      senderId: randomUUID(),
      performanceId: id,
      reaction: "clap",
      displayName: "Listener",
    },
  });
  assert.equal(post.status(), 403);
  for (let i = 0; i < 2; i++) {
    const listener = { ...headers, "x-kc-voice-key": randomUUID() };
    const initial = await fan.request.get(
      url(`/api/showcase/live?performanceId=${id}&after=0`),
      { headers: listener },
    );
    assert.equal(initial.status(), 200);
    const applause = await fan.request.post(url("/api/showcase/live"), {
      headers: listener,
      data: {
        type: "reaction",
        senderId: (await initial.json()).connectionId,
        performanceId: id,
        reaction: "clap",
        displayName: "Listener",
      },
    });
    assert.equal(applause.status(), 201, await applause.text());
  }
  await fan
    .getByTestId("listen-room")
    .filter({ hasText: "STANDBY" })
    .waitFor({ timeout: 40000 });
  await artist.goto(url("/tracks"));
  await artist.getByTestId("load-result").first().click();
  await expect(artist.getByTestId("recap")).toContainText("NEW FOLLOWS");
  await expect(artist.getByTestId("reaction-graph").locator("li")).toHaveCount(8);
  const result = await (await artist.request.get(recap)).json();
  assert.equal(result.totals.reactions, 2);
  assert.equal(
    result.totals.bins.reduce((a, b) => a + b, 0),
    2,
  );
  console.log("PASS artist discovery, live handshake and private 8-bin results");
  const download = artist.waitForEvent("download");
  await artist.getByTestId("poster-story").first().click();
  const img = await sharp(await readFile(await (await download).path())).metadata();
  assert.deepEqual([img.width, img.height], [1080, 1920]);
  console.log("PASS owner results PNG and access controls");
  assert.deepEqual(errors, []);
} finally {
  await browser.close();
}
