import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { mkdir } from "node:fs/promises";
import path from "node:path";
import { chromium } from "playwright";
import { browserTestBase } from "./showcase-browser-fixture.mjs";

const base = browserTestBase(process.argv[2]);
assert.equal(
  process.env.KC_LIBRARY_TEST_ORIGIN,
  base.origin,
  "Use an isolated library test database and set KC_LIBRARY_TEST_ORIGIN to its loopback origin.",
);
const runId = process.env.KC_LIBRARY_TEST_ID;
assert.match(
  runId ?? "",
  /^[a-z0-9-]{1,32}$/,
  "Set KC_LIBRARY_TEST_ID for this test run.",
);
const mode = process.argv[3];
assert.ok(mode === undefined || mode === "--persist");

const screenshotDir = process.env.KC_LIBRARY_SCREENSHOT_DIR;
const ownerFixture = {
  key: "owner",
  displayName: "Library Performer",
  artistName: "Library Aurora",
};
const artistFixture = {
  key: "artist",
  displayName: "Library Second Performer",
  artistName: "Library Echo",
};
const viewerFixture = {
  key: "viewer",
  displayName: "Library Listener",
  artistName: "",
};
const artistAlias = "Library Aurora Updated";
const stableTrack = {
  title: "Library Pulsar",
  filename: "private-library-pulsar.wav",
  seconds: 120,
};
const secondTrack = {
  title: "Library Orbit",
  filename: "private-library-orbit.wav",
  seconds: 30,
};
const changingTrack = {
  title: "Library Changing Track",
  filename: "private-library-changing.wav",
  seconds: 1,
};
const relationRoutes = { following: "follows", saved: "saved-tracks" };
const originHeaders = { Origin: base.origin };
const showcaseApi = "/api/showcase/session";

function url(route) {
  return new URL(route, base).href;
}

function credentials({ key }) {
  return {
    email: `library-${key}-${runId}@example.test`,
    password: `LocalLibrary!Password-${runId}`,
  };
}

function engagement(type, publicId) {
  const route = `/api/engagement/${relationRoutes[type]}`;
  return publicId ? `${route}/${publicId}` : route;
}

async function json(request, route) {
  const response = await request.get(url(route), { maxRedirects: 0 });
  assert.equal(response.status(), 200, `GET ${route}`);
  if (route.startsWith("/api/engagement/")) {
    assert.match(response.headers()["cache-control"], /\bno-store\b/);
  }
  return response.json();
}

async function putOrDelete(request, type, publicId, method, origin = base.origin) {
  const response = await request.fetch(url(engagement(type, publicId)), {
    method,
    headers: { Origin: origin },
    maxRedirects: 0,
  });
  return { status: response.status(), body: await response.json() };
}

async function relationship(request, type, publicId, expected) {
  assert.deepEqual(await json(request, engagement(type, publicId)), {
    [type]: expected,
  });
}

async function mutateRepeatedly(request, type, publicId, expected) {
  const responses = await Promise.all(
    Array.from({ length: 3 }, () =>
      putOrDelete(request, type, publicId, expected ? "PUT" : "DELETE"),
    ),
  );
  for (const response of responses)
    assert.deepEqual(response, { status: 200, body: { [type]: expected } });
  await relationship(request, type, publicId, expected);
}

function section(page, name) {
  return page.getByRole("region", { name, exact: true });
}

function trackRow(page, sectionName, title) {
  return section(page, sectionName).getByRole("listitem").filter({ hasText: title });
}

function button(container, name) {
  return container.getByRole("button", { name, exact: true });
}

async function toggle(container, from, to) {
  await button(container, from).click();
  await button(container, to).waitFor();
}

async function openPage(context, route) {
  const page = await context.newPage();
  page.setDefaultTimeout(12_000);
  await page.goto(url(route));
  return page;
}

