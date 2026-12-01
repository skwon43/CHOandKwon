import assert from "node:assert/strict";
import { chromium } from "playwright";
const base = new URL(process.argv[2] ?? "http://127.0.0.1:3000");
const email = process.argv[3];
const title = process.argv[4];
assert.ok(email && title);
const browser = await chromium.launch({ channel: "chrome" });
try {
  const page = await browser.newPage();
  await page.goto(new URL("/auth", base).href);
  await page.getByRole("tab", { name: "Sign in" }).click();
  await page.getByLabel("Email").fill(email);
  await page.getByLabel("Password").fill("LocalPhase04!Password");
  await page.locator('form button[type="submit"]').click();
  await page.waitForURL(new URL("/profile", base).href, { timeout: 12_000 });
  await page.goto(new URL("/tracks", base).href);
  await page.locator(`input[name="title"][value="${title}"]`).waitFor();
  console.log(
    JSON.stringify({ serverRestartTrackPersistence: true, email, title }, null, 2),
  );
} finally {
  await browser.close();
}
