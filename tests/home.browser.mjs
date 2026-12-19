import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { mkdir, readFile } from "node:fs/promises";
import path from "node:path";
import { chromium } from "playwright";
import {
  assertIdleAudio,
  browserTestBase,
  seedActiveShowcase,
  showcaseAudioSelector,
} from "./showcase-browser-fixture.mjs";

const base = browserTestBase(process.argv[2]);
assert.equal(
  process.env.KC_HOME_TEST_ORIGIN,
  base.origin,
  "Use an isolated home test database and set KC_HOME_TEST_ORIGIN to its loopback origin.",
);

const screenshotDir = process.env.KC_HOME_SCREENSHOT_DIR;
const viewports = [
  { width: 1440, height: 900 },
  { width: 1280, height: 720 },
  { width: 768, height: 1024 },
  { width: 390, height: 844 },
];
const guestLinks = {
  Home: "/",
  Discover: "/discover",
  Live: "/venue",
  "Sign in": "/auth",
};
const memberLinks = {
  "My library": "/library",
  Studio: "/tracks",
  Profile: "/profile",
};
const heroLinks = {
  "Discover music": "/discover",
  CONNECT: "/venue",
  "Try shared listening": "/audio-poc",
};
const nextTrackTitle = "Home Test Upcoming Artist Track";
const nextArtistName = "Home Test Upcoming Artist";
const showApi = "/api/showcase/session";

function url(route) {
  return new URL(route, base).href;
}

function section(page, name) {
  return page.getByRole("region", { name, exact: true });
}

function navigation(page) {
  return page.getByRole("navigation", { name: "Primary navigation", exact: true });
}

function main(page) {
  return page.getByRole("main");
}

async function json(request, route) {
  const response = await request.get(url(route), { maxRedirects: 0 });
  assert.equal(response.status(), 200, `GET ${route}`);
  return response.json();
}

function viewportContext(viewport) {
  const small = viewport.width <= 390;
  return {
    viewport,
    deviceScaleFactor: 1,
    isMobile: small,
    hasTouch: small,
    reducedMotion: "reduce",
  };
}

async function openHome(context) {
  const page = await context.newPage();
  page.setDefaultTimeout(12_000);
  const response = await page.goto(base.href);
  assert.equal(response?.status(), 200);
  assert.equal(page.url(), base.href);
  await main(page)
    .getByRole("heading", {
      name: "THE UNDERGROUND IS ONLINE.",
      level: 1,
      exact: true,
    })
    .waitFor();
  return page;
}

async function verifyLinks(container, links) {
  for (const [label, href] of Object.entries(links)) {
    const link = container.getByRole("link", { name: label, exact: true });
    await link.waitFor();
    const target = new URL(await link.getAttribute("href"), base);
    assert.equal(target.origin, base.origin);
    assert.equal(target.pathname, href);
  }
}

async function verifyViewport(page, viewport) {
  const measured = await page.evaluate(() => ({
    width: window.innerWidth,
    height: window.innerHeight,
    documentWidth: document.documentElement.scrollWidth,
  }));
  assert.equal(measured.width, viewport.width);
  assert.equal(measured.height, viewport.height);
  assert.ok(
    measured.documentWidth <= viewport.width,
    `Horizontal overflow at ${viewport.width}px`,
  );
  assert.equal(await main(page).count(), 1);
  assert.equal(await main(page).getByRole("heading", { level: 1 }).count(), 1);
  for (const region of ["Live & upcoming", "New music", "Artists to discover"]) {
    await section(page, region).waitFor();
  }
  await verifyLinks(navigation(page), guestLinks);
  assert.equal(
    await navigation(page)
      .getByRole("link", { name: "Home", exact: true })
      .getAttribute("aria-current"),
    "page",
  );
  await verifyLinks(main(page), heroLinks);
  const entry = main(page).getByRole("link", { name: "CONNECT", exact: true });
  assert.equal(await entry.getAttribute("data-tone"), "primary");
  const entryBounds = await entry.boundingBox();
  assert.ok(
    entryBounds &&
      entryBounds.x >= 0 &&
      entryBounds.x + entryBounds.width <= viewport.width &&
      entryBounds.y + entryBounds.height <= viewport.height,
    `Venue entry should be visible without scrolling at ${viewport.width}px`,
  );
  await assertIdleAudio(page);
  const blockedControls = await page
    .locator(".service-nav-link, .service-button")
    .evaluateAll((controls) =>
      controls
        .filter((control) => {
          const { width, height } = control.getBoundingClientRect();
          return width < 44 || height < 44 || control.scrollWidth > control.clientWidth;
        })
        .map((control) => control.textContent.trim()),
    );
  assert.deepEqual(
    blockedControls,
    [],
    `Clipped or undersized controls at ${viewport.width}px`,
  );
}

