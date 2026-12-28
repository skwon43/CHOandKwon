import assert from "node:assert/strict";
import { chromium } from "playwright";

const base = new URL(process.argv[2] ?? "http://127.0.0.1:3000");
assert.equal(base.hostname, "127.0.0.1", "Use the local loopback server.");
const sessionSeconds = Number(process.env.KC_SESSION_EXPIRES_IN ?? "2");
assert.ok(Number.isSafeInteger(sessionSeconds) && sessionSeconds > 0);
const browser = await chromium.launch({ channel: "chrome" });

try {
  const page = await browser.newPage();
  const unique = `${Date.now()}-${Math.random().toString(16).slice(2)}`;
  await page.goto(new URL("/auth", base).href);
  await page.getByLabel("Display name").fill("Expiring Listener");
  await page.getByLabel("Email").fill(`expiry-${unique}@example.test`);
  await page.getByLabel("Password").fill("Expiring!Password03");
  await page.locator('form button[type="submit"]').click();
  await page.waitForURL(new URL("/profile", base).href, { timeout: 12_000 });
  assert.equal(
    await page.evaluate(async () => (await fetch("/api/profile")).status),
    200,
  );
  await page.waitForTimeout(sessionSeconds * 1_000 + 1_100);
  assert.equal(
    await page.evaluate(async () => (await fetch("/api/profile")).status),
    401,
  );
  await page.goto(new URL("/profile", base).href);
  await page.waitForURL(new URL("/auth?mode=signin&returnTo=%2Fprofile", base).href);
  assert.equal(
    await page.getByRole("tab", { name: "Sign in" }).getAttribute("aria-selected"),
    "true",
  );
  console.log(
    JSON.stringify({ chrome: browser.version(), sessionSeconds, sessionExpired: true }),
  );
} finally {
  await browser.close();
}
