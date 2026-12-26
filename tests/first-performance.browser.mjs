import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { fileURLToPath } from "node:url";
import { chromium } from "playwright";
import {
  browserTestBase,
  requireIsolatedShowcaseOrigin,
} from "./showcase-browser-fixture.mjs";

const checkMusic = process.env.KC_CHECK_STAGE_MUSIC === "1";
const base = browserTestBase(process.argv[2]);
requireIsolatedShowcaseOrigin(base);
const mic = process.env.KC_CHECK_VENUE_MIC === "1";
const browser = await chromium.launch({
  channel: "chrome",
  args: mic
    ? ["--use-fake-device-for-media-stream", "--use-fake-ui-for-media-stream"]
    : [],
});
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

async function verifyVoice(artist, audience) {
  await artist.getByTestId("world-live-controls").click();
  await artist.getByRole("button", { name: "Start microphone", exact: true }).click();
  await artist
    .getByText("Your microphone is live for connected audience members.")
    .waitFor();
  async function receive() {
    await audience.waitForFunction(() => {
      const a = document.querySelector('[data-playback-engine="voice"]');
      return (
        a?.srcObject?.getAudioTracks().some((t) => t.readyState === "live") && !a.paused
      );
    });
    const peak = await audience.evaluate(async () => {
      const ctx = new AudioContext();
      try {
        await ctx.resume();
        const node = ctx.createMediaStreamSource(
          document.querySelector('[data-playback-engine="voice"]').srcObject,
        );
        const meter = ctx.createAnalyser();
        node.connect(meter);
        const samples = new Float32Array(meter.fftSize);
        let peak = 0;
        for (let i = 0; i < 40 && peak < 0.001; i++) {
          await new Promise((r) => setTimeout(r, 75));
          meter.getFloatTimeDomainData(samples);
          for (const sample of samples) peak = Math.max(peak, Math.abs(sample));
        }
        return peak;
      } finally {
        await ctx.close();
      }
    });
    assert.ok(peak > 0.001, "silent remote stream");
    console.log("Remote synthetic microphone peak", peak);
  }
  await receive();
  await audience.context().setOffline(true);
  await audience.waitForTimeout(2200);
  await audience.context().setOffline(false);
  const start = performance.now();
  await audience.reload();
  await audience.getByRole("button", { name: "Join listening", exact: true }).click();
  await receive();
  console.log(
    "Voice recovered after offline + reload + consent, ms",
    Math.round(performance.now() - start),
  );
  await artist.getByTestId("world-dock-close").click();
  await artist.getByTestId("world-header-leave").click();
  await artist.getByRole("dialog").getByRole("link").click();
  await artist.waitForURL(base.href);
  await audience.waitForFunction(
    () =>
      !document
        .querySelector('[data-playback-engine="voice"]')
        ?.srcObject?.getAudioTracks()
        .some((t) => t.readyState === "live"),
  );
  console.log("Artist exit stopped voice");
}

