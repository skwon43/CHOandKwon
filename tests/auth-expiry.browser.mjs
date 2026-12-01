import assert from "node:assert/strict";
import { chromium } from "playwright";

const base = new URL(process.argv[2] ?? "http://127.0.0.1:3000");
assert.equal(base.hostname, "127.0.0.1", "Use the local loopback server.");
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
  await page.waitForTimeout(3_100);
  assert.equal(
    await page.evaluate(async () => (await fetch("/api/profile")).status),
    401,
  );
  await page.goto(new URL("/profile", base).href);
  await page.waitForURL(new URL("/auth", base).href);
  console.log(JSON.stringify({ chrome: browser.version(), sessionExpired: true }));
} finally {
  await browser.close();
}
