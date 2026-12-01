import assert from "node:assert/strict";
import { chromium } from "playwright";

const base = new URL(process.argv[2] ?? "http://127.0.0.1:3000");
const testId = process.argv[3] ?? "restart-proof";
assert.equal(base.hostname, "127.0.0.1", "Use the local loopback server.");
const browser = await chromium.launch({ channel: "chrome" });

try {
  const page = await browser.newPage();
  await page.goto(new URL("/auth", base).href);
  await page.getByRole("tab", { name: "Sign in" }).click();
  await page.getByLabel("Email").fill(`alice-${testId}@example.test`);
  await page.getByLabel("Password").fill("LocalPhase03!Password");
  await page.locator('form button[type="submit"]').click();
  await page.waitForURL(new URL("/profile", base).href, { timeout: 12_000 });
  await page.getByLabel("Display name").waitFor();
  assert.equal(await page.getByLabel("Display name").inputValue(), "Alice Updated");
  console.log(JSON.stringify({ chrome: browser.version(), restartPersistence: true }));
} finally {
  await browser.close();
}
