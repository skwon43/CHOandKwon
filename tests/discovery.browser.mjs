import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { mkdir } from "node:fs/promises";
import path from "node:path";
import { chromium } from "playwright";
import { browserTestBase } from "./showcase-browser-fixture.mjs";

const base = browserTestBase(process.argv[2]);
assert.equal(
  process.env.KC_DISCOVERY_TEST_ORIGIN,
  base.origin,
  "Use a fresh isolated database and set KC_DISCOVERY_TEST_ORIGIN to its loopback origin.",
);

const screenshotDir = process.env.KC_DISCOVERY_SCREENSHOT_DIR;
const discoverPath = "/discover";
const artistsPath = "/discover/artists";
const tracksApi = "/api/discovery/tracks";
const artistsApi = "/api/discovery/artists";
const showcaseApi = "/api/showcase/session";
const originHeaders = { Origin: base.origin };
const trackOne = {
  title: "Night Signal 100%",
  description: "An original low tone for the discovery regression.",
  filename: "discovery-private-night.wav",
  seconds: 90,
};
const trackTwo = {
  title: "Quiet Orbit",
  description: "An original short tone for the second artist.",
  filename: "discovery-private-orbit.wav",
  seconds: 30,
};

function url(route, params) {
  const result = new URL(route, base);
  if (params) result.search = new URLSearchParams(params).toString();
  return result.href;
}

function wav(seconds) {
  const sampleRate = 8_000;
  const sampleCount = sampleRate * seconds;
  const dataBytes = sampleCount * 2;
  const audio = Buffer.alloc(44 + dataBytes);
  audio.write("RIFF", 0);
  audio.writeUInt32LE(36 + dataBytes, 4);
  audio.write("WAVEfmt ", 8);
  audio.writeUInt32LE(16, 16);
  audio.writeUInt16LE(1, 20);
  audio.writeUInt16LE(1, 22);
  audio.writeUInt32LE(sampleRate, 24);
  audio.writeUInt32LE(sampleRate * 2, 28);
  audio.writeUInt16LE(2, 32);
  audio.writeUInt16LE(16, 34);
  audio.write("data", 36);
  audio.writeUInt32LE(dataBytes, 40);
  for (let i = 0; i < sampleCount; i++) {
    audio.writeInt16LE(
      Math.round(Math.sin((2 * Math.PI * 220 * i) / sampleRate) * 400),
      44 + i * 2,
    );
  }
  return audio;
}

async function getJson(request, route, params) {
  const response = await request.get(url(route, params), { maxRedirects: 0 });
  assert.equal(response.status(), 200, `GET ${route}`);
  return response.json();
}

async function getDiscovery(request, route, params) {
  const response = await request.get(url(route, params), { maxRedirects: 0 });
  assert.equal(response.status(), 200, `GET ${route}`);
  assert.match(response.headers()["cache-control"], /\bno-store\b/);
  return response.json();
}

async function register(context, displayName, artistName) {
  const email = `discovery-${randomUUID()}@example.test`;
  const page = await context.newPage();
  page.setDefaultTimeout(10_000);
  await page.goto(url("/auth"));
  assert.equal(new URL(page.url()).origin, base.origin);
  await page.getByLabel("Display name", { exact: true }).fill(displayName);
  await page.getByLabel("Email", { exact: true }).fill(email);
  await page
    .locator('form input[name="password"]')
    .fill(`LocalDiscovery!${randomUUID()}`);
  await page.getByLabel("Artist name (optional)", { exact: true }).fill(artistName);
  await page.locator('form button[type="submit"]').click();
  await page.waitForURL(url("/profile"), { timeout: 12_000 });
  const profile = await getJson(context.request, "/api/profile");
  assert.equal(profile.artistName, artistName);
  assert.equal(typeof profile.publicId, "string");
  const auth = await getJson(context.request, "/api/auth/get-session");
  assert.equal(typeof auth.user.id, "string");
  await page.close();
  return {
    request: context.request,
    artistName,
    displayName,
    email,
    publicId: profile.publicId,
    userId: auth.user.id,
  };
}

async function upload(request, track) {
  const response = await request.post(url("/api/tracks"), {
    headers: originHeaders,
    maxRedirects: 0,
    multipart: {
      title: track.title,
      description: track.description ?? "",
      contentType: "human",
      rightsConfirmed: "true",
      file: { name: track.filename, mimeType: "audio/wav", buffer: wav(track.seconds) },
    },
  });
  assert.equal(response.status(), 201, `Upload ${track.title}`);
  const { publicId } = await response.json();
  assert.equal(typeof publicId, "string");
  return { ...track, publicId };
}

