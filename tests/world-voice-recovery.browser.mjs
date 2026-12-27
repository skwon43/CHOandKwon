import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { mkdtemp, writeFile } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { setTimeout as pause } from "node:timers/promises";
import { chromium, expect } from "playwright/test";
import {
  browserTestBase,
  fixtureWav,
  requireIsolatedShowcaseOrigin,
} from "./showcase-browser-fixture.mjs";

const base = browserTestBase(process.argv[2]);
requireIsolatedShowcaseOrigin(base);
const url = (path) => new URL(path, base).href;
const headers = { Origin: base.origin };
const root = await mkdtemp(path.join(os.tmpdir(), "first-stage-pulse-"));
const filename = path.join(root, "pulse.wav");
const pulse = fixtureWav(1);
for (let i = 44; i < pulse.length; i += 2) {
  pulse.writeInt16LE(i < 44 + 4800 ? pulse.readInt16LE(i) * 18 : 0, i);
}
await writeFile(filename, pulse);
const source = await chromium.launch({
  channel: "chrome",
  args: [
    "--use-fake-device-for-media-stream",
    "--use-fake-ui-for-media-stream",
    `--use-file-for-fake-audio-capture=${filename}`,
  ],
});
const channel = process.argv.includes("--chrome") ? "chrome" : "msedge";
const receiver = await chromium.launch({ channel });
const artist = await source.newPage({ reducedMotion: "reduce" });
const fan = await receiver.newPage({
  viewport: { width: 390, height: 844 },
  hasTouch: true,
  isMobile: true,
  reducedMotion: "reduce",
});
const errors = [];
const button = (p, name) => p.getByRole("button", { name, exact: true });
const audio = '[data-playback-engine="showcase"]';
const samples = [];
const startupOnly = process.argv.includes("--startup-only");
const dropAnswer = process.argv.includes("--drop-answer");
const slowPeer = process.argv.includes("--slow-peer");
let dropped = false,
  offers = 0;