async function submitAccount(page, fixture, signingIn) {
  assert.equal(new URL(page.url()).origin, base.origin);
  assert.equal(new URL(page.url()).pathname, "/auth");
  if (signingIn) await page.getByRole("tab", { name: "Sign in", exact: true }).click();
  const form = page.locator("form");
  const { email, password } = credentials(fixture);
  await form.locator('input[name="email"]').fill(email);
  await form.locator('input[name="password"]').fill(password);
  if (!signingIn) {
    await form.locator('input[name="displayName"]').fill(fixture.displayName);
    await form.locator('input[name="artistName"]').fill(fixture.artistName);
  }
  await form.locator('button[type="submit"]').click();
}

async function signIn(page, fixture, returnTo) {
  await submitAccount(page, fixture, true);
  await page.waitForURL(url(returnTo));
}

async function register(browser, fixture) {
  const context = await browser.newContext();
  const page = await openPage(context, "/auth");
  await submitAccount(page, fixture, false);
  await page.waitForURL(url("/profile"));
  const profile = await json(context.request, "/api/profile");
  const session = await json(context.request, "/api/auth/get-session");
  assert.equal(profile.artistName, fixture.artistName || null);
  assert.equal(typeof profile.publicId, "string");
  assert.equal(typeof session.user.id, "string");
  await page.close();
  return {
    ...fixture,
    email: credentials(fixture).email,
    context,
    request: context.request,
    publicId: profile.publicId,
    userId: session.user.id,
  };
}

function wav(seconds) {
  const sampleRate = 8_000;
  const samples = sampleRate * seconds;
  const bytes = samples * 2;
  const audio = Buffer.alloc(44 + bytes);
  audio.write("RIFF", 0);
  audio.writeUInt32LE(36 + bytes, 4);
  audio.write("WAVEfmt ", 8);
  audio.writeUInt32LE(16, 16);
  audio.writeUInt16LE(1, 20);
  audio.writeUInt16LE(1, 22);
  audio.writeUInt32LE(sampleRate, 24);
  audio.writeUInt32LE(sampleRate * 2, 28);
  audio.writeUInt16LE(2, 32);
  audio.writeUInt16LE(16, 34);
  audio.write("data", 36);
  audio.writeUInt32LE(bytes, 40);
  for (let sample = 0; sample < samples; sample++) {
    audio.writeInt16LE(
      Math.round(Math.sin((2 * Math.PI * 220 * sample) / sampleRate) * 400),
      44 + sample * 2,
    );
  }
  return audio;
}

