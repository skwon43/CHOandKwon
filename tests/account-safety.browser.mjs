import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { readFile, unlink } from "node:fs/promises";
import { setTimeout as sleep } from "node:timers/promises";
import { chromium } from "playwright";

const baseURL = process.argv[2];
assert.equal(new URL(baseURL).hostname, "127.0.0.1");
assert.equal(baseURL, process.env.KC_SHOWCASE_TEST_ORIGIN);
const file = process.env.KC_FIXTURE_MAIL;
const browser = await chromium.launch({ channel: "chrome" });
try {
  const a = await browser.newPage({ baseURL }),
    b = await browser.newPage({ baseURL });
  const email = "fixture@example.test",
    password = randomUUID(),
    newPassword = randomUUID();
  const login = async (page, secret) =>
    page.request.post("/api/auth/sign-in/email", {
      data: { email, password: secret },
      headers: { origin: baseURL },
    });
  async function takeMail() {
    let link;
    for (let i = 0; i < 60 && !link; i++) {
      await sleep(100);
      link = await readFile(file, "utf8").catch(() => null);
    }
    assert.ok(link, "Expected a local message");
    assert.equal(new URL(link).origin, baseURL);
    await unlink(file);
    return link;
  }
  assert.equal(
    (
      await a.request.post("/api/auth/send-verification-email", {
        data: { email },
        headers: { origin: baseURL },
      })
    ).status(),
    401,
  );
  const status = async (page) => (await page.request.get("/api/profile")).status();
  assert.ok(
    (
      await a.request.post("/api/auth/sign-up/email", {
        data: { email, password, name: "Local singer" },
        headers: { origin: baseURL },
      })
    ).ok(),
  );
  assert.ok((await login(b, password)).ok());
  assert.equal(await status(b), 200);
  await a.route("**/api/profile", (route) => route.abort(), { times: 1 });
  await a.goto("/profile");
  await a.getByRole("button", { name: "Try again" }).click();
  await a.getByTestId("end-sessions").waitFor();
  await a.getByTestId("verify-email").click();
  await a.getByText(/Check your inbox/).waitFor();
  await a.goto(await takeMail());
  await a.getByTestId("email-verified").waitFor();
  console.log("PASS optional verification via fixture inbox");
  a.once("dialog", (dialog) => dialog.dismiss());
  await a.getByTestId("end-sessions").click();
  assert.equal(await status(b), 200);
  a.once("dialog", (dialog) => dialog.accept());
  await a.getByTestId("end-sessions").click();
  await a.waitForURL(`${baseURL}/`);
  assert.equal(await status(a), 401);
  assert.equal(await status(b), 401);
  console.log("PASS retry, cancel and revoke both sessions", browser.version());
  assert.ok((await login(b, password)).ok());
  await b.goto("/profile");
  await b.locator("[name=displayName]").waitFor();
  await a.goto("/tracks?guide=first");
  await a.getByRole("link", { name: "Forgot password?", exact: true }).click();
  await a.waitForURL(`${baseURL}/auth/recover?next=first`);
  async function requestLink() {
    await a.locator("input[name=email]").fill(email);
    await a.getByRole("button", { name: "Send a reset link" }).click();
    await a.getByText(/If an account uses/).waitFor();
    return takeMail();
  }
  const unusedLink = await requestLink();
  await a.reload();
  const latestLink = await requestLink();
  assert.ok(unusedLink !== latestLink, "Expected independent reset links");
  await a.goto(latestLink);
  const resetPage = a.url();
  assert.equal(new URL(resetPage).searchParams.get("next"), "first");
  await a.locator("[name=password]").fill(newPassword);
  await a.getByRole("button", { name: "Save new password" }).click();
  await a.getByText(/Your password is updated/).waitFor();
  await a.waitForURL(`${baseURL}/auth/recover?next=first`);
  const signIn = a.getByRole("link", { name: "Sign in", exact: true });
  assert.equal(
    await signIn.getAttribute("href"),
    "/auth?mode=signin&returnTo=%2Ftracks%3Fguide%3Dfirst",
  );
  assert.equal(await status(b), 401);
  await b.getByRole("button", { name: "Save profile" }).click();
  await b.waitForURL(/\/auth\?mode=signin/);
  await b.goto(unusedLink);
  await b.getByText(/invalid or expired/).waitFor();
  assert.equal(new URL(b.url()).searchParams.has("token"), false);
  assert.equal(new URL(b.url()).searchParams.get("next"), "first");
  assert.equal(await b.locator("input[name=password]").count(), 0);
  await b.locator("input[name=email]").waitFor();
  console.log(
    "PASS unused reset email expired after another link changed the password",
  );
  await a.goto(resetPage);
  await a.locator("[name=password]").fill(password);
  await a.getByRole("button", { name: "Save new password" }).click();
  await a.getByText(/invalid or expired/).waitFor();
  assert.equal(
    await a
      .getByRole("link", { name: "Send a reset link", exact: true })
      .getAttribute("href"),
    "/auth/recover?next=first",
  );
  await signIn.click();
  await a.locator("[name=email]").fill(email);
  await a.locator("[name=password]").fill(newPassword);
  await a.locator("form button[type=submit]").click();
  await a.waitForURL(`${baseURL}/tracks?guide=first`);
  assert.equal(await status(a), 200);
  console.log("PASS first show return after password reset and removal of used token");
  console.log(
    "PASS reset delivery fixture, revoked session, expired form redirect, single use and new login",
  );
} finally {
  await unlink(file).catch((error) => {
    if (error.code !== "ENOENT") throw error;
  });
  await browser.close();
}
