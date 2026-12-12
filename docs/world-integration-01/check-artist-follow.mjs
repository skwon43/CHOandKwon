import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { mkdir, writeFile } from "node:fs/promises";
import { dirname, resolve } from "node:path";
import { parseArgs } from "node:util";
import { chromium, request } from "playwright";
import { browserTestBase, requireIsolatedShowcaseOrigin } from "../../tests/showcase-browser-fixture.mjs";

const { values } = parseArgs({ options: {
  origin: { type: "string" },
  output: { type: "string" },
} });
const base = browserTestBase(values.origin);
requireIsolatedShowcaseOrigin(base);
const output = resolve(values.output);
await mkdir(dirname(output), { recursive: true });

const evidence = { status: "FAIL", origin: base.origin, steps: [], errors: [] };
async function checkpoint(step) {
  evidence.steps.push(step);
  await writeFile(output, JSON.stringify(evidence, null, 2) + "\n");
  console.log(step);
}
async function checked(response, status, name) {
  assert.equal(response.status(), status, name);
  return response.json();
}
async function register(api, name, artistName) {
  const id = randomUUID();
  await checked(await api.post(base.origin + "/api/auth/sign-up/email", {
    headers: { Origin: base.origin },
    data: { name, email: id + "@example.test", password: "LocalFollow!" + id },
    timeout: 15_000,
  }), 200, "Sign up local fixture");
  const profile = await checked(await api.put(base.origin + "/api/profile", {
    headers: { Origin: base.origin },
    data: { displayName: name, artistName, bio: "", location: "", timeZone: "UTC", preferredLocale: "en" },
    timeout: 15_000,
  }), 200, "Save local fixture profile");
  assert.ok(profile.publicId);
  return profile.publicId;
}

async function click(page, selector, label) {
  await page.waitForFunction(({ selector, label }) => {
    const target = [...document.querySelectorAll(selector)].find((item) =>
      item instanceof HTMLButtonElement && !item.disabled &&
      (!label || item.textContent.trim() === label) && item.getClientRects().length);
    if (!target) return false;
    target.click();
    return true;
  }, { selector, label }, { polling: 100, timeout: 12_000 });
}

const browser = await chromium.launch({ channel: "chrome", headless: true });
const artist = await request.newContext({
  extraHTTPHeaders: { Origin: base.origin, "Sec-Fetch-Site": "same-origin" },
  timeout: 15_000,
});
let connection;
try {
  const publicId = await register(artist, "Local profile artist", "Profile Test Artist");
  const discovery = await checked(await artist.get(base.origin + "/api/discovery/artists/" + publicId), 200, "Public artist");
  assert.equal(discovery.artist.publicId, publicId);
  connection = randomUUID();
  const worldPath = base.origin + "/api/venue/world";
  const presence = await checked(await artist.post(worldPath, {
    data: { type: "join", connectionId: connection },
  }), 200, "Artist fixture joined");
  assert.equal(presence.active, true);
  await checkpoint("Artist profile and active venue presence verified.");

  const viewer = await browser.newContext({
    viewport: { width: 1280, height: 800 }, reducedMotion: "reduce", serviceWorkers: "block",
  });
  await viewer.route("**/*", (route) =>
    new URL(route.request().url()).origin === base.origin ? route.continue() : route.abort());
  await register(viewer.request, "Local profile viewer", "");
  const page = await viewer.newPage();
  page.on("pageerror", (error) => evidence.errors.push(error.message));
  assert.equal((await page.goto(base.origin + "/venue", { waitUntil: "domcontentloaded", timeout: 20_000 })).status(), 200);
  await page.waitForFunction(() =>
    document.querySelector('[data-world-connection="connected"] [data-venue-mode="lite"]'),
  null, { polling: 100, timeout: 15_000 });
  await checkpoint("Viewer entered the lightweight /venue.");
  await click(page, '[data-testid="world-panel-roster"]');
  await click(page, `[data-guest-id="${publicId}"] [data-testid="world-roster-user"]`);
  await click(page, `[data-testid="world-user-menu"][data-user-id="${publicId}"] button`, "View profile");
  const profile = `[data-testid="world-music-profile"][data-user-id="${publicId}"][data-profile-kind="artist"]`;
  const follow = base.origin + "/api/engagement/follows/" + publicId;
  await checkpoint("The selected roster artist's profile opened.");
  for (const [label, nextLabel, following] of [
    ["Follow artist", "Unfollow artist", true],
    ["Unfollow artist", "Follow artist", false],
  ]) {
    await click(page, profile + " button", label);
    await checkpoint(label + " dispatched from the venue profile.");
    await page.getByRole("button", { name: nextLabel, exact: true }).waitFor({ timeout: 12_000 });
    assert.deepEqual(await checked(await viewer.request.get(follow, { timeout: 12_000 }), 200, "Saved follow state"), { following });
    assert.equal(await page.locator(profile).count(), 1);
    assert.equal(new URL(page.url()).pathname, "/venue");
    await checkpoint(label + " updated the saved state and kept the profile open.");
  }
  assert.deepEqual(evidence.errors, []);
  evidence.status = "PASS";
} catch (error) {
  evidence.error = error.stack;
  throw error;
} finally {
  try {
    await writeFile(output, JSON.stringify(evidence, null, 2) + "\n");
  } finally {
    if (connection) {
      await artist.post(base.origin + "/api/venue/world", {
        data: { type: "leave", connectionId: connection }, timeout: 3000,
      }).catch(() => {});
    }
    await Promise.all([artist.dispose(), browser.close()]);
  }
}