async function upload(request, track) {
  const response = await request.post(url("/api/tracks"), {
    headers: originHeaders,
    maxRedirects: 0,
    multipart: {
      title: track.title,
      description: "Original instrument tone generated by the library regression test.",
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

async function updateTrack(request, track, active, rightsConfirmed) {
  const response = await request.put(url(`/api/tracks/${track.publicId}`), {
    headers: originHeaders,
    maxRedirects: 0,
    data: {
      title: track.title,
      description: "Original test tone.",
      contentType: "human",
      active,
      rightsConfirmed,
    },
  });
  assert.equal(response.status(), 200, `Update availability of ${track.title}`);
}

async function renameArtist(artist) {
  const response = await artist.request.put(url("/api/profile"), {
    headers: originHeaders,
    maxRedirects: 0,
    data: {
      displayName: artist.displayName,
      artistName: artistAlias,
      bio: "",
      location: "",
      timeZone: "UTC",
      preferredLocale: "en",
    },
  });
  assert.equal(response.status(), 200);
  const profile = await response.json();
  assert.equal(profile.publicId, artist.publicId);
  assert.equal(profile.artistName, artistAlias);
}

function assertPublic(payload, privateValues) {
  const serialized = JSON.stringify(payload);
  assert.doesNotMatch(
    serialized,
    /"(?:email|userId|ownerUserId|artistUserId|storageKey|filename|originalFilename|audioUrl|ownerEmail|fileSize|src)"\s*:/i,
  );
  for (const value of privateValues) assert.ok(!serialized.includes(value));
}

async function assertLibrary(request, expected) {
  const [follows, tracks] = await Promise.all([
    json(request, engagement("following")),
    json(request, engagement("saved")),
  ]);
  for (const list of [follows, tracks]) {
    assert.equal(list.page, 1);
    assert.equal(list.pageSize, 20);
    assert.equal(list.hasNextPage, false);
  }
  assert.deepEqual(
    follows.items.map((artist) => artist.artistName).sort(),
    [...expected.artists].sort(),
  );
  assert.deepEqual(
    tracks.items.map((track) => track.title).sort(),
    [...expected.tracks].sort(),
  );
  return { follows, tracks };
}

async function queue(request, track) {
  const response = await request.post(url("/api/showcase/queue"), {
    headers: originHeaders,
    maxRedirects: 0,
    data: { trackPublicId: track.publicId },
  });
  assert.equal(response.status(), 201, `Queue ${track.title}`);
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

async function verifySafeReturn(browser) {
  const context = await browser.newContext();
  let externalRequest = false;
  await context.route("https://library-foreign.invalid/**", (route) => {
    externalRequest = true;
    return route.abort();
  });
  try {
    const returnTo = "https://library-foreign.invalid/leave";
    const page = await openPage(context, `/auth?${new URLSearchParams({ returnTo })}`);
    await signIn(page, viewerFixture, "/profile");
    assert.equal(
      externalRequest,
      false,
      "An external return URL should never be requested.",
    );
  } finally {
    await context.close();
  }
}

async function verifyPersistence(browser) {
  for (const [fixture, expected] of [
    [
      viewerFixture,
      { artists: [artistAlias, artistFixture.artistName], tracks: [stableTrack.title] },
    ],
    [artistFixture, { artists: [artistAlias], tracks: [secondTrack.title] }],
  ]) {
    const context = await browser.newContext();
    const page = await openPage(context, "/library");
    assert.equal(new URL(page.url()).searchParams.get("returnTo"), "/library");
    await signIn(page, fixture, "/library");
    await page.getByRole("heading", { name: "My library", level: 1 }).waitFor();
    const { tracks } = await assertLibrary(context.request, expected);
    await section(page, "Saved tracks")
      .getByText(expected.tracks[0], { exact: true })
      .waitFor();
    const response = await context.request.get(
      url(`/api/tracks/public/${tracks.items[0].publicId}`),
    );
    assert.equal(response.status(), 200);
    assert.equal((await response.json()).title, expected.tracks[0]);
    await context.close();
  }
  console.log(
    JSON.stringify(
      { browser: browser.version(), twoDistinctLibrariesRetainedAfterRestart: true },
      null,
      2,
    ),
  );
}

async function verifyLibrary(browser) {
  const guestContext = await browser.newContext({
    viewport: { width: 1440, height: 1000 },
  });
  const guest = await openPage(guestContext, "/library");
  const request = guestContext.request;
  assert.equal(new URL(guest.url()).pathname, "/auth");
  assert.equal(new URL(guest.url()).searchParams.get("returnTo"), "/library");
  assert.equal((await json(request, "/api/venue/identity")).mode, "local");
  assert.deepEqual((await json(request, showcaseApi)).schedule, []);
  assert.deepEqual((await json(request, "/api/discovery/tracks")).items, []);
  assert.deepEqual((await json(request, "/api/discovery/artists")).items, []);
  for (const type of ["following", "saved"]) {
    const response = await request.get(url(engagement(type)), { maxRedirects: 0 });
    assert.equal(response.status(), 401);
    assert.match(response.headers()["cache-control"], /\bno-store\b/);
  }

  const owner = await register(browser, ownerFixture);
  const artist = await register(browser, artistFixture);
  const viewer = await register(browser, viewerFixture);
  const liveTrack = await upload(owner.request, stableTrack);
  const upcomingTrack = await upload(artist.request, secondTrack);
  const unavailableTrack = await upload(owner.request, changingTrack);

  await verifySafeReturn(browser);
  const artistPage = `/discover/artists/${owner.publicId}`;
  await guest.goto(url(artistPage));
  const signInToFollow = guest.getByRole("link", {
    name: "Sign in to follow",
    exact: true,
  });
  const followTarget = new URL(await signInToFollow.getAttribute("href"), base);
  assert.equal(followTarget.origin, base.origin);
  assert.equal(followTarget.pathname, "/auth");
  assert.equal(followTarget.searchParams.get("returnTo"), artistPage);
  const browseQuery = "/discover?q=library+pulsar";
  await guest.goto(url(browseQuery));
  await trackRow(guest, "Published tracks", liveTrack.title)
    .getByRole("link", { name: "Sign in to save", exact: true })
    .click();
  await guest.waitForURL(
    (candidate) => candidate.origin === base.origin && candidate.pathname === "/auth",
  );
  assert.equal(new URL(guest.url()).searchParams.get("returnTo"), browseQuery);
  assert.equal(
    (await putOrDelete(request, "saved", liveTrack.publicId, "PUT")).status,
    401,
  );
  assert.equal(
    (await putOrDelete(request, "following", owner.publicId, "PUT")).status,
    401,
  );
  await signIn(guest, viewerFixture, browseQuery);
  await toggle(
    trackRow(guest, "Published tracks", liveTrack.title),
    "Save track",
    "Remove saved track",
  );
  await relationship(request, "saved", liveTrack.publicId, true);
  await guest.goto(url(artistPage));
  await toggle(guest, "Follow artist", "Unfollow artist");
  await relationship(request, "following", owner.publicId, true);

  await mutateRepeatedly(artist.request, "following", owner.publicId, true);
  await mutateRepeatedly(artist.request, "saved", upcomingTrack.publicId, true);
  await mutateRepeatedly(artist.request, "saved", liveTrack.publicId, true);
  await mutateRepeatedly(request, "following", owner.publicId, true);
  await mutateRepeatedly(request, "saved", liveTrack.publicId, true);
  await assertLibrary(request, {
    artists: [owner.artistName],
    tracks: [liveTrack.title],
  });
  await assertLibrary(artist.request, {
    artists: [owner.artistName],
    tracks: [upcomingTrack.title, liveTrack.title],
  });

  for (const [type, publicId] of [
    ["following", owner.publicId],
    ["saved", liveTrack.publicId],
  ]) {
    const rejected = await putOrDelete(
      request,
      type,
      publicId,
      "DELETE",
      "https://library-foreign.invalid",
    );
    assert.equal(rejected.status, 403);
    await relationship(request, type, publicId, true);
    assert.equal(
      (await putOrDelete(request, type, "not-a-public-id", "PUT")).status,
      400,
    );
    assert.equal((await putOrDelete(request, type, randomUUID(), "PUT")).status, 404);
  }
  const selfFollow = await putOrDelete(
    owner.request,
    "following",
    owner.publicId,
    "PUT",
  );
  assert.equal(selfFollow.status, 400);
  await assertLibrary(owner.request, { artists: [], tracks: [] });

  await guest.goto(base.href);
  await guest.getByRole("link", { name: "My library", exact: true }).click();
  await guest.waitForURL(url("/library"));
  await guest.getByRole("heading", { name: "My library", level: 1 }).waitFor();
  await section(guest, "Followed artists")
    .getByRole("link", { name: owner.artistName, exact: true })
    .waitFor();
  await button(
    trackRow(guest, "Saved tracks", liveTrack.title),
    "Remove saved track",
  ).click();
  await guest.getByText("You haven't saved any tracks yet.", { exact: true }).waitFor();
  await button(section(guest, "Followed artists"), "Unfollow artist").click();
  await guest
    .getByText("You aren't following any artists yet.", { exact: true })
    .waitFor();
  await mutateRepeatedly(request, "following", owner.publicId, false);
  await mutateRepeatedly(request, "saved", liveTrack.publicId, false);
  await assertLibrary(request, { artists: [], tracks: [] });
  await assertLibrary(artist.request, {
    artists: [owner.artistName],
    tracks: [upcomingTrack.title, liveTrack.title],
  });
  await mutateRepeatedly(artist.request, "saved", liveTrack.publicId, false);

  await mutateRepeatedly(request, "following", owner.publicId, true);
  await mutateRepeatedly(request, "following", artist.publicId, true);
  await mutateRepeatedly(request, "saved", liveTrack.publicId, true);
  await mutateRepeatedly(request, "saved", unavailableTrack.publicId, true);
  await renameArtist(owner);
  const renamedLibrary = await assertLibrary(request, {
    artists: [artistAlias, artist.artistName],
    tracks: [liveTrack.title, unavailableTrack.title],
  });
  assert.equal(
    renamedLibrary.follows.items.find((row) => row.artistName === artistAlias).publicId,
    owner.publicId,
  );
  const privateValues = [owner, artist, viewer].flatMap(({ email, userId }) => [
    email,
    userId,
  ]);
  privateValues.push(
    liveTrack.filename,
    upcomingTrack.filename,
    unavailableTrack.filename,
  );
  assertPublic(renamedLibrary, privateValues);
  await guest.reload();
  await section(guest, "Followed artists")
    .getByRole("link", { name: artistAlias, exact: true })
    .waitFor();
  assert.equal(
    await section(guest, "Followed artists")
      .getByText(owner.artistName, { exact: true })
      .count(),
    0,
  );

  for (const [active, rightsConfirmed] of [
    [false, true],
    [true, false],
  ]) {
    await updateTrack(owner.request, unavailableTrack, active, rightsConfirmed);
    await relationship(request, "saved", unavailableTrack.publicId, false);
    await assertLibrary(request, {
      artists: [artistAlias, artist.artistName],
      tracks: [liveTrack.title],
    });
    assert.equal(
      (await putOrDelete(artist.request, "saved", unavailableTrack.publicId, "PUT"))
        .status,
      404,
    );
    await guest.reload();
    await section(guest, "Saved tracks")
      .getByText(liveTrack.title, { exact: true })
      .waitFor();
    assert.equal(
      await trackRow(guest, "Saved tracks", unavailableTrack.title).count(),
      0,
    );
    await updateTrack(owner.request, unavailableTrack, true, true);
    await relationship(request, "saved", unavailableTrack.publicId, true);
    await assertLibrary(request, {
      artists: [artistAlias, artist.artistName],
      tracks: [liveTrack.title, unavailableTrack.title],
    });
  }
  const deleted = await owner.request.delete(
    url(`/api/tracks/${unavailableTrack.publicId}`),
    { headers: originHeaders, maxRedirects: 0 },
  );
  assert.equal(deleted.status(), 204);
  await relationship(request, "saved", unavailableTrack.publicId, false);
  await assertLibrary(request, {
    artists: [artistAlias, artist.artistName],
    tracks: [liveTrack.title],
  });

  const privateAudio = url(`/api/tracks/${liveTrack.publicId}/audio`);
  const range = { headers: { Range: "bytes=0-9" }, maxRedirects: 0 };
  assert.equal((await request.get(privateAudio, range)).status(), 404);
  const ownerAudio = await owner.request.get(privateAudio, range);
  assert.equal(ownerAudio.status(), 206);
  assert.equal((await ownerAudio.body()).byteLength, 10);
  const audioRequests = [];
  guest.on("request", (entry) => {
    const { pathname } = new URL(entry.url());
    if (/^\/api\/(?:tracks|showcase\/performances)\/.+\/audio$/.test(pathname))
      audioRequests.push(pathname);
  });
  await guest.reload();
  await guest
    .getByText("No followed artist is performing now.", { exact: true })
    .waitFor();
  await guest
    .getByText("No upcoming performances from followed artists.", { exact: true })
    .waitFor();
  await queue(owner.request, liveTrack);
  await queue(artist.request, upcomingTrack);
  const schedule = (await json(request, showcaseApi)).schedule;
  assert.deepEqual(
    schedule.map(({ title, status }) => [title, status]),
    [
      [liveTrack.title, "live"],
      [upcomingTrack.title, "scheduled"],
    ],
  );
  await guest.reload();
  const current = section(guest, "Current performance");
  const upcoming = section(guest, "Upcoming performances");
  await current.getByText(liveTrack.title, { exact: true }).waitFor();
  await upcoming.getByText(upcomingTrack.title, { exact: true }).waitFor();
  await upcoming.getByText("Scheduled", { exact: true }).waitFor();
  const alternate = await openPage(artist.context, "/library");
  await section(alternate, "Current performance")
    .getByText(liveTrack.title, { exact: true })
    .waitFor();
  await section(alternate, "Upcoming performances")
    .getByText("No upcoming performances from followed artists.", { exact: true })
    .waitFor();
  await alternate.close();
  assert.equal(await guest.locator("audio").count(), 0);
  assertPublic(await guest.locator("main").textContent(), privateValues);
  assert.deepEqual(audioRequests, []);
  await screenshot(guest, "library-desktop.png");

  const mobileContext = await browser.newContext({
    viewport: { width: 390, height: 844 },
    isMobile: true,
    hasTouch: true,
    storageState: await guestContext.storageState(),
  });
  const mobile = await openPage(mobileContext, "/library");
  await mobile.getByRole("heading", { name: "My library", level: 1 }).waitFor();
  await section(mobile, "Saved tracks")
    .getByText(liveTrack.title, { exact: true })
    .waitFor();
  assert.deepEqual(
    await mobile.evaluate(() => ({
      width: window.innerWidth,
      fits: document.documentElement.scrollWidth <= window.innerWidth,
    })),
    { width: 390, fits: true },
  );
  await screenshot(mobile, "library-390px.png");
  await section(mobile, "Followed artists")
    .getByRole("link", { name: artistAlias, exact: true })
    .click();
  await mobile.waitForURL(url(artistPage));
  await mobile.getByRole("heading", { name: artistAlias, level: 1 }).waitFor();
  await mobileContext.close();

  assert.deepEqual((await json(request, showcaseApi)).schedule, schedule);
  await current.getByRole("link", { name: "Enter the venue", exact: true }).click();
  await guest.waitForURL(url("/venue"));
  await guest.getByRole("heading", { name: liveTrack.title, exact: true }).waitFor();
  await button(guest, "Join listening").click();
  await guest.waitForFunction(() => {
    const audio = document.querySelector('[data-mode="showcase"] audio');
    return audio instanceof HTMLAudioElement && !audio.paused && audio.readyState >= 3;
  });
  console.log(
    JSON.stringify(
      {
        browser: browser.version(),
        contextualSignInAndSafeReturn: true,
        privateLibraryPerAccount: true,
        concurrentAndRepeatedFollowAndSave: true,
        sameOriginAndTargetValidation: true,
        aliasUpdatesAndPublicIds: true,
        availabilityAndRightsRestoreAndDeletion: true,
        sourceAudioStillPrivate: true,
        realCurrentAndUpcomingShowcase: true,
        unchangedQueueAndVenuePlayback: true,
        mobile390: true,
      },
      null,
      2,
    ),
  );
}

const browser = await chromium.launch({ channel: "chrome" });
try {
  if (mode === "--persist") await verifyPersistence(browser);
  else await verifyLibrary(browser);
} finally {
  await browser.close();
}
