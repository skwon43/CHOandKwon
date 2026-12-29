import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import path from "node:path";
import { chromium } from "playwright";
import {
  browserTestBase,
  fixtureWav,
  requireIsolatedShowcaseOrigin,
} from "./showcase-browser-fixture.mjs";
import { verifyVenueHud } from "./venue-controls.mjs";

const base = browserTestBase(process.argv[2]);
requireIsolatedShowcaseOrigin(base);
const root = path.dirname(process.env.KC_DATABASE_FILE);
const url = (p) => new URL(p, base).href;
const headers = { Origin: base.origin };
const verifyHud = process.argv.includes("--hud");
const browser = await chromium.launch({
  channel: "chrome",
  args: verifyHud ? ["--enable-gpu"] : [],
});
const artist = await browser.newPage({ viewport: { width: 960, height: 540 } });
const fan = await browser.newPage({ viewport: { width: 1440, height: 810 } });
if (verifyHud)
  await fan.addInitScript(() => {
    window.__stageSounds = [];
    const start = AudioBufferSourceNode.prototype.start;
    AudioBufferSourceNode.prototype.start = function (...args) {
      const result = start.apply(this, args);
      const buf = this.buffer;
      if (
        this.context.state === "running" &&
        buf?.sampleRate === 24000 &&
        buf.getChannelData(0).some((x) => Math.abs(x) > 0.01)
      ) {
        if (buf.length === 31680) window.__stageSounds.push("fog");
        if (buf.length === 22080) window.__stageSounds.push("confetti");
      }
      return result;
    };
  });
const errors = [];
const get = async () =>
  fan.evaluate(() => {
    const s = window.venueRenderSnapshot();
    const { look, quality, reactive, pulse, bass, impact, lettering } = s.stage;
    return {
      look,
      quality,
      reactive,
      pulse,
      bass,
      impact,
      lettering,
      at: s.desk?.fogAt,
      fog: s.fogJets,
      age: s.fogAge,
      instances: s.fogInstances,
      effectBudget: s.effectBudget,
      fps: s.fps,
    };
  });
async function register(page, name) {
  page.setDefaultTimeout(verifyHud ? 30000 : 18000);
  page.on("pageerror", (e) => errors.push(e.message));
  page.on("console", (m) => {
    if (/GL_INVALID|Shader Error|VALIDATE_STATUS|ERROR: 0:/.test(m.text()))
      errors.push(m.text().slice(0, 800));
  });
  const signup = await page.request.post(url("/api/auth/sign-up/email"), {
    headers,
    data: {
      name,
      email: `${randomUUID()}@example.test`,
      password: `${randomUUID()}_test`,
    },
  });
  assert.equal(signup.status(), 200);
}
async function enter(page) {
  await page.goto(url("/venue?worldDiagnostics=1"));
  await page.getByRole("button", { name: "Skip", exact: true }).click();
}
async function settings(quality) {
  await fan.getByTestId("world-header-settings").click();
  await fan.getByTestId("venue-camera").selectOption("stage");
  await fan.getByTestId("world-quality").selectOption(quality);
  await fan.getByTestId("world-dock-close").click();
  await fan.waitForFunction(
    (q) => window.venueRenderSnapshot().stage.quality === q,
    quality,
  );
}
const shot = async (name) =>
  fan.screenshot({ path: path.join(root, `${name}.jpg`), quality: 91 });
