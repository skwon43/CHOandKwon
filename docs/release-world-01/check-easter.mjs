import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { readFile, writeFile } from "node:fs/promises";
import path from "node:path";
import { setTimeout as pause } from "node:timers/promises";
import { chromium, request } from "playwright";
import { browserTestBase, requireIsolatedShowcaseOrigin } from "../../tests/showcase-browser-fixture.mjs";

const base = browserTestBase(process.argv[2]);
requireIsolatedShowcaseOrigin(base);
assert.equal(process.env.KC_RELEASE_WORLD_TEST_ORIGIN, base.origin);
assert.equal(process.env.WORLD_LOCAL_PREVIEW, "1");
for (const key of ["SUPABASE_URL", "DATABASE_URL", "POSTGRES_URL", "VERCEL", "VERCEL_ENV"]) {
  assert.ok(!process.env[key], `${key} is incompatible with the local test.`);
}
const phase = process.argv[3];
assert.ok(["register", "http", "browser"].includes(phase));
const fixturePath = process.env.KC_RELEASE_WORLD_EASTER_FIXTURE;
const reports = process.env.KC_RELEASE_WORLD_EVIDENCE;
assert.ok(fixturePath && reports);
assert.equal(path.dirname(fixturePath), path.dirname(process.env.KC_DATABASE_FILE));
const world = "/api/venue/world";
const canvas = '[data-testid="world-play-canvas"]';
const venue = new URL("/venue?worldDiagnostics=1", base).href;
const client = () => request.newContext({ baseURL: base.origin, maxRedirects: 0 });
const post = (api, pathname, data) => api.post(pathname, { data, headers: { Origin: base.origin } });
const activeRoles = ["developer", "partner", "outsider"];
const csv = (snapshot) => snapshot.guests.map((entry) => entry.id);

async function json(response, label, status = 200) {
  assert.equal(response.status(), status, label);
  return response.json();
}

async function verifyLocalIdentity(api, account) {
  const identity = await json(await api.get("/api/venue/identity"), "Fixture identity");
  assert.equal(identity.mode, "local");
  assert.deepEqual(identity.iceServers, []);
  assert.equal(identity.identity.displayName, account.name);
  assert.match(identity.identity.publicId, /^[a-f0-9-]{36}$/i);
  assert.deepEqual(await json(await api.get(world), "Local authenticated world bootstrap"), { realtime: null });
  return identity.identity.publicId;
}

async function signIn(api, account) {
  const signInResponse = await post(api, "/api/auth/sign-in/email", {
    email: account.email, password: account.password,
  });
  assert.equal(signInResponse.status(), 200, "Sign in the Better Auth fixture on the same isolated database.");
  assert.equal(await verifyLocalIdentity(api, account), account.publicId);
  return api;
}

function command(api, connectionId, type, fields = {}) {
  return post(api, world, { connectionId, type, ...fields }).then((response) => json(response, `world ${type}`));
}

async function waitFor(read, predicate, label, timeout = 10_000) {
  const by = performance.now() + timeout;
  while (performance.now() < by) {
    const observation = await read();
    if (predicate(observation)) return observation;
    await pause(70);
  }
  throw new Error(`Did not observe ${label}.`);
}

async function register() {
  assert.notEqual(process.env.WORLD_EASTER_ENABLED, "true");
  const accounts = {};
  for (const role of activeRoles) {
    const api = await client();
    const account = {
      name: `World Test ${role}`,
      email: `world-${role}-${randomUUID()}@example.test`,
      password: `WorldFixture!${randomUUID()}`,
    };
    try {
      const registered = await post(api, "/api/auth/sign-up/email", account);
      assert.equal(registered.status(), 200, `Register Better Auth fixture ${role}.`);
      account.publicId = await verifyLocalIdentity(api, account);
      const connectionId = randomUUID();
      const joined = await command(api, connectionId, "join");
      assert.equal(joined.gestureAvailable, false);
      assert.equal(joined.gestureConsent, null);
      assert.equal((await command(api, connectionId, "gesture")).gesture, null,
        "A signed-in local user cannot trigger a disabled effect.");
      await command(api, connectionId, "leave");
      accounts[role] = account;
    } finally {
      await api.dispose();
    }
  }
  assert.equal(new Set(Object.values(accounts).map(({ publicId }) => publicId)).size, 3);
  await writeFile(fixturePath, `${JSON.stringify(accounts, null, 2)}\n`, { mode: 0o600 });
  console.log("Registered three isolated Better Auth profiles and checked the disabled gate.");
}