async function run() {
  const artist = await browser.newPage();
  const audience = await browser.newPage();
  for (const page of [artist, audience]) page.setDefaultTimeout(15_000);
  await register(artist, "artist", artistName);
  await register(audience, "audience", "First Show Audience");
  if (checkMusic) {
    await audience.goto(new URL("/venue?worldDiagnostics=1", base).href);
  } else {
    await audience.getByRole("link", { name: "Live", exact: true }).click();
  }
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
  if (mic) return verifyVoice(artist, audience);
  if (checkMusic) {
    await audience.waitForFunction(() => {
      const state = window.venueRenderSnapshot?.();
      return state?.stage?.reactive && state.stage.bass > 0.05 && state.player?.dancing;
    });
    await artist.goto(new URL("/venue?worldDiagnostics=1", base).href);
    await artist.waitForFunction(() =>
      window
        .venueRenderSnapshot?.()
        .actors.some((actor) => actor.displayName === "First Show Audience"),
    );
    await artist.getByTestId("world-live-controls").click();
    await artist.getByTestId("desk-Acid").click();
    await audience.waitForFunction(
      () => window.venueRenderSnapshot()?.stage?.look === "Acid",
    );
    await artist.getByTestId("desk-Fog").click();
    await audience.waitForFunction(() => !!window.venueRenderSnapshot()?.desk?.fogAt);
    await artist.locator("summary").filter({ hasText: "Cue sheet" }).click();
    await artist.getByTestId("analyze-song").click();
    await artist
      .getByTestId("map-result")
      .filter({ hasText: /BPM|Tempo uncertain/ })
      .waitFor();
    const elapsed = await audience
      .locator('[data-playback-engine="showcase"]')
      .evaluate((el) => el.currentTime);
    await artist
      .getByRole("spinbutton", { name: "Seconds", exact: true })
      .fill(String(Math.ceil(elapsed) + 3));
    await artist.getByRole("combobox", { name: "Cue sheet" }).selectOption("Halogen");
    await artist.getByRole("button", { name: "Add cue", exact: true }).click();
    await artist.getByTestId("apply-program").click();
    await audience.waitForFunction(
      () =>
        window.venueRenderSnapshot().stage.look === "Halogen" &&
        window.venueRenderSnapshot().desk?.cursor === 1,
    );
    console.log(
      "Cue sheet executed on audience",
      await artist.getByTestId("map-result").textContent(),
    );
    await audience.getByTestId("world-panel-schedule").click();
    assert.equal(await audience.getByTestId("desk-Acid").count(), 0);
    await audience.getByRole("button", { name: /Applause/ }).click();
    await artist.waitForFunction(
      () => window.venueRenderSnapshot().stage?.feedback > 0,
    );
    console.log("Audience applause reached the artist, no audience desk");
    await audience.getByTestId("world-dock-close").click();
    await audience.getByTestId("world-header-settings").click();
    await audience.getByTestId("venue-camera").selectOption("eyes");
    await audience.waitForFunction(
      () => window.venueRenderSnapshot().cameraMode === "eyes",
    );
    await audience.getByTestId("venue-distance").check();
    await audience.waitForFunction(
      () => document.querySelector('[data-playback-engine="showcase"]').volume < 1,
    );
    await audience.getByTestId("venue-distance").uncheck();
    await audience.getByTestId("venue-camera").selectOption("follow");
    await audience.getByText("My look", { exact: true }).click();
    const outfit = await audience.evaluate(
      () => window.venueRenderSnapshot().player.outfit,
    );
    await audience.getByTestId("style-outfit").click();
    await artist.waitForFunction(
      (value) =>
        window
          .venueRenderSnapshot()
          .actors.some(
            (actor) =>
              actor.displayName === "First Show Audience" && actor.outfit === value,
          ),
      (outfit + 1) % 12,
    );
    await audience.getByTestId("world-dock-close").click();
    await audience.evaluate(() => localStorage.clear());
    await audience.reload();
    await audience.waitForFunction(
      (value) => window.venueRenderSnapshot?.()?.player?.outfit === value,
      (outfit + 1) % 12,
    );
    const join = audience.getByRole("button", { name: "Join listening", exact: true });
    if (await join.isVisible()) await join.click();
    await audience.waitForFunction(() => window.venueRenderSnapshot().player?.dancing);
    console.log(
      "Performer scene and fog received; camera, distance audio and shared outfit verified",
    );
    const move = await audience.evaluate(() =>
      window.venueRenderSnapshot().player.dance === 5 ? 2 : 5,
    );
    await audience.keyboard.press(String(move));
    await audience.waitForFunction((value) => {
      const player = window.venueRenderSnapshot().player;
      return player.dance === value && player.dancing;
    }, move);
    await artist.waitForFunction(
      (value) =>
        window
          .venueRenderSnapshot?.()
          .actors.some(
            (actor) =>
              actor.displayName === "First Show Audience" &&
              actor.target.dance === value,
          ),
      move,
    );
    console.log(
      "Showcase audio drives the stage and audience dance, move shared with artist",
    );
  }
  assert.equal(await artist.getByTestId("world-stage-follow").count(), 0);
  const follow = stage.getByTestId("world-stage-follow");
  const selected = (value) =>
    stage.locator(`[data-testid="world-stage-follow"][aria-pressed="${value}"]`);
  await selected(false).waitFor();
  const currentTime = () =>
    audience.locator('[data-playback-engine="showcase"]').evaluate((audio) => {
      if (!audio.paused) return audio.currentTime;
      return -1;
    });
  const before = await currentTime();
  assert.ok(before >= 0);
  await follow.click();
  await selected(true).waitFor();
  assert.equal(new URL(audience.url()).pathname, "/venue");
  assert.ok((await currentTime()) >= before);
  const roster = audience.getByTestId("world-panel-roster");
  if ((await roster.getAttribute("aria-expanded")) !== "true") await roster.click();
  await audience
    .getByTestId("world-roster-user")
    .filter({ hasText: artistName })
    .click();
  await audience
    .getByTestId("world-user-menu")
    .getByRole("button", { name: "View profile", exact: true })
    .click();
  const profile = audience.getByTestId("world-music-profile");
  await profile.getByRole("button", { name: "Unfollow artist", exact: true }).click();
  await selected(false).waitFor();
  await follow.click();
  await profile.getByRole("button", { name: "Unfollow artist", exact: true }).waitFor();
  await audience.getByTestId("world-window-close").click();
  if ((await roster.getAttribute("aria-expanded")) === "true") await roster.click();
  await follow.click();
  await selected(false).waitFor();
  await audience.setViewportSize({ width: 390, height: 844 });
  const button = await follow.boundingBox();
  const card = await stage.boundingBox();
  assert.ok(
    button &&
      card &&
      button.x >= card.x &&
      button.x + button.width <= card.x + card.width &&
      card.x + card.width <= 390,
  );
  await follow.click();
  await selected(true).waitFor();
  await audience.setViewportSize({ width: 1280, height: 720 });
  const stageArtist = stage.getByRole("link", { name: artistName, exact: true });
  await stageArtist.click();
  await audience.getByRole("button", { name: "Unfollow artist", exact: true }).click();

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
      stageFollow: true,
      profileFollowSync: true,
      mobileStageFollow: true,
      followPersisted: true,
    }),
  );
}
try {
  await run();
} finally {
  await browser.close();
}
