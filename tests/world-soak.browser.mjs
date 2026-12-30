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
const minutes = Number(process.argv[3] ?? 60);
assert.ok(Number.isInteger(minutes) && minutes > 0 && minutes <= 120);
const browser = await chromium.launch({ channel: "chrome" });
const page = await browser.newPage({ viewport: { width: 960, height: 540 } });
const listener = process.argv.includes("--pair")
  ? await browser.newPage({ viewport: { width: 960, height: 540 } })
  : undefined;
const api = page.request;
const headers = { Origin: base.origin };
const errors = [];
const samples = [];
const url = (path) => new URL(path, base).href;
const pause = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
const log = (body) => console.log(JSON.stringify(body));
let crashes = 0,
  losses = 0,
  sets = 0,
  requests = 0,
  audioGaps = 0;
for (const client of listener ? [page, listener] : [page]) {
  client.on("pageerror", (e) => errors.push(e.message.slice(0, 100)));
  client.on("crash", () => crashes++);
  client.on("response", (response) => {
    requests++;
    if (response.status() >= 500)
      errors.push(`${new URL(response.url()).pathname}:${response.status()}`);
  });
  await client.exposeFunction("reportLoss", () => losses++);
  await client.addInitScript(() =>
    document.addEventListener("webglcontextlost", () => window.reportLoss(), true),
  );
}
async function post(route, data, multipart) {
  const r = await api.post(url(route), { headers, data, multipart });
  try {
    assert.ok(r.ok(), `${route} ${r.status()}`);
    return await r.json();
  } finally {
    await r.dispose();
  }
}
try {
  await post("/api/auth/sign-up/email", {
    email: `${randomUUID()}@example.test`,
    password: `${randomUUID()}_local`,
    name: "Soak artist",
  });
  const { publicId } = await post("/api/tracks", undefined, {
    title: "Soak fixture",
    rightsConfirmed: "true",
    contentType: "human",
    file: { name: "soak.wav", mimeType: "audio/wav", buffer: fixtureWav(599) },
  });
  async function play() {
    await post("/api/showcase/queue", { trackPublicId: publicId });
    sets++;
    const response = await api.get(url("/api/showcase/session"));
    const state = await response.json();
    await response.dispose();
    const current = state.schedule.find((performance) => performance.status === "live");
    return performance.now() + Date.parse(current.endsAt) - state.serverTimeMs + 300;
  }
  let end = await play();
  const enter = async (client = page) => {
    const start = performance.now();
    await client.goto(url("/venue?worldDiagnostics=1"));
    await client.waitForFunction(
      () =>
        window.venueRenderSnapshot?.()?.player &&
        window.venueRenderSnapshot().frames > 3,
    );
    const readyMs = Math.round(performance.now() - start);
    await client.getByTestId("world-header-settings").click();
    await client.getByTestId("world-quality").selectOption("balanced");
    await client.getByTestId("world-dock-close").click();
    const join = client.getByRole("button", { name: "Join listening", exact: true });
    if (await join.isVisible()) await join.click();
    await client.waitForFunction(
      () =>
        document.querySelector('[data-playback-engine="showcase"]')?.paused === false,
    );
    return readyMs;
  };
  const snapshot = (client = page) =>
    client.evaluate(() => {
      const view = window.venueRenderSnapshot();
      const a = document.querySelector('[data-playback-engine="showcase"]');
      return {
        frames: view.frames,
        quality: view.quality,
        playing: !a.paused,
        time: a.currentTime,
        stamp: performance.timeOrigin + performance.now(),
        source: a.currentSrc.split("?")[0].split("/").slice(-2).join("/"),
        heap: Math.round(performance.memory.usedJSHeapSize / 1048576),
        nodes: document.getElementsByTagName("*").length,
        connected: document
          .querySelector('[data-testid="world-hud-status"]')
          ?.textContent.includes("Connected"),
      };
    });
  log({ browser: browser.version(), minutes, readyMs: await enter() });
  let lastFan;
  if (listener) {
    const response = await listener.request.post(url("/api/auth/sign-up/email"), {
      headers,
      data: {
        email: `${randomUUID()}@example.test`,
        password: `${randomUUID()}_local`,
        name: "Soak fan",
      },
    });
    assert.ok(response.ok());
    await response.dispose();
    log({ listenerReadyMs: await enter(listener) });
    lastFan = await snapshot(listener);
  }
  if (process.argv.includes("--cancel")) {
    const results = await page.evaluate(async () => {
      const src = document.querySelector(
        '[data-playback-engine="showcase"]',
      ).currentSrc;
      if (new URL(src).origin !== location.origin) throw Error("Local media required");
      const read = (range, method = "GET") =>
        fetch(src, {
          method,
          headers: range ? { Range: range } : {},
          cache: "no-store",
        });
      const head = await read(null, "HEAD");
      const start = await read("bytes=0-3");
      const size = Number(start.headers.get("Content-Range")?.split("/")[1]);
      const length = head.headers.get("Content-Length");
      if (length !== null && Number(length) !== size)
        throw Error(`HEAD length ${length} instead of ${size}`);
      const text = await start.text();
      const last = await read("bytes=-8");
      const suffix = (await last.arrayBuffer()).byteLength;
      const invalid = await read(`bytes=${size}-`);
      for (let i = 0; i < 30; i++) {
        const response = await read(i % 2 ? `bytes=${i * 1000}-` : null);
        if (!response.ok) throw Error("Audio unavailable");
        const reader = response.body.getReader();
        await reader.read();
        await reader.cancel();
      }
      return [
        head.status,
        size,
        start.status,
        text,
        last.status,
        suffix,
        invalid.status,
      ];
    });
    assert.deepEqual(results, [200, fixtureWav(599).length, 206, "RIFF", 206, 8, 416]);
    log({ results, cancelled: 30 });
  }
  const dancing = process.argv.includes("--dance");
  if (dancing) {
    await page.getByTestId("world-play-canvas").focus();
    await page.keyboard.press("8");
  }
  const begin = performance.now(),
    finish = begin + minutes * 60000;
  let last = await snapshot(),
    lastAt = begin;
  while (performance.now() < finish) {
    const next = Math.min(lastAt + 30000, finish);
    if (end <= next) {
      await pause(Math.max(0, end - performance.now()));
      end = await play();
    }
    await pause(Math.max(0, next - performance.now()));
    const [sample, fan] = await Promise.all([
      snapshot(),
      listener ? snapshot(listener) : undefined,
    ]);
    if (fan) {
      const interval = fan.stamp - lastFan.stamp;
      const drift = Math.abs(
        (sample.time - fan.time) * 1000 - (sample.stamp - fan.stamp),
      );
      sample.fanFps =
        Math.round(((fan.frames - lastFan.frames) * 10000) / interval) / 10;
      sample.fanHeap = fan.heap;
      sample.driftMs = Math.round(drift);
      assert.ok(
        fan.connected &&
          fan.playing &&
          fan.frames > lastFan.frames &&
          fan.quality === "balanced",
        "Listener stalled",
      );
      assert.ok(
        fan.source && fan.source === sample.source && drift <= 500,
        `Desync: ${Math.round(drift)} ms`,
      );
      lastFan = fan;
    }
    const now = performance.now();
    const fps =
      Math.round(((sample.frames - last.frames) * 10000) / (now - lastAt)) / 10;
    if (!sample.playing) audioGaps++;
    samples.push({ ...sample, fps });
    if (dancing) {
      await page.keyboard.press(String([9, 6, 7, 5, 8][(samples.length - 1) % 5]));
    }
    if (samples.length % 10 === 0 || samples.length === 1)
      log({
        seconds: Math.round((now - begin) / 1000),
        ...sample,
        fps,
        losses,
        errors: errors.length,
        sets,
      });
    assert.ok(
      fps > 0 && sample.quality === "balanced" && !losses && !crashes,
      "Unexpected renderer stop",
    );
    last = sample;
    lastAt = now;
  }
  const elapsed = Math.round((performance.now() - begin) / 1000);
  if (listener) {
    log({
      pairSamples: samples.length,
      maxDriftMs: Math.max(...samples.map((s) => s.driftMs)),
      minFanFps: Math.min(...samples.map((s) => s.fanFps)),
      peakFanHeap: Math.max(...samples.map((s) => s.fanHeap)),
    });
    await listener.close();
  }
  const reentries = [];
  for (let i = 0; i < 3; i++) {
    await page.getByTestId("world-header-leave").click();
    await page.getByRole("dialog").getByRole("link").click();
    await page.waitForURL(base.href);
    reentries.push({ ready: await enter(), ...(await snapshot()) });
  }
  const fps = samples.map((s) => s.fps).sort((a, b) => a - b);
  log({
    elapsed,
    sets,
    requests,
    errors: errors.slice(0, 3),
    losses,
    crashes,
    audioGaps,
    disconnected: samples.filter((s) => !s.connected).length,
    samples: samples.length,
    min: fps[0],
    median: fps[Math.floor(fps.length / 2)],
    max: fps.at(-1),
    peakHeap: Math.max(...samples.map((s) => s.heap)),
    initialHeap: samples[0].heap,
    lastHeap: last.heap,
    heapSeries: samples.map((s) => s.heap),
    reentries,
  });
  assert.equal(errors.length + audioGaps + losses + crashes, 0);
  assert.ok(samples.every((s) => s.connected));
} finally {
  await browser.close();
}