async function http(accounts) {
  const states = {};
  try {
    for (const role of activeRoles) {
      const api = await client();
      states[role] = { api, id: randomUUID() };
      await signIn(api, accounts[role]);
      if (role !== "outsider") accounts[role].storageState = await api.storageState();
    }
    const act = (role, type, fields) => command(states[role].api, states[role].id, type, fields);
    const developer = await act("developer", "join");
    const partner = await act("partner", "join");
    const outsider = await act("outsider", "join");
    assert.equal(developer.selfId, accounts.developer.publicId);
    assert.equal(partner.selfId, accounts.partner.publicId);
    assert.equal(outsider.selfId, accounts.outsider.publicId);
    assert.equal(developer.gestureConsent, null);
    assert.equal(partner.gestureConsent, false);
    assert.equal(outsider.gestureConsent, null);
    assert.equal((await act("developer", "gesture")).gesture, null);

    const consent = await act("partner", "consent", { consent: true });
    assert.equal(consent.gestureConsent, true);
    assert.equal((await act("developer", "sync")).gestureAvailable, true);
    assert.equal((await act("outsider", "consent", { consent: true })).gestureConsent, null);
    assert.equal((await act("outsider", "gesture")).gesture, null);
    assert.equal((await act("partner", "gesture")).gesture, null);

    const authorized = (await act("developer", "gesture")).gesture;
    assert.ok(authorized?.id, "The consented developer action should create an event.");
    assert.equal(authorized.actorId, developer.selfId);
    assert.equal(authorized.targetId, partner.selfId);
    const repeat = (await act("developer", "gesture")).gesture;
    assert.equal(repeat?.id, authorized.id, "An immediate repeat must not create another event.");
    assert.deepEqual((await act("partner", "sync")).gesture, authorized);
    assert.equal((await act("outsider", "sync")).gesture, null, "The third account cannot receive the event.");

    assert.equal((await act("partner", "consent", { consent: false })).gestureConsent, false);
    await pause(Math.max(0, authorized.startedAt + 2100 - Date.now()));
    const optedOut = await act("developer", "gesture");
    assert.equal(optedOut.gesture, null, "Opt-out must prevent a new event after cooldown.");
    assert.equal(optedOut.gestureAvailable, false);
    // Keep the two real Better Auth sessions in the ignored fixture for Chrome.
    // Signing in again from the same loopback source can hit the normal auth limit.
    await writeFile(fixturePath, `${JSON.stringify(accounts, null, 2)}\n`, { mode: 0o600 });
    await writeFile(path.join(reports, "world-easter-http.json"), `${JSON.stringify({
      status: "PASS",
      transport: "Authenticated loopback HTTP with isolated PGlite fixture",
      initialDisabledGate: "PASS",
      registeredProfiles: 3,
      privatePair: { developerId: developer.selfId, partnerId: partner.selfId },
      consentRequired: "PASS",
      optIn: "PASS",
      authorizedEvent: authorized,
      identicalPartnerEvent: "PASS",
      outsiderConsentDenied: "PASS",
      outsiderTriggerDenied: "PASS",
      outsiderEventHidden: "PASS",
      partnerTriggerDenied: "PASS",
      immediateRepeatCreatedNoNewEvent: "PASS",
      optOutBlocksAfterCooldown: "PASS",
    }, null, 2)}\n`);
    console.log("Authenticated consent, private pair, third account, cooldown and opt-out checks passed.");
  } finally {
    await Promise.allSettled(Object.values(states).map(async ({ api, id }) => {
      await command(api, id, "leave").catch(() => {});
      await api.dispose();
    }));
  }
}