async function updateTrack(request, track, { active, rightsConfirmed }) {
  const response = await request.put(url(`/api/tracks/${track.publicId}`), {
    headers: originHeaders,
    maxRedirects: 0,
    data: {
      title: track.title,
      description: track.description ?? "",
      contentType: "human",
      active,
      rightsConfirmed,
    },
  });
  assert.equal(response.status(), 200, `Update ${track.title}`);
}

async function queue(request, track) {
  const response = await request.post(url("/api/showcase/queue"), {
    headers: originHeaders,
    maxRedirects: 0,
    data: { trackPublicId: track.publicId },
  });
  assert.equal(response.status(), 201, `Queue ${track.title}`);
}

function assertPublic(payload, privateValues) {
  const serialized = JSON.stringify(payload);
  assert.doesNotMatch(
    serialized,
    /"(?:email|userId|artistUserId|ownerUserId|storageKey|path|filename|originalFilename|audioUrl)"\s*:/i,
  );
  for (const value of privateValues) assert.ok(!serialized.includes(value));
}

async function search(page, route, noun, query) {
  await page
    .getByRole("searchbox", { name: `Search ${noun}`, exact: true })
    .fill(query);
  await page.getByRole("button", { name: "Search", exact: true }).click();
  await page.waitForURL(
    (value) => value.pathname === route && value.searchParams.get("q") === query,
  );
}

async function screenshot(page, filename) {
  if (!screenshotDir) return;
  await mkdir(screenshotDir, { recursive: true });
  await page.screenshot({
    path: path.join(screenshotDir, filename),
    fullPage: true,
    animations: "disabled",
  });
}

function section(page, name) {
  return page.getByRole("region", { name, exact: true });
}

