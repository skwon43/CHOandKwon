import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { mkdtemp } from "node:fs/promises";
import { chromium } from "playwright";
import {
  browserTestBase,
  fixtureWav,
  requireIsolatedShowcaseOrigin,
} from "./showcase-browser-fixture.mjs";

const base = browserTestBase(process.argv[2]);
requireIsolatedShowcaseOrigin(base);
const mode = process.argv[3];
const interactive = mode === "--interactive";
const browser = await chromium.launch({ channel: "chrome", headless: !interactive });
const errors = [];
function createPage(mobile = false) {
  return browser.newPage({
    viewport: interactive
      ? null
      : mobile
        ? { width: 390, height: 844 }
        : { width: 1280, height: 720 },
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
  const url = new URL("/venue?worldDiagnostics=1", base);
  if (mode === "--meter") url.searchParams.set("motionMeter", "1");
  await page.goto(url.href);
  await page.waitForFunction(() => window.venueRenderSnapshot?.()?.player?.id);
  const skip = page.getByRole("button", { name: "Skip", exact: true });
  if (await skip.isVisible()) await skip.click();
  await page.getByTestId("world-play-canvas").focus();
  return page;
}
async function review() {
  const page = await enter(await account());
  const folder = await mkdtemp(".data/motion-review-");
  console.log("Review", folder);
  const photo = (name) =>
    page.screenshot({ path: `${folder}/${name}.jpg`, quality: 88 });
  await page.waitForFunction(
    () => window.venueRenderSnapshot().motion.physics === "rapier",
  );
  const sample = () =>
    page.evaluate(() => {
      const { frames, motion, player, quality } = window.venueRenderSnapshot();
      return {
        frames,
        now: performance.now(),
        steps: motion.steps,
        y: player.y,
        quality,
      };
    });
  await page.waitForTimeout(1200);
  const start = await sample();
  await page.keyboard.down("w");
  try {
    await page.waitForTimeout(2800);
    const end = await sample();
    console.log(
      "Walk",
      JSON.stringify({
        start,
        end,
        fps: ((end.frames - start.frames) * 1000) / (end.now - start.now),
      }),
    );
    assert.ok(end.steps > start.steps && end.y > start.y + 1);
    await photo("walk");
    await page.keyboard.down("Shift");
    await page.waitForFunction(
      () => window.venueRenderSnapshot().player.jogWeight > 0.92,
    );
    await photo("jog");
  } finally {
    await page.keyboard.up("Shift");
    await page.keyboard.up("w");
  }
  await page.waitForFunction(
    () => window.venueRenderSnapshot().player.strideWeight === 0,
  );
  const stopped = await sample();
  let danceFrames = 0,
    danceMs = 0;
  const highlights = [1.85, 0.5, 1.3, 0.38, 3.24, 1.97, 1.3, 0.94, 2.86];
  for (const [index, beat] of highlights.entries()) {
    const key = String(index + 1);
    const before = await sample();
    await page.keyboard.press(key);
    await page.waitForFunction(
      (n) => window.venueRenderSnapshot().player.dance === n,
      Number(key),
    );
    await page.waitForTimeout(420);
    await page.waitForFunction((beat) => {
      const p = window.venueRenderSnapshot().player;
      return (
        p.dancing &&
        Number.isFinite(p.danceBeat) &&
        Math.abs((p.danceBeat % 4) - beat) < 0.17
      );
    }, beat);
    const rise = await page.evaluate(
      () => window.venueRenderSnapshot().player.labelRise,
    );
    assert.equal(rise, index < 2 ? 0 : 0.36);
    const after = await sample();
    danceFrames += after.frames - before.frames;
    danceMs += after.now - before.now;
    await photo(`dance-${key}`);
  }
  await page.keyboard.press("0");
  await page.waitForFunction(() => {
    const p = window.venueRenderSnapshot().player;
    return !p.dancing && p.labelRise === 0;
  });
  const end = await sample();
  console.log(
    "Dance (excluding screenshots)",
    JSON.stringify({ danceFrames, danceMs, fps: (danceFrames * 1000) / danceMs }),
  );
  assert.equal(end.steps, stopped.steps);
  console.log("PASS stationary dancing has no physics queries", end.steps);
  assert.deepEqual(errors, []);
}

async function singleSession() {
  const page = await account();
  if (!interactive) {
    await page.addInitScript(() => {
      Object.defineProperty(window, "WebAssembly", { value: undefined });
    });
  }
  await enter(page);
  await page.waitForFunction(
    () => window.venueRenderSnapshot().motion.physics !== "loading",
  );
  const physics = await page.evaluate(
    () => window.venueRenderSnapshot().motion.physics,
  );
  if (interactive) {
    console.log("Local motion preview", `${base.origin}/venue`, physics);
    await page.waitForEvent("close", { timeout: 0 });
    return;
  }
  assert.equal(physics, "fallback");
  const start = await page.evaluate(() => window.venueRenderSnapshot().player.y);
  await page.keyboard.down("w");
  try {
    await page.waitForFunction((y) => {
      const player = window.venueRenderSnapshot().player;
      return player.y > y + 0.45 && player.strideWeight > 0.8;
    }, start);
  } finally {
    await page.keyboard.up("w");
  }
  await page.keyboard.press("2");
  await page.waitForFunction(() => window.venueRenderSnapshot().player.dancing);
  assert.deepEqual(errors, []);
  console.log("PASS walk + dance without WebAssembly");
}

async function verifyPair() {
  // Provision both sessions before starting either WebGL renderer.
  const dancer = await account();
  const viewer = await account(true);
  await enter(dancer);
  await dancer.waitForFunction(
    () => window.venueRenderSnapshot().motion.physics !== "loading",
  );
  assert.equal(
    await dancer.evaluate(() => window.venueRenderSnapshot().motion.physics),
    "rapier",
  );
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
  const sample = () =>
    dancer.evaluate(() => {
      const s = window.venueRenderSnapshot();
      const p = s.player;
      return {
        steps: s.motion.steps,
        fps: s.fps,
        x: p.x,
        y: p.y,
        blend: p.strideWeight,
        jog: p.jogWeight,
      };
    });
  if (mode === "--meter") {
    const meter = dancer.getByTestId("motion-meter");
    await meter.waitFor({ state: "visible" });
    const start = await sample();
    await dancer.keyboard.press("w");
    await dancer.waitForFunction((y) => {
      const p = window.venueRenderSnapshot().player;
      return p.y > y + 0.08 && p.strideWeight === 0;
    }, start.y);
    const step = await sample();
    await dancer.keyboard.press("Shift+w");
    await dancer.waitForFunction((y) => {
      const p = window.venueRenderSnapshot().player;
      return p.y > y + 0.25 && p.strideWeight === 0;
    }, step.y);
    const run = await sample();
    assert.ok(run.y - step.y > step.y - start.y);
    console.log("PASS short step and sprint", await meter.textContent());
  } else {
    assert.equal(await dancer.getByTestId("motion-meter").count(), 0);
  }
  const initial = await sample();
  await dancer.keyboard.down("w");
  try {
    await dancer.waitForFunction(
      () => window.venueRenderSnapshot().player.strideWeight > 0.85,
    );
    const walk = await sample();
    assert.ok(walk.jog < 0.1);
    await dancer.keyboard.down("Shift");
    await dancer.waitForFunction(
      () => window.venueRenderSnapshot().player.jogWeight > 0.7,
    );
    const jog = await sample();
    assert.ok(
      jog.steps > initial.steps &&
        Math.hypot(jog.x - initial.x, jog.y - initial.y) > 0.3,
    );
    console.log("PASS Rapier + capture walk and jog", JSON.stringify({ walk, jog }));
    await viewer.waitForFunction(
      (id) =>
        window
          .venueRenderSnapshot()
          .actors.some((a) => a.id === id && a.strideWeight > 0.1),
      id,
    );
  } finally {
    await dancer.keyboard.up("Shift");
    await dancer.keyboard.up("w");
  }
  await dancer.waitForFunction(
    () => window.venueRenderSnapshot().player.strideWeight === 0,
  );
  console.log("PASS walk on peer, return to idle");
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
  // A listener's first frame after reload can precede the other renderer's
  // first active frame. Require both to be on the selected routine, then
  // take ten consecutive pairs. Do not drop missing samples or retry them.
  await Promise.all(
    [dancer, viewer].map((page) =>
      page.waitForFunction((id) => {
        const a = window.venueRenderSnapshot().actors.find((a) => a.id === id);
        return a?.dancing && a.dance === 8 && Number.isFinite(a.danceBeat);
      }, id),
    ),
  );
  if (mode === "--meter") {
    await Promise.all(
      [dancer, viewer].map((page, i) =>
        page.waitForFunction(
          (label) =>
            document
              .querySelector('[data-testid="motion-meter"]')
              ?.textContent?.includes(label),
          i === 0 ? "ME #8" : "PEER #8",
        ),
      ),
    );
  }
  const gaps = [];
  for (let i = 0; i < 10; i++) {
    const pulses = await Promise.all(
      [dancer, viewer].map((p) =>
        p.evaluate((id) => {
          const s = window.venueRenderSnapshot();
          const actor = s.actors.find((a) => a.id === id);
          return {
            beat: actor?.danceBeat,
            move: actor?.dance,
            active: actor?.dancing,
            tier: actor?.tier,
            clip: actor?.clip,
            reactive: s.stage?.reactive,
            guests: s.actors.length,
            frames: s.frames,
            time: Date.now(),
          };
        }, id),
      ),
    );
    assert.ok(
      pulses.every((p) => p.active && p.move === 8 && Number.isFinite(p.beat)),
      JSON.stringify({ i, pulses }),
    );
    gaps.push(Math.round(Math.abs(pulses[0].beat - pulses[1].beat) * 600));
    await viewer.waitForTimeout(310);
  }
  console.log("late entry phase gaps ms", JSON.stringify(gaps));
  assert.ok(Math.max(...gaps) <= 500);
  assert.deepEqual(errors, []);
  console.log("PASS chat, numpad, walking and resuming");
}
try {
  if (interactive || mode === "--without-wasm") await singleSession();
  else if (mode === "--review") await review();
  else await verifyPair();
} finally {
  await browser.close();
}
