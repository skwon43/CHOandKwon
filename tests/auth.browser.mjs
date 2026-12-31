import assert from "node:assert/strict";
import { chromium } from "playwright";

const base = new URL(process.argv[2] ?? "http://127.0.0.1:3000");
assert.equal(base.hostname, "127.0.0.1", "Use the local loopback server.");
const password = "LocalPhase03!Password";
const unique =
  process.env.KC_AUTH_TEST_ID ?? `${Date.now()}-${Math.random().toString(16).slice(2)}`;
const firstEmail = `alice-${unique}@example.test`;
const secondEmail = `bob-${unique}@example.test`;
const browsers = [];

async function register(page, { email, displayName, artistName }) {
  await page.goto(new URL("/auth", base).href);
  await page.getByLabel("Display name").fill(displayName);
  await page.getByLabel("Email").fill(email);
  await page.getByLabel("Password").fill(password);
  await page.getByLabel("Artist name (optional)").fill(artistName);
  await page.getByLabel("Activity region (optional)").fill("Chicago");
  await page.getByLabel("Short bio (optional)").fill("Independent local artist.");
  await page.locator('form button[type="submit"]').click();
  await Promise.race([
    page.waitForURL(new URL("/profile", base).href, { timeout: 30_000 }),
    page
      .locator('form [role="alert"]')
      .waitFor({ timeout: 30_000 })
      .then(async () => {
        throw new Error(
          `Registration failed: ${await page.locator('form [role="alert"]').textContent()}`,
        );
      }),
  ]);
  await page.getByLabel("Display name").waitFor();
  const identity = await page.getByText(/^Public ID:/).textContent();
  const publicId = identity?.match(/[0-9a-f-]{36}/i)?.[0];
  assert.ok(publicId, "A public profile ID must be shown.");
  return publicId;
}

async function signIn(page, email, submittedPassword = password) {
  await page.goto(new URL("/auth", base).href);
  await page.getByRole("tab", { name: "Sign in" }).click();
  await page.getByLabel("Email").fill(email);
  await page.getByLabel("Password").fill(submittedPassword);
  await page.locator('form button[type="submit"]').click();
}

async function selfId(page) {
  const id = await page
    .locator('[data-local="true"]')
    .getAttribute("data-guest-id", { timeout: 8_000 });
  assert.ok(id);
  return id;
}