const browser = await chromium.launch({ channel: "chrome" });
try {
  const guestContext = await browser.newContext({
    viewport: { width: 1440, height: 1000 },
  });
  const guest = await guestContext.newPage();
  const request = guestContext.request;
  guest.setDefaultTimeout(10_000);
  const discoveryAudioRequests = [];
  guest.on("request", (entry) => {
    const { pathname } = new URL(entry.url());
    if (/^\/api\/(?:tracks|showcase\/performances)\/.+\/audio$/.test(pathname)) {
      discoveryAudioRequests.push(pathname);
    }
  });

  assert.equal((await getJson(request, "/api/venue/identity")).mode, "local");
  const emptySchedule = await getJson(request, showcaseApi);
  assert.equal(emptySchedule.track, null);
  assert.deepEqual(emptySchedule.schedule, []);
  assert.deepEqual((await getDiscovery(request, tracksApi)).items, []);
  assert.deepEqual((await getDiscovery(request, artistsApi)).items, []);

  await guest.goto(base.href);
  await guest.getByRole("link", { name: "Discover music", exact: true }).click();
  await guest.waitForURL(url(discoverPath));
  await guest.getByRole("heading", { name: "Discover music", level: 1 }).waitFor();
  await guest
    .getByText("No published tracks are available yet.", { exact: true })
    .waitFor();
  await guest.getByText("No performance is live right now.", { exact: true }).waitFor();
  await guest
    .getByText("No upcoming performances are scheduled.", { exact: true })
    .waitFor();

  const first = await register(
    await browser.newContext(),
    "Discovery First",
    "별빛 Signal",
  );
  const second = await register(
    await browser.newContext(),
    "Discovery Second",
    "静かな Synthesis",
  );
  const firstTrack = await upload(first.request, trackOne);
  const secondTrack = await upload(second.request, trackTwo);
  const stateTracks = [];
  for (const suffix of ["Unavailable", "Rights Withdrawn", "Deleted"]) {
    stateTracks.push(
      await upload(first.request, {
        title: `Discovery State ${suffix}`,
        filename: `discovery-private-${suffix.toLowerCase().replaceAll(" ", "-")}.wav`,
        seconds: 1,
      }),
    );
  }

  const privateValues = [first, second].flatMap(({ email, userId }) => [email, userId]);
  privateValues.push(
    firstTrack.filename,
    secondTrack.filename,
    ...stateTracks.map(({ filename }) => filename),
  );
  const titleResult = await getDiscovery(request, tracksApi, { q: "night signal" });
  assert.deepEqual(
    titleResult.items.map(({ publicId }) => publicId),
    [firstTrack.publicId],
  );
  const publicTrack = await getJson(
    request,
    `/api/tracks/public/${firstTrack.publicId}`,
  );
  assert.deepEqual(titleResult.items[0], publicTrack);
  assert.equal(publicTrack.ownerPublicId, first.publicId);
  assert.equal(publicTrack.description, firstTrack.description);
  assert.equal(publicTrack.durationSeconds, firstTrack.seconds);
  assertPublic(titleResult, privateValues);
  assert.deepEqual(
    (await getDiscovery(request, tracksApi, { q: "%" })).items.map(
      ({ publicId }) => publicId,
    ),
    [firstTrack.publicId],
  );
  const artistTrackSearch = await getDiscovery(request, tracksApi, {
    q: "静かな synthesis",
  });
  assert.deepEqual(
    artistTrackSearch.items.map(({ publicId }) => publicId),
    [secondTrack.publicId],
  );

  const artists = await getDiscovery(request, artistsApi, { q: "静かな synthesis" });
  assert.deepEqual(
    artists.items.map(({ publicId }) => publicId),
    [second.publicId],
  );
  assertPublic(artists, privateValues);
  const artist = await getDiscovery(request, `${artistsApi}/${second.publicId}`);
  assert.equal(artist.artist.publicId, second.publicId);
  assert.equal(artist.artist.artistName, second.artistName);
  assert.deepEqual(
    artist.tracks.items.map(({ publicId }) => publicId),
    [secondTrack.publicId],
  );
  assertPublic(artist, privateValues);
  assertPublic(
    await getJson(request, `/api/profiles/${second.publicId}`),
    privateValues,
  );

  for (const params of [
    { q: "a".repeat(101) },
    { q: "broken\nquery" },
    { page: "0" },
    { page: "101" },
  ]) {
    assert.equal((await request.get(url(tracksApi, params))).status(), 400);
  }
  assert.equal(
    (
      await request.get(
        url(tracksApi, [
          ["q", "a"],
          ["q", "b"],
        ]),
      )
    ).status(),
    400,
  );
  assert.equal((await request.get(url(`${artistsApi}/not-a-public-id`))).status(), 404);
  assert.equal((await request.get(url(`${artistsApi}/${randomUUID()}`))).status(), 404);

  for (const track of stateTracks) {
    assert.deepEqual(
      (await getDiscovery(request, tracksApi, { q: track.title })).items.map(
        ({ publicId }) => publicId,
      ),
      [track.publicId],
    );
  }
  const [inactive, withdrawn, deleted] = stateTracks;
  await updateTrack(first.request, inactive, { active: false, rightsConfirmed: true });
  await updateTrack(first.request, withdrawn, { active: true, rightsConfirmed: false });
  assert.equal(
    (
      await first.request.delete(url(`/api/tracks/${deleted.publicId}`), {
        headers: originHeaders,
      })
    ).status(),
    204,
  );
  for (const track of stateTracks) {
    assert.deepEqual(
      (await getDiscovery(request, tracksApi, { q: track.title })).items,
      [],
    );
    assert.equal(
      (await request.get(url(`/api/tracks/public/${track.publicId}`))).status(),
      404,
    );
  }
  const firstArtist = await getDiscovery(request, `${artistsApi}/${first.publicId}`);
  assert.deepEqual(
    firstArtist.tracks.items.map(({ publicId }) => publicId),
    [firstTrack.publicId],
  );

  const privatePreview = url(`/api/tracks/${firstTrack.publicId}/audio`);
  const range = { headers: { Range: "bytes=0-9" }, maxRedirects: 0 };
  assert.equal((await request.get(privatePreview, range)).status(), 401);
  assert.equal((await second.request.get(privatePreview, range)).status(), 404);
  const ownAudio = await first.request.get(privatePreview, range);
  assert.equal(ownAudio.status(), 206);
  assert.equal((await ownAudio.body()).byteLength, 10);

  await guest.goto(url(discoverPath, { page: "101" }));
  await guest
    .getByRole("alert")
    .filter({
      hasText: "Use one search term up to 100 characters and a valid page number.",
    })
    .waitFor();
  await search(guest, discoverPath, "tracks", "night signal");
  const publishedTracks = section(guest, "Published tracks");
  await publishedTracks
    .getByRole("heading", { name: firstTrack.title, exact: true })
    .waitFor();
  await publishedTracks.getByText(firstTrack.description, { exact: true }).waitFor();
  await publishedTracks.getByText("90 sec", { exact: true }).waitFor();
  await publishedTracks.getByText(firstTrack.publicId, { exact: true }).waitFor();
  assert.equal(
    await publishedTracks
      .getByRole("heading", { name: secondTrack.title, exact: true })
      .count(),
    0,
  );
  await search(guest, discoverPath, "tracks", "静かな synthesis");
  await publishedTracks
    .getByRole("heading", { name: secondTrack.title, exact: true })
    .waitFor();
  await search(guest, discoverPath, "tracks", deleted.title);
  await guest
    .getByText("No published tracks match your search.", { exact: true })
    .waitFor();

  await guest.getByRole("link", { name: "Browse artists", exact: true }).click();
  await guest.waitForURL(url(artistsPath));
  await search(guest, artistsPath, "artists", "synthesis");
  await section(guest, "Public artists")
    .getByRole("link", { name: second.artistName, exact: true })
    .click();
  await guest.waitForURL(url(`${artistsPath}/${second.publicId}`));
  await guest.getByRole("heading", { name: second.artistName, level: 1 }).waitFor();
  await publishedTracks
    .getByRole("heading", { name: secondTrack.title, exact: true })
    .waitFor();
  assert.equal(
    await publishedTracks
      .getByRole("heading", { name: firstTrack.title, exact: true })
      .count(),
    0,
  );
  assert.equal(await guest.locator("audio").count(), 0);
  assertPublic(await guest.locator("main").textContent(), privateValues);

  const allIds = [firstTrack.publicId, secondTrack.publicId];
  for (let index = 1; index <= 19; index++) {
    const title = `Pagination Fixture ${String(index).padStart(2, "0")}`;
    const fixture = await upload(first.request, {
      title,
      filename: "discovery-pagination.wav",
      seconds: 1,
    });
    allIds.push(fixture.publicId);
  }
  const firstPage = await getDiscovery(request, tracksApi);
  const secondPage = await getDiscovery(request, tracksApi, { page: "2" });
  assert.equal(firstPage.page, 1);
  assert.equal(firstPage.pageSize, 20);
  assert.equal(firstPage.hasNextPage, true);
  assert.equal(firstPage.items.length, 20);
  assert.equal(secondPage.page, 2);
  assert.equal(secondPage.hasNextPage, false);
  assert.equal(secondPage.items.length, 1);
  const pagedIds = [...firstPage.items, ...secondPage.items].map(
    ({ publicId }) => publicId,
  );
  const ownerLists = await Promise.all(
    [first, second].map(({ request }) => getJson(request, "/api/tracks")),
  );
  const expectedOrder = ownerLists
    .flatMap(({ tracks }) => tracks)
    .filter(({ publicId }) => allIds.includes(publicId))
    .sort(
      (a, b) =>
        Date.parse(b.createdAt) - Date.parse(a.createdAt) ||
        a.publicId.localeCompare(b.publicId),
    )
    .map(({ publicId }) => publicId);
  assert.equal(expectedOrder.length, 21);
  assert.deepEqual(pagedIds, expectedOrder);
  assert.deepEqual(await getDiscovery(request, tracksApi), firstPage);
  await guest.goto(url(discoverPath));
  await guest.getByRole("link", { name: "Next page", exact: true }).click();
  await guest.waitForURL(
    (value) =>
      value.pathname === discoverPath && value.searchParams.get("page") === "2",
  );
  await publishedTracks
    .getByRole("heading", { name: secondPage.items[0].title, exact: true })
    .waitFor();
  await guest.getByRole("link", { name: "Previous page", exact: true }).click();
  await guest.waitForURL(
    (value) =>
      value.pathname === discoverPath &&
      (value.searchParams.get("page") === "1" || !value.searchParams.has("page")),
  );

  await queue(first.request, firstTrack);
  await queue(second.request, secondTrack);
  const activeSchedule = await getJson(request, showcaseApi);
  assert.deepEqual(
    activeSchedule.schedule.map(({ title, status, artistPublicId }) => ({
      title,
      status,
      artistPublicId,
    })),
    [
      { title: firstTrack.title, status: "live", artistPublicId: first.publicId },
      {
        title: secondTrack.title,
        status: "scheduled",
        artistPublicId: second.publicId,
      },
    ],
  );
  assert.equal(
    Date.parse(activeSchedule.schedule[0].endsAt),
    Date.parse(activeSchedule.schedule[1].startsAt),
  );
  const scheduledAudio = url(
    `/api/showcase/performances/${activeSchedule.schedule[1].id}/audio`,
  );
  assert.equal((await request.get(scheduledAudio, range)).status(), 404);

  await guest.goto(url(discoverPath, { q: "night signal" }));
  await section(guest, "Current performance")
    .getByText(firstTrack.title, { exact: true })
    .waitFor();
  await section(guest, "Upcoming performances")
    .getByText(secondTrack.title, { exact: true })
    .waitFor();
  await section(guest, "Upcoming performances")
    .getByText("Next performance", { exact: true })
    .waitFor();
  await section(guest, "Upcoming performances")
    .getByText("Scheduled", { exact: true })
    .waitFor();
  assert.equal(await guest.locator("audio").count(), 0);
  await screenshot(guest, "discover-desktop.png");

  await guest.goto(url(artistsPath));
  const artistList = section(guest, "Public artists");
  await artistList.getByRole("link", { name: first.artistName, exact: true }).waitFor();
  await artistList
    .getByRole("link", { name: second.artistName, exact: true })
    .waitFor();
  await screenshot(guest, "artists-desktop.png");
  await artistList.getByRole("link", { name: second.artistName, exact: true }).click();
  await guest.waitForURL(url(`${artistsPath}/${second.publicId}`));
  await section(guest, "Current performance")
    .getByText("This artist is not performing now.", { exact: true })
    .waitFor();
  await section(guest, "Upcoming performances")
    .getByText(secondTrack.title, { exact: true })
    .waitFor();
  await screenshot(guest, "artist-detail.png");

  await guest.goto(url(`${artistsPath}/${first.publicId}`, { q: "night signal" }));
  await section(guest, "Current performance")
    .getByText(firstTrack.title, { exact: true })
    .waitFor();
  assertPublic(await guest.locator("main").textContent(), privateValues);
  assert.deepEqual(
    (await getJson(request, showcaseApi)).schedule,
    activeSchedule.schedule,
  );
  assert.deepEqual(
    discoveryAudioRequests,
    [],
    "Browsing discovery should not request track or showcase audio.",
  );
  await section(guest, "Current performance")
    .getByRole("link", { name: "Enter the venue", exact: true })
    .click();
  await guest.waitForURL(url("/venue"));
  await guest.getByRole("heading", { name: firstTrack.title, exact: true }).waitFor();
  await guest.getByRole("button", { name: "Join listening", exact: true }).click();
  await guest.waitForFunction(() => {
    const audio = document.querySelector('[data-mode="showcase"] audio');
    return audio instanceof HTMLAudioElement && !audio.paused && audio.readyState >= 3;
  });

  const mobileContext = await browser.newContext({
    viewport: { width: 390, height: 844 },
    isMobile: true,
    hasTouch: true,
  });
  const mobile = await mobileContext.newPage();
  await mobile.goto(url(discoverPath));
  await search(mobile, discoverPath, "tracks", "quiet orbit");
  await section(mobile, "Published tracks")
    .getByRole("heading", { name: secondTrack.title, exact: true })
    .waitFor();
  assert.equal(await mobile.evaluate(() => window.innerWidth), 390);
  assert.equal(
    await mobile.evaluate(
      () => document.documentElement.scrollWidth <= window.innerWidth,
    ),
    true,
  );
  await screenshot(mobile, "discover-390px.png");
  await section(mobile, "Published tracks")
    .getByRole("link", { name: second.artistName, exact: true })
    .click();
  await mobile.waitForURL(url(`${artistsPath}/${second.publicId}`));
  await mobile.getByRole("heading", { name: second.artistName, level: 1 }).waitFor();
  assert.equal(await mobile.evaluate(() => window.innerWidth), 390);
  assert.equal(
    await mobile.evaluate(
      () => document.documentElement.scrollWidth <= window.innerWidth,
    ),
    true,
  );

  console.log(
    JSON.stringify(
      {
        browser: browser.version(),
        twoAccountsAndCatalogSearch: true,
        artistSearchAndPublicProfile: true,
        fixedPaginationAndStableOrdering: true,
        availabilityRightsAndDeletion: true,
        privateFieldsAndPreviewAuthorization: true,
        realLiveAndUpcomingShowcase: true,
        guestVenuePlayback: true,
        emptyDiscoveryAndShowcase: true,
        invalidQueryRecovery: true,
        nonMutatingDiscovery: true,
        mobile390: true,
      },
      null,
      2,
    ),
  );
} finally {
  await browser.close();
}
