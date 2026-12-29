import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { readFile } from "node:fs/promises";
import path from "node:path";
import { chromium } from "playwright";
import {
  browserTestBase,
  requireIsolatedShowcaseOrigin,
} from "./showcase-browser-fixture.mjs";

const base = browserTestBase(process.argv[2]);
requireIsolatedShowcaseOrigin(base);
const root = path.dirname(process.env.KC_DATABASE_FILE);
const check = process.argv.includes("--check");
const duo = process.argv.includes("--duo");
const url = (p) => new URL(p, base).href;
const browser = await chromium.launch({
  channel: "chrome",
  headless: check,
  args: check
    ? ["--use-fake-ui-for-media-stream", "--use-fake-device-for-media-stream"]
    : ["--start-maximized"],
});
const page = await browser.newPage({
  viewport: check ? { width: 1440, height: 810 } : null,
});
const errors = [];
page.on("pageerror", (e) => errors.push(e.message));
page.on("console", (m) => {
  if (/GL_INVALID|Shader Error|VALIDATE_STATUS|ERROR: 0:/.test(m.text()))
    errors.push(m.text().slice(0, 300));
});
const post = async (p, data, multipart, client = page) => {
  const res = await client.request.post(url(p), {
    headers: { Origin: base.origin },
    data,
    multipart,
    timeout: 60000,
  });
  assert.ok(res.ok(), `${p} ${res.status()}`);
  return res.json();
};
try {
  await post("/api/auth/sign-up/email", {
    email: `${randomUUID()}@example.test`,
    password: `${randomUUID()}_local`,
    name: "First Stage",
  });
  // The local project's own PCM test loop. No external music or accounts.
  const wav = await readFile("public/audio/basement-signal.wav");
  assert.equal(wav.toString("ascii", 36, 40), "data");
  const buffer = Buffer.concat([
    wav.subarray(0, 44),
    ...Array(12).fill(wav.subarray(44)),
  ]);
  buffer.writeUInt32LE(buffer.length - 8, 4);
  buffer.writeUInt32LE(buffer.length - 44, 40);
  const { publicId } = await post("/api/tracks", undefined, {
    title: "Basement Signal",
    rightsConfirmed: "true",
    contentType: "human",
    file: { name: "basement.wav", mimeType: "audio/wav", buffer },
  });
  await post("/api/showcase/queue", { trackPublicId: publicId });
  await page.goto(url("/venue?worldDiagnostics=1"));
  await page.getByRole("button", { name: "Skip", exact: true }).click();
  await page.waitForFunction(
    () => window.venueRenderSnapshot?.()?.headliner?.z < -7.5,
    undefined,
    { timeout: 60000 },
  );
  const settings = async (q, c) => {
    await page.getByTestId("world-header-settings").click();
    await page.getByTestId("world-quality").selectOption(q);
    await page.getByTestId("venue-camera").selectOption(c);
    await page.getByTestId("world-dock-close").click();
    await page.waitForFunction(
      ([a, b]) => {
        const s = window.venueRenderSnapshot();
        return s.cameraMode === b && s.stage.quality === a;
      },
      [q, c],
    );
  };
  if (await page.getByTestId("world-chat").isVisible())
    await page.getByTestId("world-panel-chat").click();
  await settings("balanced", "stage");
  console.log(
    "REHEARSAL",
    url("/venue"),
    await page.evaluate(() => [
      innerWidth,
      innerHeight,
      window.venueRenderSnapshot().headliner,
    ]),
  );
  if (duo) {
    // Two isolated local identities. The listener chooses whether to enable sound.
    const listener = await browser.newPage({
      viewport: check ? { width: 1280, height: 720 } : null,
    });
    listener.on("pageerror", (e) => errors.push(e.message));
    await post(
      "/api/auth/sign-up/email",
      {
        email: `${randomUUID()}@example.test`,
        password: `${randomUUID()}_local`,
        name: "Front row",
      },
      undefined,
      listener,
    );
    await listener.goto(url("/venue?worldDiagnostics=1"));
    await listener.getByRole("button", { name: "Skip", exact: true }).click();
    await listener.getByTestId("react-heart").waitFor({ timeout: 60000 });
    if (await listener.getByTestId("world-chat").isVisible())
      await listener.getByTestId("world-panel-chat").click();
    await listener.getByTestId("world-header-settings").click();
    await listener.getByTestId("world-quality").selectOption("low");
    await listener.getByTestId("venue-camera").selectOption("stage");
    await listener.getByTestId("world-dock-close").click();
    await listener.bringToFront();
    if (check) {
      await Promise.all([
        page.getByTestId("burst-heart").waitFor({ timeout: 10000 }),
        listener.getByTestId("burst-heart").waitFor({ timeout: 10000 }),
        listener.getByTestId("react-heart").click(),
      ]);
      assert.deepEqual(errors, []);
      console.log("PASS two local rehearsal windows");
    } else {
      console.log("Close the artist window to end the rehearsal.");
      await page.waitForEvent("close", { timeout: 0 });
    }
  } else if (!check) {
    await page.bringToFront();
    await page.waitForEvent("close", { timeout: 0 });
  } else {
    await page.getByRole("button", { name: "Join listening", exact: true }).click();
    await page.waitForFunction(() => window.venueRenderSnapshot().stage.reactive);
    await page.getByTestId("world-live-controls").click();
    await page.getByRole("button", { name: "Start microphone", exact: true }).click();
    await page.waitForFunction(() => window.venueRenderSnapshot().headliner?.singing);
    await page.getByTestId("suggest-cues").evaluate((b) => {
      b.closest("details").open = true;
    });
    await page.getByTestId("suggest-cues").click();
    await page.getByTestId("apply-program").click();
    await page.waitForFunction(
      () => window.venueRenderSnapshot().desk?.program?.cues.length > 0,
    );
    await page.getByTestId("world-dock-close").click();
    await settings("balanced", "portrait");
    await page.waitForTimeout(1100);
    await page.screenshot({ path: path.join(root, "vocal.jpg") });
    await settings("balanced", "stage");
    await page.keyboard.down("d");
    await page.waitForTimeout(200);
    await page.keyboard.up("d");
    await page.waitForFunction(
      () => Math.abs(window.venueRenderSnapshot().headliner.x) > 0.12,
    );
    await page.keyboard.press("4");
    for (const q of ["balanced", "high", "low"]) {
      await settings(q, "stage");
      await page.waitForTimeout(q === "high" ? 11500 : 4800);
      const samples = await page.evaluate(async () => {
        const data = [];
        for (let i = 0; i < 8; i++) {
          const s = window.venueRenderSnapshot(),
            before = performance.now();
          await new Promise((r) => setTimeout(r, 1000));
          const after = window.venueRenderSnapshot();
          data.push([
            Math.round(
              ((after.frames - s.frames) * 1000) / (performance.now() - before),
            ),
            after.sceneScale,
            after.drawCalls,
          ]);
        }
        return data;
      });
      const fps = samples.map((s) => s[0]).sort((a, b) => a - b);
      console.log(q, {
        min: fps[0],
        median: (fps[3] + fps[4]) / 2,
        max: fps.at(-1),
        scale: samples.at(-1)[1],
      });
      assert.ok(fps[0] > 0);
    }
    await page.getByTestId("world-focus").click();
    await page.getByTestId("focus-cut").waitFor();
    await page.getByTestId("focus-cut").click();
    await page.getByTestId("focus-cut").waitFor({ state: "detached" });
    await page.waitForFunction(() => !window.venueRenderSnapshot().headliner?.singing);
    await page.getByTestId("restore-hud").click();
    await page.getByTestId("world-live-controls").waitFor();
    assert.equal(await page.getByTestId("stop-live-mic").count(), 0);
    console.log("PASS focus mode emergency mic cut and HUD restore");
    assert.deepEqual(errors, []);
    console.log("PASS rehearsal", browser.version());
  }
} finally {
  await browser.close();
}
