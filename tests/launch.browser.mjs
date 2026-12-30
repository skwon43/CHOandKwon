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
const browser = await chromium.launch({
  channel: "chrome",
  args: ["--use-fake-device-for-media-stream", "--use-fake-ui-for-media-stream"],
});
try {
  const artist = await browser.newPage({ viewport: { width: 1280, height: 720 } });
  const fan = await browser.newPage({
    viewport: { width: 390, height: 844 },
    hasTouch: true,
    isMobile: true,
  });
  for (const page of [fan, artist]) page.setDefaultTimeout(15000);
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
  // Install the saved attendance before hydration so navigation cannot consume the alert.
  await fan.addInitScript(
    ({ eventId, startsAt }) => {
      localStorage.setItem(`kc:attend:${eventId}`, startsAt);
    },
    { eventId, startsAt },
  );
  await fan.goto(base.href);
  await expect(fan.getByRole("link", { name: /Play my first set/ })).toHaveAttribute(
    "href",
    "/tracks?guide=first",
  );
  const firstSet = fan.getByRole("link", { name: /Play my first set/ });
  await expect(firstSet).toBeVisible();
  assert.ok(
    await firstSet.evaluate((el) => {
      const bg = getComputedStyle(el).backgroundColor;
      return (
        bg !== "transparent" &&
        bg !== "rgba(0, 0, 0, 0)" &&
        el.getBoundingClientRect().height >= 44
      );
    }),
    "First set needs a background over the moving stage",
  );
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
  await fan.route(
    "**/api/discovery/tracks",
    (route) => route.fulfill({ status: 503 }),
    { times: 1 },
  );
  await fan.reload();
  await fan.getByTestId("discovery-retry").getByRole("button").click();
  await expect(fan.getByTestId("room-discovery")).toContainText("Opening night", {
    timeout: 12000,
  });
  const artistLink = await fan
    .getByTestId("room-discovery")
    .locator('a[href^="/discover/artists/"]')
    .first()
    .getAttribute("href");
  const own = (await upload.json()).publicId;
  await artist.goto(url("/profile"));
  await artist.locator('[name="genre"]').fill("UK garage");
  await artist.locator('[name="featuredTrackId"]').selectOption(own);
  await artist.locator('[name="instagram"]').fill("@first.stage");
  const saved = artist.waitForResponse(
    (r) => r.url() === url("/api/profile") && r.request().method() === "PUT",
  );
  await artist.getByRole("button", { name: "Save profile" }).click();
  assert.equal((await saved).status(), 200);
  const other = await browser.newPage();
  assert.equal(
    (await other.request.put(url("/api/profile"), { headers, data: {} })).status(),
    401,
  );
  assert.equal(
    (
      await other.request.post(url("/api/auth/sign-up/email"), {
        headers,
        data: {
          email: `${randomUUID()}@example.test`,
          name: "Other act",
          password: `LocalOnly!9${randomUUID()}`,
        },
      })
    ).status(),
    200,
  );
  // Character count is below the byte cap. The UTF-8 payload is over 8 KiB.
  const oversized = await other.request.put(url("/api/profile"), {
    headers,
    data: { bio: "가".repeat(3000) },
  });
  assert.equal(oversized.status(), 413);
  const stolen = await other.request.put(url("/api/profile"), {
    headers,
    data: {
      displayName: "Unwanted",
      artistName: "",
      bio: "",
      location: "",
      timeZone: "UTC",
      preferredLocale: "en",
      spotlight: {
        featuredTrackId: own,
        instagram: "",
        youtube: "",
        soundcloud: "",
        genre: "",
      },
    },
  });
  assert.equal(stolen.status(), 400);
  assert.notEqual(
    (await (await other.request.get(url("/api/profile"))).json()).displayName,
    "Unwanted",
  );
  await other.close();
  const help = await browser.newPage({ viewport: { width: 390, height: 844 } });
  await help.goto(url("/tracks?guide=first"));
  assert.equal(new URL(help.url()).searchParams.get("returnTo"), "/tracks?guide=first");
  await help.goto(url("/support"));
  await expect(help.getByRole("heading", { name: "Community guide" })).toBeVisible();
  await help.addInitScript(() => {
    Object.defineProperty(navigator, "share", {
      configurable: true,
      value: async (data) => {
        window.mockShare = data;
      },
    });
  });
  await help.goto(url(`${artistLink}?from=private`));
  await expect(help.getByTestId("artist-pick")).toContainText("Opening night");
  await expect(help.getByRole("link", { name: /Instagram/ })).toHaveAttribute(
    "href",
    "https://www.instagram.com/first.stage",
  );
  console.log(
    "PASS featured original, 8 KiB body limit, cross-account refusal and public links",
  );
  await help.getByTestId("artist-invite").locator("summary").click();
  await expect(help.getByTestId("artist-qr")).toBeVisible();
  await expect(help.getByTestId("artist-qr")).toHaveAccessibleName(
    "Artist profile QR code",
  );
  await expect(help.getByTestId("artist-qr").locator("title")).toHaveCount(0);
  assert.ok(
    await help.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1),
    "mobile QR overflow",
  );
  await help.getByTestId("artist-invite").getByTestId("set-share").click();
  assert.equal(await help.evaluate(() => window.mockShare.url), url(artistLink));
  // A saved pin must not keep a deactivated song public.
  const artistApi = url(`/api/discovery/artists/${artistLink.split("/").at(-1)}`);
  const card = await (await help.request.get(artistApi)).json();
  assert.equal(card.artist.featuredTrackId, own);
  assert.ok(
    !/userId|storageKey|originalFilename|@example|email/i.test(JSON.stringify(card)),
  );
  for (const active of [false, true]) {
    const patch = await artist.request.put(url(`/api/tracks/${own}`), {
      headers,
      data: {
        title: "Opening night",
        description: "",
        contentType: "human",
        active,
        rightsConfirmed: true,
      },
    });
    assert.equal(patch.status(), 200);
    const status = await help.request.get(artistApi);
    if (active) assert.equal((await status.json()).artist.featuredTrackId, own);
    else if (status.status() !== 404) {
      assert.equal(status.status(), 200);
      assert.ok(!(await status.text()).includes(own));
    }
  }
  console.log(
    "PASS hidden featured track withheld, visible again after owner activation",
  );
  const catalog = ["A", "A", "B", "C", "D"].map((name, i) => ({
    ownerPublicId: name.padEnd(36, "0"),
    title: `Song ${i}`,
    artistName: `Singer ${name}`,
    ownerDisplayName: name,
  }));
  let calls = 0;
  await help.route("**/api/discovery/tracks", (route) => {
    calls++;
    return route.fulfill({ json: { items: catalog } });
  });
  await help.goto(url("/listen"));
  const list = help.getByTestId("room-discovery");
  await expect(list).toContainText("Singer C");
  await expect(list).not.toContainText("Singer D");
  await help.getByTestId("more-artists").click();
  await expect(list).toContainText("Singer D");
  await help.getByTestId("more-artists").click();
  await expect(list).toContainText("Singer A");
  assert.equal(calls, 1);
  console.log(
    "PASS mocked native share strips query, four distinct artists paged in one fetch",
  );
  const lineup = [1, 2, 3, 4, 5].map((n) => ({
    id: randomUUID(),
    status: "scheduled",
    artistName: `Act ${n}`,
    artistPublicId: randomUUID(),
    title: `Night ${n}`,
    startsAt: new Date(Date.now() + 3600000 * n).toISOString(),
    endsAt: new Date(Date.now() + 3600000 * n + 240000).toISOString(),
    durationSeconds: 240,
  }));
  await help.route("**/api/showcase/session", (route) =>
    route.fulfill({
      json: {
        title: "Lineup",
        track: null,
        loop: false,
        startedAtMs: null,
        serverTimeMs: Date.now(),
        schedule: lineup,
      },
    }),
  );
  await help.reload();
  await expect(help.getByTestId("next-bill")).toContainText("Act 1");
  const bill = help.getByTestId("listen-bill");
  await expect(bill.getByRole("link")).toHaveCount(3);
  await expect(bill).toContainText("Act 4");
  await bill.getByTestId("set-going").first().click();
  await expect(bill.getByTestId("set-going").first()).toHaveAttribute(
    "aria-pressed",
    "true",
  );
  assert.ok(
    await help.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1),
  );
  const reminders = help.getByTestId("my-nights");
  await reminders.locator("summary").click();
  await expect(reminders).toContainText("Act 2");
  await help.reload();
  await reminders.locator("summary").click();
  await reminders.getByRole("button", { name: "Remove reminder" }).click();
  await expect(reminders).toHaveCount(0);
  await expect(bill.getByTestId("set-going").first()).toHaveAttribute(
    "aria-pressed",
    "false",
  );
  console.log("PASS mobile scheduled lineup, local reminders after reload and removal");
  await help.close();
  console.log("PASS guest support and public QR at mobile width");
  await artist.goto(url("/tracks?guide=first"));
  await expect(artist.getByTestId("first-set")).toHaveJSProperty("open", true);
  await expect(artist.getByTestId("first-set").locator("li")).toHaveCount(4);
  await expect(artist.getByTestId("studio-progress")).toHaveText("1 / 4");
  await artist.getByTestId("first-set").locator("summary").click();
  let publicActions = 0;
  artist.on("request", (r) => {
    if (
      r.method() === "POST" &&
      /\/api\/showcase\/(queue|live)$/.test(new URL(r.url()).pathname)
    )
      publicActions++;
  });
  await artist.evaluate(() => {
    const get = navigator.mediaDevices.getUserMedia.bind(navigator.mediaDevices);
    navigator.mediaDevices.getUserMedia = async (opt) => {
      window.practiceStream = await get(opt);
      return window.practiceStream;
    };
  });
  await artist.getByRole("link", { name: "Your tracks", exact: true }).click();
  await expect(artist.locator("#studio-tracks")).toBeInViewport();
  await artist.getByRole("button", { name: "Preview track", exact: true }).click();
  await artist.getByTestId("toggle-rehearsal").click();
  await artist.setViewportSize({ width: 390, height: 844 });
  const rehearsal = artist.getByTestId("rehearsal");
  await expect(artist.getByTestId("studio-progress")).toHaveText("2 / 4");
  await rehearsal.locator("summary").click();
  const presets = rehearsal.locator('select:has(option[value="warm"])');
  await presets.selectOption("warm");
  for (const id of ["vocal-save", "vocal-clear"]) {
    const action = rehearsal.getByTestId(id);
    await expect(action).toBeVisible();
    assert.ok(
      await action.evaluate((el) => el.getBoundingClientRect().height >= 44),
      id,
    );
  }
  await rehearsal.getByTestId("vocal-save").click();
  await expect(rehearsal).toContainText("Vocal settings saved");
  assert.ok(
    await rehearsal.evaluate(
      (el) =>
        el.scrollWidth <= el.clientWidth + 1 &&
        document.documentElement.scrollWidth <= innerWidth + 1,
    ),
    "Mobile rehearsal overflow",
  );
  await artist.getByTestId("mic-check-toggle").click();
  await expect(artist.getByTestId("mic-check")).toHaveAttribute("data-state", "ready");
  await expect(artist.getByTestId("soundcheck-result")).toBeVisible({ timeout: 8500 });
  const preview = artist.locator('[data-playback-engine="preview"]');
  await artist.getByTestId("count-in").click();
  await expect(preview).toHaveJSProperty("paused", true);
  await artist.getByTestId("count-in").click();
  await artist.waitForTimeout(3300);
  await expect(preview).toHaveJSProperty("paused", true);
  await artist.getByTestId("count-in").click();
  await expect(preview).toHaveJSProperty("paused", false, { timeout: 6000 });
  await artist.getByTestId("toggle-rehearsal").click();
  assert.equal(
    await artist.evaluate(() =>
      window.practiceStream.getTracks().every((t) => t.readyState === "ended"),
    ),
    true,
  );
  await artist.getByRole("button", { name: "Stop preview", exact: true }).click();
  await artist.reload();
  await artist.getByRole("button", { name: "Preview track", exact: true }).click();
  await artist.getByTestId("toggle-rehearsal").click();
  await rehearsal.locator("summary").click();
  await expect(presets).toHaveValue("warm");
  await rehearsal.getByTestId("vocal-clear").click();
  await expect(presets).toHaveValue("natural");
  await artist.getByTestId("toggle-rehearsal").click();
  await artist.getByRole("button", { name: "Stop preview", exact: true }).click();
  assert.equal(publicActions, 0);
  console.log("PASS four steps and save, reload and clear vocal preference");
  await artist.setViewportSize({ width: 1280, height: 720 });
  console.log(
    "PASS private rehearsal with fake mic, count-in, release, no queue or live posts",
  );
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
  await expect(fan.getByTestId("listen-timing")).toContainText("ms");
  console.log("Guest start", await fan.getByTestId("listen-timing").textContent());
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
  await artist.addInitScript(() => {
    Object.defineProperty(navigator, "share", {
      configurable: true,
      value: async (data) => {
        window.mockShare = data;
      },
    });
  });
  await artist.goto(url("/tracks"));
  await expect(artist.getByTestId("artist-week")).toContainText("1 set");
  await artist.getByTestId("load-result").first().click();
  await expect(artist.getByTestId("recap")).toContainText("NEW FOLLOWS");
  await expect(artist.getByTestId("reaction-graph").locator("li")).toHaveCount(8);
  await artist.getByTestId("recap-caption").click();
  const caption = await artist.getByTestId("share-text").inputValue();
  assert.match(caption, /Biggest response/);
  assert.match(caption, /\/discover\/artists\//);
  assert.ok(!caption.includes("@example.test"));
  assert.equal(await artist.evaluate(() => window.mockShare), undefined);
  await artist.getByTestId("share-recap").click();
  assert.deepEqual(await artist.evaluate(() => window.mockShare), { text: caption });
  const result = await (await artist.request.get(recap)).json();
  assert.equal(result.totals.reactions, 2);
  assert.equal(
    result.totals.bins.reduce((a, b) => a + b, 0),
    2,
  );
  console.log("PASS artist discovery, live handshake and private 8-bin results");
  const download = artist.waitForEvent("download");
  await artist.getByTestId("poster-story").first().click();
  const storyCard = await download;
  assert.equal(storyCard.suggestedFilename(), "first-stage-set-9x16.png");
  const img = await sharp(await readFile(await storyCard.path())).metadata();
  assert.deepEqual([img.width, img.height], [1080, 1920]);
  const feed = artist.waitForEvent("download");
  await artist.getByTestId("poster-feed").first().click();
  const feedCard = await feed;
  assert.equal(feedCard.suggestedFilename(), "first-stage-set-4x5.png");
  const png = sharp(await readFile(await feedCard.path()));
  const feedSize = await png.metadata();
  assert.deepEqual([feedSize.width, feedSize.height], [1080, 1350]);
  const pixels = await png
    .extract({ left: 498, top: 430, width: 490, height: 95 })
    .removeAlpha()
    .raw()
    .toBuffer();
  let lime = 0;
  for (let i = 0; i < pixels.length; i += 3)
    if (pixels[i] === 220 && pixels[i + 1] === 251 && pixels[i + 2] === 132) lime++;
  assert.ok(lime > 3000, "Expected highlighted reaction bar");
  console.log("PASS owner 9:16 and 4:5 PNG, peak bars, caption and access controls");
  await artist.bringToFront();
  const reel = artist.getByTestId("recap-motion");
  await reel.click();
  await expect(reel).toHaveText("Cancel export");
  await reel.click();
  await expect(reel).toContainText("Silent motion");
  const getVideo = artist.waitForEvent("download", { timeout: 24000 });
  await reel.click();
  const movie = await getVideo;
  assert.match(movie.suggestedFilename(), /after-set\.(webm|mp4)$/);
  const file = await readFile(await movie.path());
  assert.ok(file.length > 20000);
  const detail = await artist.evaluate(async (bytes) => {
    const player = document.createElement("video");
    player.muted = true;
    player.src = URL.createObjectURL(
      new Blob([Uint8Array.from(atob(bytes), (c) => c.charCodeAt(0))], {
        type: "video/webm",
      }),
    );
    try {
      await player.play();
      return [player.videoWidth, player.videoHeight];
    } finally {
      player.pause();
      URL.revokeObjectURL(player.src);
    }
  }, file.toString("base64"));
  assert.deepEqual(detail, [720, 1280]);
  console.log("PASS cancelled export then playable 720x1280 silent recap", file.length);
  await fan.bringToFront();
  // Six empty responses precede the lower idle rate.
  await fan.waitForTimeout(6200);
  const requests = [];
  fan.on("request", (r) => {
    if (new URL(r.url()).pathname === "/api/showcase/session")
      requests.push(Date.now());
  });
  await fan.waitForTimeout(6800);
  assert.ok(
    requests.length >= 2 && requests.length <= 4,
    `idle requests in 6.8s: ${requests.length}`,
  );
  console.log("PASS idle session requests in 6.8s", requests.length);
  assert.deepEqual(errors, []);
} finally {
  await browser.close();
}