async function verifyKeyboard(page) {
  await page.keyboard.press("Tab");
  const skip = page.getByRole("link", { name: "Skip to main content", exact: true });
  await skip.waitFor();
  await verifyFocus(skip);
  assert.equal(await skip.getAttribute("href"), "#main-content");
  await page.keyboard.press("Enter");
  await page.waitForURL(url("/#main-content"));

  const discover = main(page).getByRole("link", {
    name: "Discover music",
    exact: true,
  });
  for (
    let i = 0;
    i < 20 && !(await discover.evaluate((link) => link === document.activeElement));
    i++
  ) {
    await page.keyboard.press("Tab");
  }
  await verifyFocus(discover);
  await page.keyboard.press("Enter");
  await page.waitForURL(url("/discover"));
  await page
    .getByRole("heading", { name: "Discover music", level: 1, exact: true })
    .waitFor();
  assert.equal(
    await navigation(page)
      .getByRole("link", { name: "Discover", exact: true })
      .getAttribute("aria-current"),
    "page",
  );

  const returnTo = "/discover?q=return+context&page=2";
  await page.goto(url(returnTo));
  const signIn = navigation(page).getByRole("link", { name: "Sign in", exact: true });
  await signIn.waitFor();
  const target = new URL(await signIn.getAttribute("href"), base);
  assert.equal(target.origin, base.origin);
  assert.equal(target.pathname, "/auth");
  assert.equal(target.searchParams.get("returnTo"), returnTo);
}

async function verifyFocus(link) {
  assert.equal(
    await link.evaluate((element) => {
      const { x, y, width, height } = element.getBoundingClientRect();
      const style = getComputedStyle(element);
      return (
        element.matches(":focus-visible") &&
        x >= 0 &&
        y >= 0 &&
        width > 0 &&
        height > 0 &&
        style.outlineStyle !== "none" &&
        Number.parseFloat(style.outlineWidth) > 0
      );
    }),
    true,
  );
}

async function screenshot(page, filename) {
  if (!screenshotDir) return;
  await mkdir(screenshotDir, { recursive: true });
  await page.evaluate(() => document.fonts.ready);
  await page.screenshot({
    path: path.join(screenshotDir, filename),
    fullPage: true,
    animations: "disabled",
  });
}

async function seedUpcoming(context) {
  const page = await context.newPage();
  page.setDefaultTimeout(12_000);
  await page.goto(url("/auth"));
  assert.equal(new URL(page.url()).origin, base.origin);
  const form = page.locator("form");
  await form
    .locator('input[name="email"]')
    .fill(`home-test-${randomUUID()}@example.test`);
  await form.locator('input[name="password"]').fill(`HomeTest!${randomUUID()}`);
  await form.locator('input[name="displayName"]').fill(nextArtistName);
  await form.locator('input[name="artistName"]').fill(nextArtistName);
  await form.locator('button[type="submit"]').click();
  await page.waitForURL(url("/profile"));
  await page.close();

  const audio = await readFile(
    new URL("../public/audio/basement-signal.wav", import.meta.url),
  );
  const headers = { Origin: base.origin };
  const upload = await context.request.post(url("/api/tracks"), {
    headers,
    maxRedirects: 0,
    multipart: {
      title: nextTrackTitle,
      description: "Repository's original demo recording used in isolation.",
      contentType: "human",
      rightsConfirmed: "true",
      file: { name: "original-home-fixture.wav", mimeType: "audio/wav", buffer: audio },
    },
  });
  assert.equal(upload.status(), 201);
  const { publicId } = await upload.json();
  assert.equal(typeof publicId, "string");
  const queue = await context.request.post(url("/api/showcase/queue"), {
    headers,
    maxRedirects: 0,
    data: { trackPublicId: publicId },
  });
  assert.equal(queue.status(), 201);
}