async function browserTest(accounts) {
  const browser = await chromium.launch({
    channel: "chrome", headless: true,
    args: [
      "--disable-background-networking",
      "--disable-background-timer-throttling",
      "--disable-backgrounding-occluded-windows",
      "--disable-renderer-backgrounding",
      "--enable-webgl",
    ],
  });
  const offOrigin = new Set();
  const errors = [];
  try {
    async function open(role) {
      const context = await browser.newContext({
        baseURL: base.origin, viewport: { width: 1024, height: 650 },
        deviceScaleFactor: 1, serviceWorkers: "block", storageState: accounts[role].storageState,
      });
      await context.route("**/*", (route) => {
        const target = new URL(route.request().url());
        if (["blob:", "data:"].includes(target.protocol) || target.origin === base.origin) return route.continue();
        offOrigin.add(target.origin);
        return route.abort();
      });
      await context.routeWebSocket(/.*/, (socket) => {
        const target = new URL(socket.url());
        if (target.host === base.host) socket.connectToServer();
        else { offOrigin.add(target.origin); socket.close(); }
      });
      assert.equal(await verifyLocalIdentity(context.request, accounts[role]), accounts[role].publicId);
      const page = await context.newPage();
      let latest = null;
      let gestureRequests = 0;
      page.on("pageerror", (error) => errors.push(error.message));
      page.on("request", (outgoing) => {
        if (outgoing.method() === "POST" && new URL(outgoing.url()).pathname === world
          && outgoing.postDataJSON()?.type === "gesture") gestureRequests += 1;
      });
      page.on("response", (response) => {
        if (response.request().method() === "POST" && new URL(response.url()).pathname === world && response.ok()) {
          void response.json().then((snapshot) => { latest = snapshot; }).catch(() => {});
        }
      });
      await page.goto(venue);
      await page.locator('[data-world-connection="connected"]').waitFor({ timeout: 25_000 });
      await page.waitForFunction(() => (window.venueRenderSnapshot?.()?.frames ?? 0) > 0, null, { timeout: 40_000 });
      await page.getByTestId("world-panel-settings").click();
      await page.getByTestId("world-quality").selectOption("low");
      await page.getByTestId("world-dock-close").click();
      return { page, recent: () => latest, requests: () => gestureRequests };
    }

    const first = await open("developer");
    const second = await open("partner");
    await waitFor(first.recent, (snapshot) => snapshot && csv(snapshot).length === 2, "developer seeing both accounts");
    await waitFor(second.recent, (snapshot) => snapshot && csv(snapshot).length === 2, "partner seeing both accounts");
    const consent = second.page.getByRole("checkbox", { name: "Allow the private two-person test effect" });
    const lowerX = (client, target) => waitFor(client.recent, (snapshot) =>
      snapshot?.guests.some(({ id, x }) => id === snapshot.selfId && x < target), "the server-acknowledged step");
    await second.page.getByRole("button", { name: "Move left" }).click();
    await lowerX(second, -1.04);
    await first.page.getByRole("button", { name: "Move left" }).click();
    await lowerX(first, -0.32);
    await first.page.getByTestId("world-panel-settings").click();
    assert.equal(await first.page.getByRole("checkbox", { name: "Allow the private two-person test effect" }).count(), 0);
    await first.page.getByTestId("world-dock-close").click();
    await second.page.getByTestId("world-panel-settings").click();
    assert.equal(await consent.isChecked(), false);
    await first.page.locator(canvas).focus();

    await first.page.keyboard.press("f");
    await pause(620);
    assert.equal(first.requests(), 0, "F must stay silent before opt-in.");
    // This is a controlled input. The server snapshot updates its checked state
    // asynchronously, so Playwright's synchronous check()/uncheck() is unsuitable.
    await consent.click();
    await waitFor(second.recent, (snapshot) => snapshot?.gestureConsent === true, "partner-side opt-in");
    await waitFor(first.recent, (snapshot) => snapshot?.gestureAvailable, "developer-side opt-in");
    await waitFor(() => consent.isChecked(), Boolean, "the consent checkbox acknowledging opt-in");
    await Promise.all([first.page, second.page].map((page) => page.evaluate(() => {
      window.fixtureEffects = [];
      function record() {
        const state = window.venueRenderSnapshot?.();
        if (state?.gesture) {
          const actor = state.actors.find(({ id }) => id === state.gesture.actorId);
          const target = state.actors.find(({ id }) => id === state.gesture.targetId);
          const frame = { event: state.gesture.id, actorEffect: actor?.effect, targetEffect: target?.effect };
          const last = window.fixtureEffects.at(-1);
          if (!last || last.event !== frame.event || last.actorEffect !== frame.actorEffect || last.targetEffect !== frame.targetEffect) {
            window.fixtureEffects.push(frame);
          }
        }
        if (window.fixtureEffects.length < 24) requestAnimationFrame(record);
      }
      requestAnimationFrame(record);
    })));
    await first.page.locator(canvas).focus();
    await first.page.keyboard.press("f");
    const accepted = await waitFor(first.recent, (snapshot) => snapshot?.gesture?.id, "the game input reaching the authenticated server");
    const event = accepted.gesture;
    assert.equal(event.actorId, accounts.developer.publicId);
    assert.equal(event.targetId, accounts.partner.publicId);
    const seen = await Promise.all([first.page, second.page].map((page) =>
      waitFor(
        () => page.evaluate(() => window.fixtureEffects ?? []),
        (frames) => frames.some(({ event: id, targetEffect }) => id === event.id && targetEffect === "stagger"),
        "the same stagger animation in each authenticated canvas",
      )));
    await consent.click();
    await waitFor(second.recent, (snapshot) => snapshot?.gestureConsent === false, "partner-side opt-out");
    await waitFor(first.recent, (snapshot) => snapshot?.gestureAvailable === false, "developer-side opt-out");
    await waitFor(() => consent.isChecked(), (checked) => !checked, "the consent checkbox acknowledging opt-out");
    const before = first.requests();
    await first.page.locator(canvas).focus();
    await first.page.keyboard.press("f");
    await pause(620);
    assert.equal(first.requests(), before, "F must stay silent after opt-out.");
    assert.deepEqual([...offOrigin], []);
    assert.deepEqual(errors, []);
    await writeFile(path.join(reports, "world-easter-browser.json"), `${JSON.stringify({
      status: "PASS",
      transport: "Real Better Auth and two authenticated Chrome contexts on the isolated loopback app",
      event,
      bothCanvases: seen.map((frames) => frames.filter((sample) => sample.event === event.id)),
      beforeOptInGestureRequests: 0,
      afterOptInGestureRequests: before,
      optOutAdditionalGestureRequests: 0,
      pageErrors: errors,
      offOrigin: [...offOrigin],
    }, null, 2)}\n`);
    console.log("Two authenticated Chrome contexts rendered the same authorized F effect.");
  } finally {
    await browser.close();
  }
}

if (phase === "register") await register();
else {
  const accounts = JSON.parse(await readFile(fixturePath, "utf8"));
  assert.equal(process.env.WORLD_EASTER_ALLOW_LOCAL, "true");
  assert.equal(process.env.WORLD_EASTER_ENABLED, "true");
  assert.equal(process.env.WORLD_EASTER_DEVELOPER_ID, accounts.developer.publicId);
  assert.equal(process.env.WORLD_EASTER_PARTNER_ID, accounts.partner.publicId);
  if (phase === "http") await http(accounts);
  else await browserTest(accounts);
}
