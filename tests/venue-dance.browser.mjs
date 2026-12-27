import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { chromium } from "playwright";
import {
  browserTestBase,
  fixtureWav,
  requireIsolatedShowcaseOrigin,
} from "./showcase-browser-fixture.mjs";

const base = browserTestBase(process.argv[2]);
requireIsolatedShowcaseOrigin(base);
const browser = await chromium.launch({ channel: "chrome" });
const errors = [];
function createPage(mobile = false) {
  return browser.newPage({
    viewport: mobile ? { width: 390, height: 844 } : { width: 1280, height: 720 },
    hasTouch: mobile,
    isMobile: mobile,
    reducedMotion: "no-preference",
  });
}
async function account(mobile = false) {
  const page = await createPage(mobile);
  page.setDefaultTimeout(45000);
  page.on("pageerror", (error) => errors.push(error.message));
  const name = `Dance${randomUUID().slice(0, 8)}`;
  const signed = await page.request.post(
    new URL("/api/auth/sign-up/email", base).href,
    {
      headers: { Origin: base.origin },
      data: {
        name,
        email: `${name}@example.test`,
        password: `LocalDance!${randomUUID()}`,
      },
    },
  );
  assert.equal(signed.status(), 200);
  await signed.dispose();
  return page;
}
async function enter(page) {
  await page.goto(new URL("/venue?worldDiagnostics=1", base).href);
  await page.waitForFunction(() => window.venueRenderSnapshot?.()?.player?.id);
  const skip = page.getByRole("button", { name: "Skip", exact: true });
  if (await skip.isVisible()) await skip.click();
  await page.getByTestId("world-play-canvas").focus();
  return page;
}
try {
  // Provision both sessions before starting either WebGL renderer.
  const dancer = await account();
  const viewer = await account(true);
  await enter(dancer);
  await enter(viewer);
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
  for (const move of [1, 2, 3, 4, 5, 6, 7, 8, 9, 0]) {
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
  await dancer.keyboard.type("123456789");
  assert.equal(await chat.inputValue(), "123456789");
  assert.equal(
    await dancer.evaluate(() => window.venueRenderSnapshot().player.dancing),
    false,
  );
  await dancer.getByTestId("world-play-canvas").focus();
  await dancer.keyboard.press("Numpad9");
  await dancer.waitForFunction(() => {
    const p = window.venueRenderSnapshot().player;
    return p.dancing && p.dance === 9;
  });
  await dancer.keyboard.down("w");
  try {
    await dancer.waitForFunction(() => !window.venueRenderSnapshot().player.dancing);
  } finally {
    await dancer.keyboard.up("w");
  }
  await dancer.waitForFunction(() => window.venueRenderSnapshot().player.dancing);
  await dancer.keyboard.press("0");
  for (const key of ["2", "4", "6", "7"]) await dancer.keyboard.press(key);
  assert.match(await dancer.evaluate(() => window.venueRenderSnapshot().combo), /7$/);
  await dancer.waitForFunction(() => {
    const s = window.venueRenderSnapshot();
    return !s.combo && s.player.dance === 7;
  });
  await viewer.waitForFunction(
    (id) =>
      window.venueRenderSnapshot().actors.some((a) => a.id === id && a.dance === 7),
    id,
  );
  console.log("PASS rapid 2 4 6 7 combo and final pose on peer");
  const panel = viewer.getByTestId("world-panel-dance");
  await panel.tap();
  const mobileId = await viewer.evaluate(() => window.venueRenderSnapshot().player.id);
  for (const [width, height, number] of [
    [390, 844, 8],
    [844, 390, 9],
    [360, 740, 0],
  ]) {
    await viewer.setViewportSize({ width, height });
    const move = viewer.getByTestId(`world-dance-${number}`);
    await move.tap();
    await viewer.waitForFunction(
      (n) =>
        document
          .querySelector(`[data-testid="world-dance-${n}"]`)
          ?.getAttribute("aria-pressed") === "true",
      number,
    );
    const bounds = await move.boundingBox();
    assert.ok(
      bounds &&
        bounds.x >= 0 &&
        bounds.x + bounds.width <= width + 1 &&
        bounds.height >= 43,
    );
    assert.ok(
      await viewer.evaluate(() => document.documentElement.scrollWidth <= innerWidth),
    );
    await dancer.waitForFunction(
      ({ mobileId, number }) =>
        window
          .venueRenderSnapshot()
          .actors.some((a) => a.id === mobileId && a.target.dance === number),
      { mobileId, number },
    );
  }
  await viewer.getByTestId("world-dance-auto").tap();
  await dancer.waitForFunction(
    (mobileId) =>
      window
        .venueRenderSnapshot()
        .actors.some((a) => a.id === mobileId && a.target.dance === undefined),
    mobileId,
  );
  await viewer.getByTestId("world-dock-close").tap();
  console.log("PASS touch 390x844 844x390 360x740, Auto reset on peer");
  const headers = { Origin: base.origin };
  const upload = await dancer.request.post(new URL("/api/tracks", base).href, {
    headers,
    multipart: {
      title: "Dance sync",
      rightsConfirmed: "true",
      contentType: "human",
      file: { name: "dance.wav", mimeType: "audio/wav", buffer: fixtureWav(140) },
    },
  });
  assert.equal(upload.status(), 201);
  const queue = await dancer.request.post(new URL("/api/showcase/queue", base).href, {
    headers,
    data: { trackPublicId: (await upload.json()).publicId },
  });
  assert.equal(queue.status(), 201);
  await dancer.getByRole("button", { name: "Join listening", exact: true }).click();
  const reactive = async (p) =>
    p.waitForFunction(() => window.venueRenderSnapshot()?.stage?.reactive, undefined, {
      timeout: 35000,
    });
  await reactive(dancer);
  await dancer.getByTestId("world-play-canvas").focus();
  await dancer.keyboard.press("8");
  await viewer.waitForTimeout(2200);
  await viewer.reload();
  await viewer.waitForFunction(() => window.venueRenderSnapshot?.()?.player?.id);
  const join = viewer.getByRole("button", { name: "Join listening", exact: true });
  if (await join.isVisible()) await join.click();
  await reactive(viewer);
  await viewer.waitForFunction(
    (id) =>
      window
        .venueRenderSnapshot()
        .actors.some((a) => a.id === id && a.dancing && a.dance === 8),
    id,
  );
  const gaps = [];
  for (let i = 0; i < 10; i++) {
    const pulses = await Promise.all(
      [dancer, viewer].map((p) =>
        p.evaluate(
          (id) =>
            window.venueRenderSnapshot().actors.find((a) => a.id === id)?.danceBeat,
          id,
        ),
      ),
    );
    assert.ok(pulses.every(Number.isFinite));
    gaps.push(Math.round(Math.abs(pulses[0] - pulses[1]) * 600));
    await viewer.waitForTimeout(310);
  }
  console.log("late entry phase gaps ms", JSON.stringify(gaps));
  assert.ok(Math.max(...gaps) <= 500);
  assert.deepEqual(errors, []);
  console.log("PASS chat, numpad, walking and resuming");
} finally {
  await browser.close();
}