try {
  await register(artist, "Stage artist");
  await register(fan, "Front row");
  const buffer = fixtureWav(210);
  // Broadband ticks over low-frequency test bursts, separated by silence.
  for (let i = 0; i < (buffer.length - 44) / 2; i++) {
    const t = (i % 6400) / 8000;
    const sample =
      0.83 * Math.sin(2 * Math.PI * 76 * t) * Math.exp(-12 * t) +
      0.26 * Math.sin(2 * Math.PI * 321 * t) * Math.exp(-8 * t) +
      0.18 * Math.sin(2 * Math.PI * 3000 * t) * Math.exp(-30 * t);
    buffer.writeInt16LE(Math.round(sample * 22500), 44 + i * 2);
  }
  const track = await artist.request.post(url("/api/tracks"), {
    headers,
    multipart: {
      title: "Light calibration",
      rightsConfirmed: "true",
      contentType: "human",
      file: { name: "probe.wav", mimeType: "audio/wav", buffer },
    },
  });
  assert.equal(track.status(), 201);
  const queue = await artist.request.post(url("/api/showcase/queue"), {
    headers,
    data: { trackPublicId: (await track.json()).publicId },
  });
  assert.equal(queue.status(), 201);
  if (verifyHud) {
    await enter(artist);
    console.log("Artist joined");
  } else await Promise.all([enter(artist), enter(fan)]);
  await artist.waitForFunction(() => window.venueRenderSnapshot?.()?.stage);
  await artist.getByTestId("world-header-settings").click();
  await artist.getByTestId("world-quality").selectOption("low");
  await artist.getByTestId("world-dock-close").click();
  await artist.getByTestId("world-live-controls").click();
  if (verifyHud) {
    console.log("Artist controls ready");
    await enter(fan);
    console.log("Listener joined");
  }
  await fan.getByRole("button", { name: "Join listening", exact: true }).click();
  await fan.waitForFunction(() => window.venueRenderSnapshot?.()?.stage?.reactive);
  await settings("balanced");
  if (await fan.getByTestId("world-chat").isVisible())
    await fan.getByTestId("world-panel-chat").click();
  const action = async (cmd) => {
    await artist.waitForFunction(
      () =>
        document
          .querySelector("[data-world-connection]")
          ?.getAttribute("data-world-connection") === "connected",
    );
    await artist.getByTestId(`desk-${cmd}`).click();
  };
  if (verifyHud) await verifyVenueHud({ artist, fan, shot, root });
  if (process.argv.includes("--launch")) {
    await artist.getByTestId("backstage").waitFor();
    await fan.getByTestId("encore").click();
    await artist.getByTestId("encore-count").filter({ hasText: "× 1" }).waitFor();
    assert.ok(await fan.getByTestId("encore").isDisabled());
    await action("Unison");
    await fan.getByTestId("rally-cue").waitFor();
    await fan.waitForFunction(() => window.venueRenderSnapshot().groupDance);
    await fan.waitForFunction(() => !window.venueRenderSnapshot().groupDance);
    console.log("PASS group start, end, backstage and encore");
  }
  if (process.argv.includes("--crowd")) {
    for (const kind of ["Hype", "Wave", "PassMic"]) {
      await action(kind);
      await fan.waitForFunction(
        (k) => window.venueRenderSnapshot().headliner?.gesture === k,
        kind,
        { timeout: 6000 },
      );
    }
    console.log("PASS performer Hype Wave PassMic on peer");
    await fan.getByTestId("world-header-settings").click();
    await fan.getByTestId("venue-camera").selectOption("follow");
    await fan.getByTestId("world-dock-close").click();
    await fan.getByTestId("world-panel-schedule").click();
    for (const name of ["clap", "heart", "fire"]) {
      await artist.waitForFunction(
        () => window.venueRenderSnapshot().stage.feedback < 0.12,
      );
      await fan.getByTestId(`react-${name}`).click();
      await artist.waitForFunction(
        () => window.venueRenderSnapshot().stage.feedback > 0.18,
        undefined,
        { timeout: 8000 },
      );
      if (name === "clap") {
        await artist.waitForFunction(
          () => window.venueRenderSnapshot().dynamics.heat > 0.68,
          undefined,
          { timeout: 6000 },
        );
        const energy = await artist.getByTestId("crowd-energy").textContent();
        assert.match(energy, /\d+%/);
        console.log("PASS crowd heat", energy);
      }
      await shot(name);
      console.log("Received reaction", name);
    }
    await fan.getByTestId("world-dock-close").click();
    await fan.keyboard.press("5");
    await artist.waitForFunction(() =>
      window
        .venueRenderSnapshot()
        .actors.some((a) => a.displayName === "Front row" && a.target.dance === 5),
    );
    const editor = artist
      .locator("details")
      .filter({ has: artist.getByTestId("mark-drop") });
    await editor.locator("summary").click();
    const t =
      Number((await editor.locator("summary").textContent()).match(/(\d+)\s*\//)?.[1]) +
      7;
    assert.ok(Number.isFinite(t));
    await artist.getByTestId("cue-second").fill(String(t));
    await artist.getByTestId("mark-drop").click();
    await artist.getByTestId("apply-program").click();
    await fan.waitForFunction(
      (at) => window.venueRenderSnapshot().desk?.program?.drops.includes(at),
      t,
    );
    await Promise.all(
      [fan, artist].map(async (p) => {
        await p.waitForFunction(
          () => window.venueRenderSnapshot().dynamics.dip > 0.1,
          undefined,
          { timeout: 10000 },
        );
        await p.waitForFunction(
          () => {
            const s = window.venueRenderSnapshot();
            return (
              s.dynamics.jump > 0.05 &&
              s.actors.some(
                (a) => a.displayName === "Front row" && a.reactionLift > 0.05,
              ) &&
              s.dynamics.burst > 0.15 &&
              s.fogJets
            );
          },
          undefined,
          { timeout: 2500 },
        );
      }),
    );
    console.log("PASS shared drop contraction, burst, jump and fog");
    await fan.keyboard.press("0");
    await artist.waitForFunction(() =>
      window
        .venueRenderSnapshot()
        .actors.some((a) => a.displayName === "Front row" && a.target.dance === 0),
    );
    await settings("balanced");
    console.log("Shared dance 5 and stop passed");
  }
  if (verifyHud) {
    await fan.evaluate(() => {
      window.__stageSounds = [];
    });
    await action("Confetti");
    await fan.waitForFunction(
      () => window.__stageSounds.includes("confetti"),
      undefined,
      { timeout: 6500 },
    );
  }
  const fog = [];
  for (const quality of ["balanced", "low", "low", "high"]) {
    if ((await get()).quality !== quality) await settings(quality);
    const before = (await get()).at;
    await action("Fog");
    await fan.waitForFunction(
      (old) => {
        const s = window.venueRenderSnapshot();
        return s.desk?.fogAt && s.desk.fogAt !== old;
      },
      before ?? 0,
      { timeout: 6000 },
    );
    await fan.waitForTimeout(1550);
    const state = await get();
    console.log("fog", JSON.stringify(state));
    fog.push(state);
    assert.ok(state.age > 0 && state.age < 4);
    assert.equal(
      state.instances,
      state.effectBudget === 2
        ? 32
        : quality === "low" || state.effectBudget === 1
          ? 48
          : 192,
    );
    await artist.waitForFunction(
      (at) => {
        const s = window.venueRenderSnapshot();
        return s.desk?.fogAt === at && s.fogJets && s.fogAge < 4;
      },
      state.at,
      { timeout: 2500 },
    );
    await shot(`fog${fog.length}`);
  }
  if (verifyHud) {
    const sounds = await fan.evaluate(() => window.__stageSounds);
    console.log("Stage cues", sounds);
    assert.ok(
      sounds.filter((kind) => kind === "fog").length >= 2,
      "repeated fog audio",
    );
  }
  for (const name of ["Redline", "Acid", "Halogen"]) {
    await action(name);
    await fan.waitForFunction((n) => {
      const s = window.venueRenderSnapshot().stage;
      return s.look === n && s.lettering < 0.05;
    }, name);
    await fan.waitForTimeout(500);
    const samples = await fan.evaluate(async () => {
      const values = [];
      for (let i = 0; i < 42; i++) {
        const s = window.venueRenderSnapshot().stage;
        values.push([s.pulse, s.impact ?? 0, s.bass]);
        await new Promise((resolve) => setTimeout(resolve, 43));
      }
      return [0, 1, 2].map((k) => [
        Math.min(...values.map((row) => row[k])),
        Math.max(...values.map((row) => row[k])),
      ]);
    });
    console.log(name, JSON.stringify(samples));
    assert.ok(
      samples[1][0] < 0.24 && samples[1][1] > 0.85,
      "Kick response should expand and release",
    );
    await fan.waitForFunction(() => window.venueRenderSnapshot().stage.impact > 0.87);
    await shot(name);
    if (process.argv.includes("--hud")) {
      const ink = await fan
        .locator("[data-world-preview]")
        .evaluate((el) => getComputedStyle(el).getPropertyValue("--venue-ink").trim());
      assert.equal(
        ink,
        { Redline: "#ff9970", Acid: "#dcff83", Halogen: "#ffdc97" }[name],
      );
    }
  }
  await settings("low");
  await fan.waitForFunction(() => !window.venueRenderSnapshot().fogJets);
  const before = (await get()).at;
  await action("Fog");
  await fan.waitForFunction((at) => {
    const s = window.venueRenderSnapshot();
    return s.desk.fogAt > at && s.fogJets && s.fogAge < 3;
  }, before);
  await fan.getByTestId("world-header-settings").click();
  const reduce = fan.getByTestId("world-stage-motion");
  await reduce.check();
  await fan.waitForFunction(() => {
    const s = window.venueRenderSnapshot();
    return s.stage.reduced && !s.fogJets && !s.stage.impact && !s.stage.lasers;
  });
  await reduce.uncheck();
  await fan.getByTestId("world-quality").selectOption("balanced");
  await fan.getByTestId("world-dock-close").click();
  await fan.waitForFunction(() => window.venueRenderSnapshot().stage.reactive);
  console.log("Late fog retrigger and motion reduction passed");
  if (process.argv.includes("--graphics")) {
    await fan.waitForFunction(() => window.venueRenderSnapshot().headliner?.z < -7.5);
    const camera = async (mode) => {
      await fan.getByTestId("world-header-settings").click();
      await fan.getByTestId("venue-camera").selectOption(mode);
      await fan.getByTestId("world-dock-close").click();
      await fan.waitForFunction(
        (m) => window.venueRenderSnapshot().cameraMode === m,
        mode,
      );
      await fan.waitForTimeout(520);
      await shot(mode);
    };
    for (const mode of ["portrait", "crane", "shoulder", "cinema", "stage"])
      await camera(mode);
    await action("Phones");
    await fan.waitForFunction(() => window.venueRenderSnapshot().encore.phones > 0);
    await action("Confetti");
    await fan.waitForFunction(() => window.venueRenderSnapshot().encore.confetti);
    await action("Glitch");
    await fan.waitForFunction(() => window.venueRenderSnapshot().stage.glitch > 0);
    await shot("finale");
    console.log(
      "Graphics",
      await fan.evaluate(() => {
        const s = window.venueRenderSnapshot();
        return { headliner: s.headliner, encore: s.encore, glitch: s.stage.glitch };
      }),
    );
    await action("Auto");
    await fan.waitForFunction(() => {
      const s = window.venueRenderSnapshot();
      return !s.encore.phones && !s.encore.confetti && !s.stage.glitch;
    });
    await fan.getByTestId("world-header-settings").click();
    const waiting = fan.waitForEvent("download", { timeout: 22000 });
    await fan.getByTestId("open-capture").click();
    await fan.getByTestId("venue-shorts").click();
    await fan.getByTestId("world-dock-close").click();
    const clip = await waiting;
    const file = path.join(root, `vertical${path.extname(clip.suggestedFilename())}`);
    await clip.saveAs(file);
    const meta = await fan.evaluate(
      async (b) => {
        const video = document.createElement("video");
        video.src = URL.createObjectURL(
          new Blob([Uint8Array.from(atob(b), (c) => c.charCodeAt(0))]),
        );
        video.muted = true;
        // loadeddata may precede the compositor's first frame in headless Chrome.
        const presented = new Promise((resolve, reject) => {
          video.onerror = reject;
          const timer = setTimeout(() => reject(new Error("No decoded frame")), 6000);
          video.requestVideoFrameCallback((_, meta) => {
            clearTimeout(timer);
            resolve(meta.mediaTime);
          });
        });
        await video.play();
        const firstTime = await presented;
        if (firstTime > 0.5) throw Error("Missing initial video frames");
        const sample = document.createElement("canvas");
        sample.width = 54;
        sample.height = 96;
        const ctx = sample.getContext("2d");
        ctx.drawImage(video, 0, 0, 54, 96);
        const bright = ctx
          .getImageData(0, 0, 54, 96)
          .data.some((v, i) => i % 4 !== 3 && v > 50);
        const first = ctx.getImageData(0, 0, 54, 96).data;

        await new Promise((r) => setTimeout(r, 1150));
        ctx.drawImage(video, 0, 0, 54, 96);
        const later = ctx.getImageData(0, 0, 54, 96).data;
        const changed = first.filter((v, i) => Math.abs(v - later[i]) > 6).length;
        const tracks = video.captureStream().getAudioTracks().length;
        video.pause();
        URL.revokeObjectURL(video.src);
        return [video.videoWidth, video.videoHeight, tracks, bright, changed > 50];
      },
      (await (await import("node:fs/promises")).readFile(file)).toString("base64"),
    );
    console.log("Vertical", meta, file);
    assert.deepEqual(meta, [540, 960, 0, true, true]);
  }
  if (process.argv.includes("--clip")) {
    await action("Redline");
    await fan.waitForFunction(
      () => {
        const s = window.venueRenderSnapshot().stage;
        return (
          s.look === "Redline" &&
          s.elapsedSeconds % 32 > 10 &&
          s.elapsedSeconds % 32 < 18
        );
      },
      undefined,
      { timeout: 36000 },
    );
    await action("Fog");
    await fan.getByTestId("world-header-settings").click();
    const download = fan.waitForEvent("download", { timeout: 20000 });
    await fan.getByTestId("open-capture").click();
    await fan.getByTestId("venue-clip").click();
    await fan.getByTestId("venue-camera").selectOption("stage");
    await fan.getByTestId("world-dock-close").click();
    for (const name of ["Redline", "Acid", "Halogen"]) {
      if (name !== "Redline") await action(name);
      await fan.waitForFunction(
        (n) => window.venueRenderSnapshot().stage.look === n,
        name,
      );
      await fan.waitForTimeout(750);
      await fan.waitForFunction(() => window.venueRenderSnapshot().stage.impact > 0.7);
      await shot(`${name}-live`);
      await fan.waitForTimeout(2200);
    }
    const clip = await download;
    const filename = path.join(
      root,
      `Sublevel-01${path.extname(clip.suggestedFilename())}`,
    );
    await clip.saveAs(filename);
    console.log("Stage clip", filename);
  }
  console.log("Errors", JSON.stringify(errors));
  assert.equal(errors.length, 0);
  assert.ok(
    fog.every((s) => s.fog),
    "Every desk trigger reaches the renderer",
  );
  console.log("PASS stage visuals", browser.version());
} catch (error) {
  if (verifyHud) {
    console.error(String(error).slice(0, 650));
    await Promise.allSettled([
      shot("error"),
      artist.screenshot({ path: path.join(root, "error-stage.jpg") }),
    ]);
  }
  throw error;
} finally {
  await browser.close();
}
