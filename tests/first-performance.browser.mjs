import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { fileURLToPath } from "node:url";
import { chromium } from "playwright";
import {
  browserTestBase,
  requireIsolatedShowcaseOrigin,
} from "./showcase-browser-fixture.mjs";

const base = browserTestBase(process.argv[2]);
requireIsolatedShowcaseOrigin(base);
const browser = await chromium.launch({ channel: "chrome" });
const token = randomUUID().slice(0, 8);
const title = "Basement Signal";
const artistName = "First Show Artist";

async function register(page, role, name) {
  await page.goto(base.href);
  await page.getByRole("link", { name: "Sign in", exact: true }).click();
  await page.getByRole("tab", { name: "Create account" }).click();
  await page.getByLabel("Display name").fill(name);
  await page.getByLabel("Email").fill(`first-show-${role}-${token}@example.test`);
  await page.getByLabel("Password").fill(`LocalFirstShow!${token}`);
  await page.getByRole("button", { name: "Create account", exact: true }).click();
  await page.waitForURL("**/profile");
  await page.getByLabel("Artist name (optional)").waitFor();
}

try {
  const artist = await browser.newPage();
  const audience = await browser.newPage();
  for (const page of [artist, audience]) page.setDefaultTimeout(15_000);
  await register(artist, "artist", artistName);
  await register(audience, "audience", "First Show Audience");
  await audience.getByRole("link", { name: "Live", exact: true }).click();
  await audience
    .getByTestId("world-hud-brand")
    .waitFor()
    .catch(async (error) => {
      console.error(
        "Venue destination:",
        new URL(audience.url()).pathname,
        await audience.locator("h1").allTextContents(),
      );
      throw error;
    });
  await audience.getByRole("button", { name: "Join listening", exact: true }).click();

  const profileUploadLink = artist.getByRole("link", {
    name: "Upload a track",
    exact: true,
  });
  await profileUploadLink.click();
  await artist.waitForURL("**/tracks#upload-audio");
  await artist.getByRole("heading", { name: "Studio", exact: true }).waitFor();
  await artist.getByLabel("Title", { exact: true }).fill(title);
  await artist
    .getByLabel("Audio file")
    .setInputFiles(
      fileURLToPath(new URL("../public/audio/basement-signal.wav", import.meta.url)),
    );
  await artist.getByRole("checkbox", { name: /I confirm/ }).check();
  await artist.getByRole("button", { name: "Upload track" }).click();
  await artist.getByText("Track uploaded and validated.", { exact: true }).waitFor();
  const uploadedTrackLink = artist.getByRole("link", { name: "Go to uploaded track" });
  const trackTarget = await uploadedTrackLink.getAttribute("href");
  assert.match(trackTarget, /^#track-name-/);
  await uploadedTrackLink.click();
  await artist.waitForURL((url) => url.hash === trackTarget);
  await artist
    .getByRole("article", { name: title })
    .getByRole("button", { name: "Perform in showcase" })
    .click();
  await artist.waitForURL("**/venue");
  await artist
    .getByTestId("world-stage-card")
    .getByRole("link", { name: title })
    .waitFor();

  const stage = audience.getByTestId("world-stage-card");
  await stage.getByRole("link", { name: title }).waitFor();
  await audience.waitForFunction(() => {
    const audio = document.querySelector('[data-playback-engine="showcase"]');
    return audio instanceof HTMLAudioElement && !audio.paused && audio.currentTime > 0;
  });
  const stageArtist = stage.getByRole("link", { name: artistName, exact: true });
  await stageArtist.click();

  await audience.getByRole("button", { name: "Follow artist", exact: true }).click();
  await audience
    .getByRole("button", { name: "Unfollow artist", exact: true })
    .waitFor();
  await audience.reload();
  await audience
    .getByRole("button", { name: "Unfollow artist", exact: true })
    .waitFor();
  const profilePath = new URL(audience.url()).pathname;
  await audience.getByRole("link", { name: "My library" }).click();
  await audience.locator(`main a[href="${profilePath}"]`).first().waitFor();
  console.log(
    JSON.stringify({
      browser: browser.version(),
      signup: true,
      upload: true,
      live3D: true,
      audiencePlayback: true,
      followPersisted: true,
    }),
  );
} finally {
  await browser.close();
}