try {
  const chrome = await chromium.launch({ channel: "chrome" });
  browsers.push(chrome);
  const edge = await chromium.launch({ channel: "msedge" });
  browsers.push(edge);
  const firstContext = await chrome.newContext();
  const secondContext = await edge.newContext();
  const anonymousContext = await chrome.newContext({
    viewport: { width: 390, height: 840 },
  });
  const first = await firstContext.newPage();
  const second = await secondContext.newPage();
  const anonymous = await anonymousContext.newPage();
  for (const page of [first, second, anonymous]) {
    page.setDefaultTimeout(15000);
    page.on("response", (r) => {
      const path = new URL(r.url()).pathname;
      if (path.startsWith("/api/auth/") && r.request().method() === "POST")
        console.log("Auth response", path, r.status());
    });
    page.on("pageerror", (error) => console.error("PAGE ERROR", error));
  }

  await anonymous.goto(new URL("/auth?mode=signin&returnTo=%2Fvenue", base).href);
  await anonymous
    .getByRole("link", { name: "Trouble signing in?", exact: true })
    .click();
  await anonymous.waitForURL(new URL("/auth/recover?next=venue", base).href);
  await anonymous
    .getByText("Password reset emails are unavailable right now.")
    .waitFor();
  assert.equal(await anonymous.locator("main form").count(), 0);
  const recoveryGap = await anonymous.locator("main h1").evaluate((title) => {
    const card = title.nextElementSibling;
    return card
      ? card.getBoundingClientRect().top - title.getBoundingClientRect().bottom
      : 0;
  });
  assert.ok(recoveryGap >= 12, "The recovery heading needs space above the card.");
  assert.equal(
    await anonymous.getByRole("link", { name: "Contact support", exact: true }).count(),
    0,
  );
  assert.ok(
    await anonymous.evaluate(
      () => document.documentElement.scrollWidth <= window.innerWidth,
    ),
  );
  await anonymous.getByRole("link", { name: "Listen as a guest", exact: true }).click();
  await anonymous.waitForURL(new URL("/listen", base).href);
  await anonymous.locator("main h1").first().waitFor();
  await anonymous.goBack();
  await anonymous.waitForURL(new URL("/auth/recover?next=venue", base).href);
  await anonymous.getByRole("link", { name: "Sign in", exact: true }).click();
  await anonymous.waitForURL(new URL("/auth?mode=signin&returnTo=%2Fvenue", base).href);
  console.log("PASS mobile recovery help without mail, guest link, venue return");

  const firstId = await register(first, {
    email: firstEmail,
    displayName: "Shared Name",
    artistName: "Alice Noise",
  });
  await first.reload();
  await first.getByLabel("Display name").waitFor();
  assert.equal(await first.getByLabel("Display name").inputValue(), "Shared Name");

  const secondId = await register(second, {
    email: secondEmail,
    displayName: "Shared Name",
    artistName: "Bob Static",
  });
  assert.notEqual(firstId, secondId);

  await second.getByLabel("Display name").fill("Bob Static");
  await second.getByRole("button", { name: "Save profile" }).click();
  await second.getByText("Profile saved.").waitFor();

  await first.getByLabel("Display name").fill("Alice Updated");
  await first.getByRole("button", { name: "Save profile" }).click();
  await first.getByText("Profile saved.").waitFor();

  const own = await first.evaluate(async () => {
    const response = await fetch("/api/profile", { cache: "no-store" });
    return { status: response.status, body: await response.json() };
  });
  assert.equal(own.status, 200);
  assert.equal(own.body.email, firstEmail);
  assert.equal(own.body.displayName, "Alice Updated");

  const publicProfile = await second.evaluate(async (publicId) => {
    const response = await fetch(`/api/profiles/${publicId}`);
    return { status: response.status, body: await response.json() };
  }, firstId);
  assert.equal(publicProfile.status, 200);
  assert.equal(publicProfile.body.displayName, "Alice Updated");
  assert.equal("email" in publicProfile.body, false);
  assert.equal("userId" in publicProfile.body, false);

  const forbiddenPublicMutation = await second.evaluate(async (publicId) => {
    const response = await fetch(`/api/profiles/${publicId}`, {
      method: "PUT",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ displayName: "Taken over" }),
    });
    return response.status;
  }, firstId);
  assert.equal(forbiddenPublicMutation, 405);

  const injectedOwner = await second.evaluate(async (userId) => {
    const response = await fetch("/api/profile", {
      method: "PUT",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        userId,
        displayName: "Bob Static",
        artistName: "",
        bio: "",
        location: "",
        timeZone: "UTC",
        preferredLocale: "en",
      }),
    });
    return response.status;
  }, firstId);
  assert.equal(injectedOwner, 400);

  const crossOriginUpdate = await firstContext.request.put(
    new URL("/api/profile", base).href,
    {
      headers: {
        "Content-Type": "application/json",
        Origin: "http://untrusted.example",
      },
      data: {
        displayName: "Cross Origin",
        artistName: "",
        bio: "",
        location: "",
        timeZone: "UTC",
        preferredLocale: "en",
      },
    },
  );
  assert.equal(crossOriginUpdate.status(), 403);

  await anonymous.goto(new URL("/profile", base).href);
  await anonymous.waitForURL(
    new URL("/auth?mode=signin&returnTo=%2Fprofile", base).href,
  );
  assert.equal(
    await anonymous.getByRole("tab", { name: "Sign in" }).getAttribute("aria-selected"),
    "true",
  );
  assert.equal(
    await anonymous.evaluate(
      () => document.documentElement.scrollWidth <= window.innerWidth,
    ),
    true,
    "The authentication form must fit a 390px viewport.",
  );
  const anonymousStatus = await anonymous.evaluate(async () => {
    const get = await fetch("/api/profile");
    const put = await fetch("/api/profile", {
      method: "PUT",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({}),
    });
    return [get.status, put.status];
  });
  assert.deepEqual(anonymousStatus, [401, 401]);

  await signIn(anonymous, firstEmail, "incorrect-password");
  await anonymous.locator('form [role="alert"]').waitFor();
  assert.equal(
    await anonymous.locator('form [role="alert"]').textContent(),
    "Unable to sign in with those details.",
  );

  const duplicateEmail = await anonymous.evaluate(
    async ({ email, password }) => {
      const response = await fetch("/api/auth/sign-up/email", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ email, password, name: "Duplicate" }),
      });
      return response.status;
    },
    { email: firstEmail, password },
  );
  assert.ok(duplicateEmail >= 400);

  await Promise.all([
    first.goto(new URL("/venue", base).href),
    second.goto(new URL("/venue", base).href),
  ]);
  assert.equal(await selfId(first), firstId);
  assert.equal(await selfId(second), secondId);
  await Promise.all([
    first.locator(`[data-guest-id="${secondId}"]`).waitFor(),
    second.locator(`[data-guest-id="${firstId}"]`).waitFor(),
  ]);
  await first.getByText("Bob Static", { exact: true }).waitFor();
  await second.getByText("Alice Updated", { exact: true }).waitFor();
  assert.equal(
    (await second.locator("body").textContent()).includes(firstEmail),
    false,
  );

  const accountPage = await firstContext.newPage();
  await accountPage.goto(new URL("/profile", base).href);
  await accountPage.getByRole("button", { name: "Sign out" }).click();
  await accountPage.waitForURL(base.href);
  await second.locator(`[data-guest-id="${firstId}"]`).waitFor({ state: "detached" });
  const anonymousVenueId = await selfId(first);
  assert.notEqual(anonymousVenueId, firstId);

  await signIn(accountPage, firstEmail);
  await accountPage.waitForURL(new URL("/profile", base).href);
  await second.locator(`[data-guest-id="${firstId}"]`).waitFor();
  await second.locator(`[data-guest-id="${anonymousVenueId}"]`).waitFor({
    state: "detached",
  });

  await accountPage.getByRole("button", { name: "Sign out" }).click();
  await accountPage.waitForURL(base.href);
  const loggedOut = await accountPage.evaluate(
    async () => (await fetch("/api/profile")).status,
  );
  assert.equal(loggedOut, 401);

  console.log(
    JSON.stringify(
      {
        chrome: chrome.version(),
        edge: edge.version(),
        accountsCreated: 2,
        duplicateDisplayNamesAllowed: true,
        duplicateEmailRejected: true,
        privateProfileAuthorization: true,
        publicProfileRedaction: true,
        crossOriginProfileUpdateRejected: true,
        sessionReloadRestored: true,
        signOutRevokedSession: true,
        venueAccountIdentity: true,
        venueIdentityTransitions: true,
        authenticationViewport390px: true,
        persistenceAccount: firstEmail,
      },
      null,
      2,
    ),
  );
} finally {
  await Promise.all(browsers.map((browser) => browser.close()));
}