async function assertCatalogAndShowcase(page, track) {
  const hero = main(page).locator('section[aria-labelledby="welcome-heading"]');
  await hero.getByText("Live now", { exact: true }).waitFor();
  await hero.getByText(track.title, { exact: true }).waitFor();
  const stage = section(page, "Live & upcoming");
  await stage.getByText("Next performance", { exact: true }).waitFor();
  await stage.getByText(nextTrackTitle, { exact: true }).waitFor();
  await section(page, "New music").getByText(nextTrackTitle, { exact: true }).waitFor();
  await section(page, "Artists to discover")
    .getByText(nextArtistName, { exact: true })
    .waitFor();
  await assertIdleAudio(page);
}

function audioRequestsOn(page) {
  const requests = [];
  page.on("request", (request) => {
    const { pathname } = new URL(request.url());
    if (
      pathname.startsWith("/audio/") ||
      /^\/api\/(?:tracks|showcase\/performances)\/.+\/audio$/.test(pathname)
    ) {
      requests.push(pathname);
    }
  });
  return requests;
}

const browser = await chromium.launch({ channel: "chrome" });
try {
  const preflight = await browser.newContext();
  const request = preflight.request;
  assert.equal((await json(request, "/api/venue/identity")).mode, "local");
  assert.deepEqual((await json(request, showApi)).schedule, []);
  for (const route of ["tracks", "artists"]) {
    assert.deepEqual((await json(request, `/api/discovery/${route}`)).items, []);
  }
  await preflight.close();

  for (const viewport of viewports) {
    const context = await browser.newContext(viewportContext(viewport));
    const page = await openHome(context);
    await verifyViewport(page, viewport);
    await section(page, "Live & upcoming")
      .getByText("No performance is live right now.", { exact: true })
      .waitFor();
    for (const [region, message] of [
      ["New music", "No published tracks are available yet."],
      ["Artists to discover", "No public artists are available yet."],
    ]) {
      await section(page, region).getByText(message, { exact: true }).waitFor();
      assert.equal(await section(page, region).getByRole("listitem").count(), 0);
    }
    assert.equal(
      await navigation(page)
        .getByRole("link", { name: "My library", exact: true })
        .count(),
      0,
    );
    await verifyKeyboard(page);
    await context.close();
  }

  const liveTrack = await seedActiveShowcase(browser, base);
  const memberContext = await browser.newContext(viewportContext(viewports[0]));
  await seedUpcoming(memberContext);
  const schedule = (await json(memberContext.request, showApi)).schedule;
  assert.deepEqual(
    schedule.map(({ title, status }) => [title, status]),
    [
      [liveTrack.title, "live"],
      [nextTrackTitle, "scheduled"],
    ],
  );

  const memberHome = await openHome(memberContext);
  await assertCatalogAndShowcase(memberHome, liveTrack);
  await verifyLinks(navigation(memberHome), memberLinks);
  await navigation(memberHome)
    .getByRole("button", { name: "Sign out", exact: true })
    .waitFor();
  const librarySection = section(memberHome, "Your library");
  await librarySection.locator('a[href="/library"]').waitFor();
  await librarySection.locator('a[href="/library#followed-on-stage"]').waitFor();
  await screenshot(memberHome, "home-member-1440x900.png");
  await navigation(memberHome)
    .getByRole("link", { name: "My library", exact: true })
    .click();
  await memberHome.waitForURL(url("/library"));
  await memberHome
    .getByRole("heading", { name: "My library", level: 1, exact: true })
    .waitFor();

  const mobileMember = await browser.newContext({
    ...viewportContext(viewports[3]),
    storageState: await memberContext.storageState(),
  });
  const mobileMemberHome = await openHome(mobileMember);
  await verifyLinks(navigation(mobileMemberHome), memberLinks);
  await section(mobileMemberHome, "Your library").waitFor();
  assert.equal(
    await mobileMemberHome.evaluate(() => document.documentElement.scrollWidth),
    390,
  );
  await mobileMember.close();

  for (const viewport of [viewports[0], viewports[3]]) {
    const context = await browser.newContext(viewportContext(viewport));
    const page = await context.newPage();
    page.setDefaultTimeout(12_000);
    const audioRequests = audioRequestsOn(page);
    await page.goto(base.href);
    await verifyViewport(page, viewport);
    await assertCatalogAndShowcase(page, liveTrack);
    const entry = main(page).getByRole("link", {
      name: "CONNECT",
      exact: true,
    });
    const dock = page.getByRole("button", { name: "Join listening", exact: true });
    await dock.waitFor();
    assert.equal(
      await entry.evaluate((link) => {
        const { left, right, top, bottom } = link.getBoundingClientRect();
        return [top + 1, (top + bottom) / 2, bottom - 1].every((y) =>
          link.contains(document.elementFromPoint((left + right) / 2, y)),
        );
      }),
      true,
      `The live player must not obscure venue entry at ${viewport.width}px`,
    );
    assert.deepEqual(audioRequests, [], "Landing pages should never request audio.");
    await screenshot(page, `home-live-${viewport.width}x${viewport.height}.png`);

    if (viewport.width === 1440) {
      await main(page).getByRole("link", { name: "CONNECT", exact: true }).click();
      await page.waitForURL(url("/venue"));
      await page.getByRole("heading", { name: liveTrack.title, exact: true }).waitFor();
      const audio = page.locator(showcaseAudioSelector);
      assert.equal(await audio.evaluate((element) => element.paused), true);
      await page.getByRole("button", { name: "Join listening", exact: true }).click();
      await page.waitForFunction(() => {
        const player = document.querySelector('[data-playback-engine="showcase"]');
        return (
          player instanceof HTMLAudioElement && !player.paused && player.readyState >= 3
        );
      });
    }
    await context.close();
  }

  assert.deepEqual((await json(memberContext.request, showApi)).schedule, schedule);
  await navigation(memberHome)
    .getByRole("button", { name: "Sign out", exact: true })
    .click();
  await memberHome.waitForURL(base.href);
  await navigation(memberHome)
    .getByRole("link", { name: "Sign in", exact: true })
    .waitFor();
  assert.equal(
    await navigation(memberHome)
      .getByRole("link", { name: "My library", exact: true })
      .count(),
    0,
  );
  const privateLibrary = await memberContext.request.get(
    url("/api/engagement/follows"),
  );
  assert.equal(privateLibrary.status(), 401);

  console.log(
    JSON.stringify(
      {
        browser: browser.version(),
        viewports: viewports.map(({ width, height }) => `${width}x${height}`),
        guestEmptyState: true,
        navigationAndKeyboardFocus: true,
        memberLibraryAccess: true,
        signOutRevokesLibraryAccess: true,
        realCurrentAndUpcomingShowcase: true,
        realCatalogAndArtists: true,
        homepageMakesNoAudioRequests: true,
        venuePlaysOnlyAfterExplicitJoin: true,
        sharedQueueUnchangedByBrowsing: true,
      },
      null,
      2,
    ),
  );
} finally {
  await browser.close();
}
