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
const errors = [];
async function enter() {
  const page = await browser.newPage({
    viewport: { width: 1400, height: 800 },
    reducedMotion: "no-preference",
  });
  page.setDefaultTimeout(25000);
  page.on("pageerror", (error) => errors.push(error.message));
  const name = `Dance${randomUUID().slice(0, 8)}`;
  await page.goto(base.href);
  await page.getByRole("link", { name: "Sign in", exact: true }).click();
  await page.getByRole("tab", { name: "Create account" }).click();
  await page.getByLabel("Display name").fill(name);
  await page.getByLabel("Email").fill(`${name}@example.test`);
  await page.getByLabel("Password").fill(`LocalDance!${randomUUID()}`);
  await page.getByRole("button", { name: "Create account", exact: true }).click();
  await page.waitForURL("**/profile");
  await page.goto(new URL("/venue?worldDiagnostics=1", base).href);
  await page.waitForFunction(() => window.venueRenderSnapshot?.()?.player?.id);
  await page.getByTestId("world-play-canvas").focus();
  return page;
}
try {
  const dancer = await enter();
  const viewer = await enter();
  const id = await dancer.evaluate(() => window.venueRenderSnapshot().player.id);
  await viewer.waitForFunction(
    (id) => window.venueRenderSnapshot().actors.some((a) => a.id === id),
    id,
  );
  assert.equal(
    await dancer.evaluate(() => window.venueRenderSnapshot().player.dancing),
    false,
  );
  console.log("Chrome", browser.version(), "standby, no listening consent");
  for (const move of [1, 2, 3, 4, 5, 0]) {
    await dancer.keyboard.press(String(move));
    await dancer.waitForFunction((n) => {
      const p = window.venueRenderSnapshot().player;
      return n === 0 ? !p.dancing : p.dancing && p.dance === n;
    }, move);
    await viewer.waitForFunction(
      ({ id, move }) => {
        const actor = window.venueRenderSnapshot().actors.find((a) => a.id === id);
        return (
          actor?.target.dance === move &&
          (actor.tier !== "near" || actor.dancing === (move !== 0))
        );
      },
      { id, move },
    );
    console.log("local + peer", move);
  }
  const chat = dancer.getByTestId("world-chat-input");
  await chat.focus();
  await dancer.keyboard.type("12345");
  assert.equal(await chat.inputValue(), "12345");
  assert.equal(
    await dancer.evaluate(() => window.venueRenderSnapshot().player.dancing),
    false,
  );
  await dancer.getByTestId("world-play-canvas").focus();
  await dancer.keyboard.press("Numpad5");
  await dancer.waitForFunction(() => {
    const p = window.venueRenderSnapshot().player;
    return p.dancing && p.dance === 5;
  });
  await dancer.keyboard.down("w");
  try {
    await dancer.waitForFunction(() => !window.venueRenderSnapshot().player.dancing);
  } finally {
    await dancer.keyboard.up("w");
  }
  await dancer.waitForFunction(() => window.venueRenderSnapshot().player.dancing);
  assert.deepEqual(errors, []);
  console.log("PASS chat, numpad, walking and resuming");
} finally {
  await browser.close();
}