function instrument(slow) {
  const monitor = { events: [], peak: 0, peer: null, stream: null, started: 0 };
  window.soundProbe = monitor;
  const trace = [];
  window.voiceTrace = trace;
  const stamp = (label) =>
    trace.push([label, Math.round(performance.timeOrigin + performance.now())]);
  const Original = window.RTCPeerConnection;
  window.RTCPeerConnection = class extends Original {
    constructor(...args) {
      stamp("construct");
      super(...args);
      stamp("constructed");
      monitor.peer = this;
      this.addEventListener("icegatheringstatechange", () =>
        stamp(`ICE ${this.iceGatheringState}`),
      );
      this.addEventListener("connectionstatechange", () =>
        stamp(`peer ${this.connectionState}`),
      );
      this.addEventListener("track", (event) => {
        stamp("track");
        event.track.addEventListener("unmute", () => stamp("unmute"));
      });
    }
    async setRemoteDescription(desc) {
      if (slow && desc.type === "offer") {
        const deadline = trace.find(([label]) => label === "construct")[1] + 6400;
        await new Promise((resolve) =>
          setTimeout(
            resolve,
            Math.max(0, deadline - performance.now() - performance.timeOrigin),
          ),
        );
      }
      stamp("remote");
      await super.setRemoteDescription(desc);
      stamp("remote set");
    }
    async setLocalDescription(desc) {
      stamp("local");
      await super.setLocalDescription(desc);
      stamp("local set");
    }
  };
  const media = navigator.mediaDevices;
  const capture = media.getUserMedia.bind(media);
  media.getUserMedia = async (options) => {
    const stream = await capture(options);
    if (options.audio) window.measureAudio(stream);
    return stream;
  };
  window.measureAudio = (stream) => {
    if (!stream || stream === monitor.stream) return;
    monitor.stream = stream;
    monitor.peak = 0;
    monitor.events = [];
    monitor.ctx ??= new AudioContext();
    const ctx = monitor.ctx;
    void ctx.resume();
    monitor.node?.disconnect();
    const node = ctx.createMediaStreamSource(stream);
    monitor.node = node;
    const analyser = ctx.createAnalyser();
    analyser.fftSize = 256;
    node.connect(analyser);
    const data = new Float32Array(analyser.fftSize);
    clearInterval(monitor.timer);
    let above = false;
    monitor.timer = setInterval(() => {
      analyser.getFloatTimeDomainData(data);
      let peak = 0;
      for (const v of data) peak = Math.max(peak, Math.abs(v));
      monitor.peak = Math.max(monitor.peak, peak);
      if (peak > 0.01 && !above) {
        const now = performance.timeOrigin + performance.now();
        if (!monitor.events.length || now - monitor.events.at(-1) > 650)
          monitor.events.push(now);
      }
      above = peak > 0.01;
    }, 5);
  };
}
async function join(page, name) {
  page.setDefaultTimeout(18000);
  page.on("pageerror", (e) => errors.push(e.message.slice(0, 100)));
  await page.addInitScript(instrument, slowPeer && page === fan);
  const r = await page.request.post(url("/api/auth/sign-up/email"), {
    headers,
    data: {
      email: `${randomUUID()}@example.test`,
      password: `${randomUUID()}_test`,
      name,
    },
  });
  assert.equal(r.status(), 200);
  await page.goto(url("/venue"));
  await button(page, "Skip").click();
  await expect(page.getByTestId("world-hud-status")).toContainText("Connected");
}
async function playing(page) {
  await page.waitForFunction(
    () => {
      const a = document.querySelector('[data-playback-engine="showcase"]');
      return a && !a.paused && a.readyState >= 2 && a.currentTime > 0;
    },
    undefined,
    { timeout: 9000 },
  );
}
async function audible(page = fan) {
  await page.waitForFunction(
    () => {
      const a = document.querySelector('[data-playback-engine="voice"]');
      if (
        !a?.srcObject ||
        a.paused ||
        a.muted ||
        !a.srcObject.getAudioTracks().some((t) => t.readyState === "live")
      )
        return false;
      window.measureAudio(a.srcObject);
      return window.soundProbe.peak > 0.01;
    },
    undefined,
    { timeout: dropAnswer ? 24000 : 14000, polling: 50 },
  );
}
async function delta() {
  const [left, right] = await Promise.all(
    [artist, fan].map((p) => p.locator(audio).evaluate((a) => a.currentTime)),
  );
  return Math.round(Math.abs(left - right) * 1000);
}
async function measure() {
  await pause(6000);
  const [a, b] = await Promise.all(
    [artist, fan].map((p) =>
      p.evaluate(() => ({
        times: window.soundProbe.events.slice(-7),
        peak: window.soundProbe.peak,
      })),
    ),
  );
  const delays = b.times
    .map((time) =>
      Math.round(time - (a.times.filter((stamp) => stamp <= time).at(-1) ?? NaN)),
    )
    .filter((ms) => ms >= 0 && ms < 750);
  const transport = await fan.evaluate(async () => {
    const stats = await window.soundProbe.peer.getStats();
    const data = [...stats.values()].find(
      (s) => s.type === "inbound-rtp" && s.kind === "audio",
    );
    return {
      codec: stats.get(data.codecId)?.mimeType,
      received: data.packetsReceived,
      lost: data.packetsLost,
      jitterMs: Math.round(data.jitter * 1000),
      concealed: data.concealedSamples,
    };
  });
  console.log(
    JSON.stringify({
      pulseMs: delays,
      sourcePeak: a.peak,
      receivedPeak: b.peak,
      transport,
    }),
  );
  assert.ok(delays.length >= 3);
  assert.ok(transport.received > 0);
}
try {
  await join(artist, "Mic probe");
  const tone = fixtureWav(300);
  const r = await artist.request.post(url("/api/tracks"), {
    headers,
    multipart: {
      title: "Voice session",
      rightsConfirmed: "true",
      contentType: "human",
      file: { name: "backing.wav", mimeType: "audio/wav", buffer: tone },
    },
  });
  assert.equal(r.status(), 201);
  const q = await artist.request.post(url("/api/showcase/queue"), {
    headers,
    data: { trackPublicId: (await r.json()).publicId },
  });
  assert.equal(q.status(), 201);
  await button(artist, "Join listening").click();
  await playing(artist);
  await artist.getByTestId("world-live-controls").click();
  await button(artist, "Start microphone").click();
  await artist
    .getByText("Your microphone is live for connected audience members.")
    .waitFor();
  await join(fan, "Mobile probe");
  if (dropAnswer)
    await fan.route("**/api/showcase/live", (route) => {
      if (
        !dropped &&
        route.request().method() === "POST" &&
        route.request().postDataJSON().type === "answer"
      ) {
        dropped = true;
        return route.fulfill({ status: 204 });
      }
      return route.continue();
    });
  artist.on("request", (request) => {
    if (
      request.method() === "POST" &&
      request.url() === url("/api/showcase/live") &&
      request.postDataJSON().type === "offer"
    )
      offers++;
  });
  const start = performance.now();
  for (const [label, page] of [
    ["tx", artist],
    ["rx", fan],
  ]) {
    page.on("request", (r) => {
      if (
        r.method() === "POST" &&
        r.url() === url("/api/showcase/live") &&
        performance.now() - start < 8500
      )
        console.log(
          "signal",
          label,
          r.postDataJSON().type,
          Math.round(performance.now() - start),
        );
    });
  }
  const browserStart = await fan.evaluate(
    () => performance.timeOrigin + performance.now(),
  );
  await button(fan, "Join listening").click();
  await playing(fan);
  const joinMs = Math.round(performance.now() - start);
  await audible();
  const micMs = Math.round(performance.now() - start);
  console.log(
    JSON.stringify({
      chrome: source.version(),
      receiver: channel,
      version: receiver.version(),
      joinMs,
      micMs,
      offers,
      dropped,
      deltaMs: await delta(),
    }),
  );
  console.log(
    "Receiver trace",
    JSON.stringify(
      (await fan.evaluate(() => window.voiceTrace)).map(([label, at]) => [
        label,
        Math.round(at - browserStart),
      ]),
    ),
  );
  if (dropAnswer) assert.ok(dropped && offers >= 2);
  else if (slowPeer)
    assert.equal(offers, 1, "Do not replace the offer during negotiation");
  await measure();
  assert.equal(errors.length, 0);
  if (process.argv.includes("--group")) {
    const guests = [fan];
    for (let i = 1; i < 3; i++) {
      const guest = await receiver.newPage({ reducedMotion: "reduce" });
      await join(guest, `Guest ${i}`);
      guests.push(guest);
    }
    await Promise.all(guests.slice(1).map((p) => button(p, "Join listening").click()));
    await Promise.all(guests.map((p) => audible(p)));
    const received = () =>
      Promise.all(
        guests.map((p) =>
          p.evaluate(async () => {
            const stats = await window.soundProbe.peer.getStats();
            return (
              [...stats.values()].find(
                (s) => s.type === "inbound-rtp" && s.kind === "audio",
              )?.packetsReceived ?? 0
            );
          }),
        ),
      );
    const before = await received();
    await pause(5000);
    const after = await received();
    const positions = await Promise.all(
      [artist, ...guests].map((p) => p.locator(audio).evaluate((a) => a.currentTime)),
    );
    const gap = Math.round((Math.max(...positions) - Math.min(...positions)) * 1000);
    console.log(JSON.stringify({ before, after, gap, errors }));
    assert.ok(
      after.every((count, i) => count > before[i]) && gap <= 500 && errors.length === 0,
    );
  }
  if (!startupOnly) {
    const network = await fan.context().newCDPSession(fan);
    await network.send("Network.enable");
    for (let i = 0; i < 10; i++) {
      if (i === 5)
        await network.send("Network.emulateNetworkConditions", {
          offline: false,
          latency: 100,
          downloadThroughput: 1500000,
          uploadThroughput: 500000,
        });
      await fan.evaluate(() => {
        window.oldVoice = window.soundProbe.stream;
      });
      await fan.context().setOffline(true);
      await pause(i === 4 ? 6500 : 1800);
      const t = performance.now();
      await fan.context().setOffline(false);
      if (i >= 5)
        await network.send("Network.emulateNetworkConditions", {
          offline: false,
          latency: 100,
          downloadThroughput: 1500000,
          uploadThroughput: 500000,
        });
      await playing(fan);
      const music = Math.round(performance.now() - t);
      await audible();
      assert.equal(
        await fan.evaluate(() => window.oldVoice !== window.soundProbe.stream),
        true,
        "Reconnection must establish a fresh stream",
      );
      const voice = Math.round(performance.now() - t);
      await pause(600);
      const diff = await delta();
      const row = { round: i + 1, music, voice, diff };
      samples.push(row);
      console.log(JSON.stringify(row));
    }
    await measure();
    await fan.evaluate(() => {
      window.oldVoice = window.soundProbe.stream;
    });
    await artist.context().setOffline(true);
    await pause(2000);
    await artist.context().setOffline(false);
    await button(artist, "Start microphone").waitFor();
    await button(artist, "Start microphone").click();
    await fan.waitForFunction(
      () => {
        const a = document.querySelector('[data-playback-engine="voice"]');
        return a?.srcObject && a.srcObject !== window.oldVoice;
      },
      undefined,
      { timeout: 12000 },
    );
    await audible();
    console.log(
      "Performer safely restarted after network loss",
      JSON.stringify(errors),
    );
    assert.equal(errors.length, 0);
    assert.ok(samples.every((s) => s.music <= 5000 && s.diff <= 500));
    assert.ok(joinMs <= 5000);
    assert.ok(
      samples.every((s) => s.voice <= 5000),
      "Slow voice recovery",
    );
  }
} finally {
  await Promise.all([source.close(), receiver.close()]);
}
