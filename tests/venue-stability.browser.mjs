import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { chromium } from "playwright";
import {
  browserTestBase,
  requireIsolatedShowcaseOrigin,
} from "./showcase-browser-fixture.mjs";

const base = browserTestBase(process.argv[2]);
requireIsolatedShowcaseOrigin(base);
const browser = await chromium.launch({ channel: "chrome" });
try {
  const context = await browser.newContext();
  const signup = await context.request.post(
    new URL("/api/auth/sign-up/email", base).href,
    {
      headers: { Origin: base.origin },
      data: {
        name: "Stability tester",
        email: `stability-${randomUUID()}@example.test`,
        password: "LocalStability!12345",
      },
    },
  );
  assert.equal(signup.status(), 200);
  const page = await context.newPage();
  page.setDefaultTimeout(60000);
  let reads = 0;
  let posts = 0;
  const posting = Promise.withResolvers();
  const social = page.waitForResponse(
    (r) => new URL(r.url()).pathname === "/api/venue/world/social" && r.ok(),
  );
  await page.route("**/api/venue/world/social*", async (route) => {
    await posting.promise;
    await route.continue();
  });
  await page.route("**/api/venue/world/chat*", async (route) => {
    if (route.request().method() === "GET") {
      reads++;
      return route.fulfill({ status: 503, body: "Temporarily unavailable" });
    }
    posts++;
    posting.resolve();
    await social;
    // Let React apply the first block list before completing the POST.
    await page.waitForTimeout(250);
    return route.continue();
  });
  await page.goto(new URL("/venue?worldDiagnostics=1", base).href);
  const input = page.getByTestId("world-chat-input");
  await input.fill("Send while history is unavailable");
  await page.waitForFunction(() => {
    const send = document.querySelector(
      '[data-testid="world-chat"] button[type="submit"]',
    );
    return send && !send.disabled;
  });
  await input.press("Enter");
  await page
    .locator("[data-world-chat-message]")
    .filter({ hasText: "Send while history is unavailable" })
    .waitFor();
  assert.ok(reads > 0);
  assert.equal(posts, 1);
  await page.unroute("**/api/venue/world/chat*");
  await page.evaluate(() => window.dispatchEvent(new Event("online")));
  await page.waitForResponse(
    (r) => new URL(r.url()).pathname === "/api/venue/world/chat" && r.ok(),
  );
  await page.waitForTimeout(250);
  assert.equal(
    await page
      .locator("[data-world-chat-message]")
      .filter({ hasText: "Send while history is unavailable" })
      .count(),
    1,
  );
  await page.waitForFunction(() => window.venueRenderSnapshot?.().ready);
  await page.getByTestId("world-header-settings").click();
  const position = () => page.evaluate(() => window.venueRenderSnapshot().player);
  const first = await position();
  await page.keyboard.down("a");
  await page.waitForTimeout(650);
  await page.keyboard.up("a");
  const second = await position();
  assert.ok(
    Math.hypot(second.x - first.x, second.y - first.y) > 0.05,
    "WASD moves while settings panel remains open",
  );
  await page.getByTestId("world-dock-close").click();
  await input.focus();
  const beforeTyping = await position();
  await page.keyboard.down("d");
  await page.waitForTimeout(300);
  await page.keyboard.up("d");
  const afterTyping = await position();
  assert.ok(
    Math.hypot(afterTyping.x - beforeTyping.x, afterTyping.y - beforeTyping.y) < 0.02,
    "Typing does not move the avatar",
  );
  console.log(
    JSON.stringify({
      browser: browser.version(),
      sendDuringReadFailure: true,
      panelMovement: true,
      typingBlocksMovement: true,
    }),
  );
} finally {
  await browser.close();
}
