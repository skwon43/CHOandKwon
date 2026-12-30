import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { chromium } from "playwright";
import {
  browserTestBase,
  requireIsolatedShowcaseOrigin,
} from "./showcase-browser-fixture.mjs";

const base = browserTestBase(process.argv[2]);
requireIsolatedShowcaseOrigin(base);
const b = await chromium.launch({ channel: "chrome" });
try {
  const p = await b.newPage({ viewport: { width: 390, height: 844 }, hasTouch: true });
  p.setDefaultTimeout(26000);
  const errors = [];
  p.on("pageerror", (e) => errors.push(e.message));
  p.on("console", (m) => {
    if (/GL_INVALID|Shader Error/.test(m.text())) errors.push(m.text());
  });
  const r = await p.request.post(new URL("/api/auth/sign-up/email", base).href, {
    headers: { Origin: base.origin },
    data: {
      email: `${randomUUID()}@example.test`,
      password: `LocalOnly!${randomUUID()}`,
      name: "Graphics Check",
    },
  });
  assert.ok(r.ok());
  await p.addInitScript(() => {
    window.wakeCalls = [];
    Object.defineProperty(navigator, "wakeLock", {
      configurable: true,
      value: {
        request: async (type) => {
          window.wakeCalls.push(type);
          const sentinel = new EventTarget();
          sentinel.release = async () => {
            window.wakeCalls.push("release");
            sentinel.dispatchEvent(new Event("release"));
          };
          return sentinel;
        },
      },
    });
    Object.defineProperty(navigator, "connection", {
      configurable: true,
      value: { saveData: true },
    });
  });
  await p.goto(new URL("/venue?worldDiagnostics=1", base).href);
  const ready = () =>
    p.waitForFunction(
      () =>
        window.venueRenderSnapshot?.()?.player &&
        window.venueRenderSnapshot().frames > 3,
    );
  await p.locator('[data-venue-mode="lite"]').waitFor();
  await p.waitForFunction(() =>
    document
      .querySelector('[data-testid="world-hud-status"]')
      ?.textContent.includes("Connected"),
  );
  const tour = p.getByTestId("world-venue-tour");
  if (await tour.isVisible()) await tour.getByRole("button", { name: "Skip" }).click();
  assert.equal(await p.locator('[data-venue-mode="3d"] canvas').count(), 0);
  await p.getByTestId("world-panel-chat").tap();
  const input = p.getByTestId("world-chat-input");
  await input.tap();
  await input.fill("안녕하세요");
  await p.evaluate(() => {
    Object.defineProperty(window.visualViewport, "height", {
      value: 360,
      configurable: true,
    });
    window.visualViewport.dispatchEvent(new Event("resize"));
  });
  await p.locator('[data-testid="world-chat"][data-keyboard="open"]').waitFor();
  for (const control of [input, p.getByTestId("world-chat-send")]) {
    const box = await control.boundingBox();
    assert.ok(
      box && box.y >= 0 && box.y + box.height <= 360 && box.height >= 43,
      JSON.stringify(box),
    );
  }
  await p.evaluate(() => {
    delete window.visualViewport.height;
    window.visualViewport.dispatchEvent(new Event("resize"));
  });
  await p
    .locator('[data-testid="world-chat"][data-keyboard="open"]')
    .waitFor({ state: "detached" });
  assert.equal(await input.inputValue(), "안녕하세요");
  let calls = 0;
  let chatCalls = 0;
  p.on("request", (request) => {
    if (new URL(request.url()).pathname === "/api/venue/world/chat") chatCalls++;
    if (
      new URL(request.url()).pathname === "/api/venue/world" &&
      request.method() === "POST"
    )
      calls++;
  });
  await p.waitForTimeout(3600);
  const idle = calls;
  assert.ok(idle >= 2 && idle <= 5, `Solo heartbeat count ${idle}`);
  await p.context().setOffline(true);
  await p.locator('[data-world-connection="reconnecting"]').waitFor();
  calls = 0;
  chatCalls = 0;
  // Expire the server lease before waking the tab.
  await p.waitForTimeout(5400);
  assert.equal(calls, 0);
  assert.equal(chatCalls, 0);
  const restored = performance.now();
  await p.context().setOffline(false);
  await p.locator('[data-world-connection="connected"]').waitFor({ timeout: 5000 });
  const reconnectMs = Math.round(performance.now() - restored);
  assert.equal(await input.inputValue(), "안녕하세요");
  await p.getByTestId("world-chat-send").tap();
  await p.waitForFunction(
    () => document.querySelector('[data-testid="world-chat-input"]')?.value === "",
  );
  console.log("PASS solo heartbeat, offline pause, draft, rejoin and touch send", {
    idle,
    reconnectMs,
  });
  await p.getByTestId("world-chat-hide").tap();
  const schedule = p.getByTestId("world-panel-schedule");
  await schedule.tap();
  const studio = p.getByRole("link", { name: "Open Studio", exact: true });
  await studio.waitFor();
  assert.equal(await studio.getAttribute("href"), "/tracks");
  await p.getByTestId("world-dock-close").tap();
  await studio.waitFor({ state: "hidden" });
  await p.getByTestId("world-header-settings").tap();
  const awake = p.getByTestId("venue-awake");
  assert.equal(await awake.isChecked(), false);
  await awake.tap();
  await p.waitForFunction(() => window.wakeCalls.length === 1);
  await p.evaluate(() => {
    Object.defineProperty(document, "hidden", { configurable: true, value: true });
    document.dispatchEvent(new Event("visibilitychange"));
    delete document.hidden;
    document.dispatchEvent(new Event("visibilitychange"));
  });
  await awake.tap();
  await p.waitForFunction(() => window.wakeCalls.length === 4);
  assert.deepEqual(await p.evaluate(() => window.wakeCalls), [
    "screen",
    "release",
    "screen",
    "release",
  ]);
  console.log("PASS opt-in wake lock with mocked screen release, restore and disable");
  const frameRate = p.getByTestId("world-frame-rate");
  await p.getByTestId("world-toggle-lite").tap();
  await frameRate.waitFor({ state: "attached" });
  assert.match(await frameRate.textContent(), /^(Measuring FPS…|[1-9]\d* FPS ·)/);
  await ready();
  await frameRate.filter({ hasText: /^[1-9]\d* FPS ·/ }).waitFor({ state: "attached" });
  console.log(
    "PASS Save-Data Lite, simulated keyboard, manual 3D and measured FPS",
    b.version(),
  );
  if (!(await p.getByTestId("venue-camera").isVisible()))
    await p.getByTestId("world-header-settings").click();
  const asleep = await p.evaluate(() => {
    Object.defineProperty(document, "hidden", { configurable: true, value: true });
    document.dispatchEvent(new Event("visibilitychange"));
    return window.venueRenderSnapshot().frames;
  });
  await p.waitForTimeout(400);
  assert.equal(await p.evaluate(() => window.venueRenderSnapshot().frames), asleep);
  await p.evaluate(() => {
    delete document.hidden;
    document.dispatchEvent(new Event("visibilitychange"));
    document.dispatchEvent(new Event("visibilitychange"));
  });
  await p.setViewportSize({ width: 844, height: 390 });
  await p.waitForFunction((n) => window.venueRenderSnapshot().frames > n + 3, asleep);
  await p.setViewportSize({ width: 390, height: 844 });
  await ready();
  console.log("PASS offline chat idle, suspended GPU loop, wake and landscape");
  const speed = p.getByTestId("look-speed");
  await speed.selectOption("1.5");
  assert.equal(await speed.inputValue(), "1.5");
  const wardrobe = p.getByTestId("wardrobe-toggle");
  const heat = p.getByTestId("look-Heat");
  // A new account can already match a preset. Pick a different look to test undo.
  const preset =
    (await heat.getAttribute("aria-pressed")) === "true"
      ? p.getByTestId("look-Pulse")
      : heat;
  const undo = p.getByTestId("look-undo");
  const reset = p.getByTestId("look-reset");
  await wardrobe.tap();
  await p.getByTestId("style-outfit").waitFor({ state: "visible" });
  const readLook = () =>
    p.getByRole("region", { name: "My look" }).locator("output").allTextContents();
  const original = await readLook();
  assert.equal(original.length, 5);
  await preset.tap();
  const changed = await readLook();
  assert.notDeepEqual(changed, original);
  await preset.tap();
  assert.equal(await preset.getAttribute("aria-pressed"), "true");
  await undo.tap();
  assert.deepEqual(await readLook(), original, "Repeated preset must preserve Undo");
  assert.ok(await undo.isDisabled());
  await reset.tap();
  assert.ok(await undo.isDisabled(), "Resetting an unchanged look must be a no-op");
  await preset.tap();
  await reset.tap();
  await reset.tap();
  await undo.tap();
  assert.deepEqual(await readLook(), changed, "Repeated reset must preserve Undo");
  await reset.tap();
  assert.deepEqual(await readLook(), original);
  await wardrobe.tap();
  console.log("PASS look sensitivity, repeated preset, reset and undo");
  for (const mode of ["free", "cinema"]) {
    await p.getByTestId("venue-camera").selectOption(mode);
    await p.waitForFunction((m) => window.venueRenderSnapshot().cameraMode === m, mode);
  }
  assert.ok(await p.evaluate(() => document.documentElement.scrollWidth <= innerWidth));
  await p.getByTestId("world-quality").selectOption("high");
  await p.waitForFunction(() => window.venueRenderSnapshot().finish === true);
  const upload = await p.evaluateHandle(() => {
    const input = document.createElement("input");
    input.type = "file";
    input.hidden = true;
    document.body.append(input);
    return input;
  });
  await p.getByTestId("open-capture").click();
  for (const type of [
    "photo",
    "video",
    ...(process.argv.includes("--portrait") ? ["short15", "short30"] : []),
  ]) {
    const seconds = type === "short15" ? 15 : type === "short30" ? 30 : 0;
    if (seconds) await p.getByTestId("shorts-duration").selectOption(String(seconds));
    const next = p.waitForEvent("download", { timeout: seconds * 1000 + 26000 });
    const started = Date.now();
    await p
      .getByTestId(
        seconds ? "venue-shorts" : type === "photo" ? "venue-photo" : "venue-clip",
      )
      .click();
    if (seconds === 30) {
      await p.keyboard.press("Escape");
      await p.getByTestId("venue-camera").waitFor({ state: "hidden" });
      await p.getByTestId("world-header-settings").click();
      await p.getByTestId("open-capture").click();
      assert.equal(await p.getByTestId("shorts-duration").inputValue(), "30");
      assert.equal(await p.getByTestId("shorts-duration").isDisabled(), true);
      assert.match(await p.getByTestId("venue-clip").textContent(), /REC/);
      await p.getByTestId("venue-camera").selectOption("follow");
    }
    const dl = await next;
    if (seconds) {
      await p.waitForFunction(
        (mode) => window.venueRenderSnapshot().cameraMode === mode,
        seconds === 30 ? "follow" : "cinema",
      );
      assert.equal(await p.getByTestId("shorts-duration").isEnabled(), true);
    }
    const elapsed = Date.now() - started;
    if (seconds) assert.ok(elapsed >= seconds * 1000 - 100);
    await upload.asElement().setInputFiles(await dl.path());
    const stats = await upload.evaluate(async (input, photo) => {
      const url = URL.createObjectURL(input.files[0]);
      const media = document.createElement(photo ? "img" : "video");
      try {
        media.muted = true;
        media.src = url;
        if (photo) await media.decode();
        else await media.play();
        const canvas = document.createElement("canvas");
        canvas.width = 96;
        canvas.height = 96;
        const ctx = canvas.getContext("2d", { willReadFrequently: true });
        function sample() {
          ctx.drawImage(media, 0, 0, 96, 96);
          const data = ctx.getImageData(0, 0, 96, 96).data;
          return data.filter((_, i) => i % 4 !== 3);
        }
        const a = sample();
        let changed = 0;
        if (!photo) {
          await new Promise((r) => setTimeout(r, 1100));
          const b = sample();
          changed = a.filter((v, i) => Math.abs(v - b[i]) > 5).length;
        }
        return {
          dimensions: [media.videoWidth, media.videoHeight],
          spread: Math.max(...a) - Math.min(...a),
          changed,
          audio: photo ? 0 : media.captureStream().getAudioTracks().length,
        };
      } finally {
        if (!photo) media.pause();
        URL.revokeObjectURL(url);
      }
    }, type === "photo");
    console.log(type, stats);
    assert.ok(stats.spread > 30);
    if (seconds) {
      assert.deepEqual(stats.dimensions, [540, 960]);
      console.log("PASS portrait", seconds, elapsed, stats.audio);
    }
    if (type !== "photo") {
      assert.ok(stats.changed > 50);
      assert.equal(stats.audio, 0);
    }
  }
  await p.getByTestId("world-quality").selectOption("balanced");
  await p.waitForFunction(() => !window.venueRenderSnapshot().finish);
  await p.getByTestId("venue-clean").click();
  await p.locator('[data-clean="true"]').waitFor();
  await p.keyboard.press("Escape");
  await p.locator('[data-clean="false"]').waitFor();
  const loss = async () => {
    await p
      .locator('[data-venue-mode="3d"] canvas')
      .first()
      .evaluate((el) =>
        el.dispatchEvent(new Event("webglcontextlost", { cancelable: true })),
      );
    await p.locator('[data-venue-mode="lite"]').waitFor();
  };
  await loss();
  await ready();
  assert.equal(await p.evaluate(() => window.venueRenderSnapshot().quality), "low");
  console.log("Mobile viewport, free / cinema, HUD and simulated low recovery passed");
  await loss();
  await p.waitForTimeout(2400);
  assert.equal(await p.locator('[data-venue-mode="lite"]').count(), 1);
  assert.deepEqual(errors, []);
  console.log("Second simulated context loss remained in Lite");
} finally {
  await b.close();
}
