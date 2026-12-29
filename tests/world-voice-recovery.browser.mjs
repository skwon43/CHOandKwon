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
for (const key of ["TURNIX_API_TOKEN", "WEBRTC_TURN_SECRET", "KC_LOOPBACK_SECRET"]) {
  assert.ok(!process.env[key], "Relay secret reached the browser test runner");
}
const url = (path) => new URL(path, base).href;
const headers = { Origin: base.origin };
const root = await mkdtemp(path.join(os.tmpdir(), "first-stage-pulse-"));
const filename = path.join(root, "pulse.wav");
const pulse = fixtureWav(1);
for (let i = 44; i < pulse.length; i += 2) {
  pulse.writeInt16LE(i < 44 + 4800 ? pulse.readInt16LE(i) * 18 : 0, i);
}
await writeFile(filename, pulse);
// Chrome enumerates physical interfaces after granting mic access. Include
// loopback only for this test so its UDP socket can reach Docker on 127.0.0.1.
const loopback = process.env.KC_LOOPBACK_RELAY
  ? ["--allow-loopback-in-peer-connection"]
  : [];
const source = await chromium.launch({
  channel: "chrome",
  args: [
    ...loopback,
    "--use-fake-device-for-media-stream",
    "--use-fake-ui-for-media-stream",
    `--use-file-for-fake-audio-capture=${filename}`,
  ],
});
const channel = process.argv.includes("--chrome") ? "chrome" : "msedge";
const receiver = await chromium.launch({ channel, args: loopback });
const stage = process.argv.includes("--stage");
const artist = await source.newPage({
  reducedMotion: stage ? "no-preference" : "reduce",
  viewport: { width: 960, height: 540 },
});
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
  answers = 0,
  offers = 0;
const externalRelay = process.argv.includes("--turnix");
const relayOnly = externalRelay || process.argv.includes("--relay-only");
const requireStun = process.argv.includes("--stun");
function instrument({ slow, forceRelay }) {
  const monitor = { events: [], peak: 0, peer: null, stream: null, started: 0 };
  window.soundProbe = monitor;
  const trace = [];
  window.voiceTrace = trace;
  window.stalls = [];
  new PerformanceObserver((list) => {
    for (const e of list.getEntries())
      if (e.duration >= 80)
        window.stalls.push([
          performance.timeOrigin + e.startTime,
          Math.round(e.duration),
        ]);
  }).observe({ type: "longtask", buffered: true });
  const stamp = (label) =>
    trace.push([label, Math.round(performance.timeOrigin + performance.now())]);
  const Original = window.RTCPeerConnection;
  window.RTCPeerConnection = class extends Original {
    constructor(...args) {
      stamp("construct");
      if (forceRelay) args[0] = { ...args[0], iceTransportPolicy: "relay" };
      super(...args);
      stamp("constructed");
      monitor.peer = this;
      monitor.types = [];
      monitor.issues = [];
      monitor.servers = this.getConfiguration().iceServers?.length;
      this.addEventListener("icecandidateerror", (e) =>
        monitor.issues.push(e.errorCode),
      );
      this.addEventListener("icecandidate", (e) => {
        if (e.candidate) monitor.types.push(e.candidate.type);
      });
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
async function provision(page, name) {
  page.setDefaultTimeout(18000);
  page.on("pageerror", (e) => errors.push(e.message.slice(0, 100)));
  await page.addInitScript(instrument, {
    slow: slowPeer && page === fan,
    forceRelay: relayOnly,
  });
  const r = await page.request.post(url("/api/auth/sign-up/email"), {
    headers,
    data: {
      email: `${randomUUID()}@example.test`,
      password: `${randomUUID()}_test`,
      name,
    },
  });
  assert.equal(r.status(), 200);
}
async function join(page, name) {
  if (name) await provision(page, name);
  await page.goto(url(stage ? "/venue?worldDiagnostics=1" : "/venue"));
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
async function verifyPath() {
  const paths = await Promise.all(
    [artist, fan].map((p) =>
      p.evaluate(async () => {
        const { peer, types } = window.soundProbe;
        const stats = await peer.getStats();
        const transport = [...stats.values()].find(
          (s) => s.type === "transport" && s.selectedCandidatePairId,
        );
        const pair = stats.get(transport?.selectedCandidatePairId);
        const local = stats.get(pair?.localCandidateId);
        const servers = peer.getConfiguration().iceServers ?? [];
        const urls = servers.flatMap((server) => server.urls);
        return {
          local: local?.candidateType,
          remote: stats.get(pair?.remoteCandidateId)?.candidateType,
          via: local?.relayProtocol,
          srflx: types.includes("srflx"),
          stun: urls.includes("stun:stun.cloudflare.com:3478"),
          hasTurn: urls.some((url) => url.startsWith("turn:")),
          region: urls
            .map((url) => /^turns?:([a-z0-9-]+)\.turnix\.io:/.exec(url)?.[1])
            .find(Boolean),
          errors: window.soundProbe.issues,
        };
      }),
    ),
  );
  console.log("ICE path", JSON.stringify(paths));
  for (const path of paths) {
    if (relayOnly) {
      assert.equal(path.local, "relay");
      if (!externalRelay)
        assert.equal(path.via, process.env.KC_LOOPBACK_RELAY?.split("=")[1]);
    } else {
      assert.ok(path.local && path.local !== "relay" && path.remote !== "relay");
      if (requireStun) assert.equal(path.stun, true);
      if (process.argv.includes("--bad-relay")) {
        assert.equal(path.hasTurn, true);
        assert.ok(path.errors.includes(401), "Expected the test TURN rejection");
      }
    }
  }
}
// A direct connection can be nominated before STUN gathering finishes.
// Exercise each browser independently with no remote candidates as well.
async function checkStun(page) {
  const elapsed = await page.evaluate(async () => {
    const peer = new RTCPeerConnection({
      iceServers: [{ urls: "stun:stun.cloudflare.com:3478" }],
    });
    try {
      const start = performance.now();
      const candidate = new Promise((resolve) => {
        const timer = setTimeout(() => resolve(null), 5000);
        peer.onicecandidate = (e) => {
          if (e.candidate?.type !== "srflx") return;
          clearTimeout(timer);
          resolve(Math.round(performance.now() - start));
        };
      });
      peer.createDataChannel("probe");
      await peer.setLocalDescription(await peer.createOffer());
      return await candidate;
    } finally {
      peer.close();
    }
  });
  assert.ok(typeof elapsed === "number", "External STUN yielded no srflx candidate");
  return elapsed;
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
  if (requireStun)
    console.log("PASS STUN srflx ms", await Promise.all([artist, fan].map(checkStun)));
  if (stage) {
    await provision(artist, "Mic probe");
    await provision(fan, "Mobile probe");
  } else await join(artist, "Mic probe");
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
  if (stage) await join(artist);
  await button(artist, "Join listening").click();
  await playing(artist);
  if (stage) {
    await artist.getByTestId("world-header-settings").click();
    const check = artist.getByTestId("mic-check");
    await check.locator("summary").click();
    await check.locator("select").first().selectOption("warm");
    assert.ok(
      await check.evaluate((box) => box.scrollWidth <= box.clientWidth + 2),
      "Mic preflight overflow",
    );
    await artist.getByTestId("mic-check-toggle").click();
    await artist.waitForFunction(
      () => {
        const box = document.querySelector('[data-testid="mic-check"]');
        return box?.dataset.state === "ready" && box.querySelector("meter").value > -58;
      },
      undefined,
      { timeout: 12000 },
    );
    await artist.getByTestId("monitor-headphones").check();
    await artist.getByTestId("monitor-headphones").uncheck();
    assert.equal(await artist.evaluate(() => window.soundProbe.peer === null), true);
    await artist.getByTestId("world-dock-close").click();
    await artist.waitForFunction(() =>
      window.soundProbe.stream.getTracks().every((t) => t.readyState === "ended"),
    );
    console.log("PASS preflight level, no peer, release on close");
    if (process.argv.includes("--timeout-check")) {
      await artist.getByTestId("world-header-settings").click();
      const began = performance.now();
      await artist.getByTestId("mic-check-toggle").click();
      await artist.waitForFunction(
        () =>
          document.querySelector('[data-testid="mic-check"]')?.dataset.state ===
          "ready",
      );
      await artist.waitForFunction(
        () =>
          document.querySelector('[data-testid="mic-check"]')?.dataset.state ===
            "idle" &&
          window.soundProbe.stream.getTracks().every((t) => t.readyState === "ended"),
        undefined,
        { timeout: 35000 },
      );
      assert.equal(await artist.evaluate(() => window.soundProbe.peer === null), true);
      const elapsed = Math.round(performance.now() - began);
      assert.ok(elapsed >= 29900);
      console.log("PASS mic timeout ms", elapsed);
      await artist.getByTestId("world-dock-close").click();
    }
  }
  await artist.getByTestId("world-live-controls").click();
  if (stage) {
    await artist.getByTestId("backstage").waitFor();
    const applied = artist.locator('select:has(option[value="warm"])');
    assert.equal(await applied.first().inputValue(), "warm");
  }
  await button(artist, "Start microphone").click();
  await artist
    .getByText("Your microphone is live for connected audience members.")
    .waitFor();
  if (stage) {
    await artist.waitForFunction(
      () => window.venueRenderSnapshot?.()?.headliner?.singing,
    );
    await artist.getByTestId("world-panel-dance").click();
    for (const move of [8, 9]) {
      await artist.getByTestId(`world-dance-${move}`).click();
      await artist.waitForFunction((move) => {
        const s = window.venueRenderSnapshot();
        return s.headliner?.singing && s.player.dancing && s.player.dance === move;
      }, move);
      await pause(2700);
    }
    await artist.getByTestId("world-live-controls").click();
    console.log("PASS 3D microphone with jump and spin");
  }
  const enterAt = performance.now();
  let negotiating = false;
  let earlySignals = 0;
  fan.on("request", (r) => {
    if (!negotiating && r.method() === "POST" && r.url() === url("/api/showcase/live"))
      earlySignals++;
  });
  await join(fan, stage ? undefined : "Mobile probe");
  assert.equal(earlySignals, 0);
  assert.ok(
    await fan.evaluate(() => {
      const p = window.soundProbe.peer;
      return (
        !window.soundProbe.stream &&
        (!p ||
          (!p.localDescription &&
            !p.remoteDescription &&
            !p.getSenders().length &&
            !p.getReceivers().length &&
            p.iceGatheringState === "new"))
      );
    }),
  );
  fan.on("request", (request) => {
    if (
      request.method() === "POST" &&
      request.url() === url("/api/showcase/live") &&
      request.postDataJSON().type === "answer"
    )
      answers++;
  });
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
  negotiating = true;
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
  await audible().catch(async (error) => {
    for (const page of [artist, fan]) {
      console.log(
        "ICE path failure",
        await page.evaluate(() => {
          const { servers, types, issues, peer } = window.soundProbe;
          return JSON.stringify({
            servers,
            types,
            issues,
            state: peer?.connectionState,
            trace: window.voiceTrace.slice(-14).map(([action]) => action),
          });
        }),
      );
    }
    throw error;
  });
  const micMs = Math.round(performance.now() - start);
  await verifyPath();
  const networkPanel = artist.getByTestId("voice-network").locator("summary");
  await networkPanel.click();
  const sample = artist.locator('[data-testid="voice-sample"][data-connected="1"]');
  await sample.waitFor({ timeout: 8000 });
  assert.match((await sample.textContent()) ?? "", /RTT/);
  const mode =
    relayOnly || process.argv.includes("--bad-relay")
      ? "turn"
      : requireStun || process.argv.includes("--blocked-stun")
        ? "stun"
        : "direct";
  await expect(sample.getByTestId("voice-ice-config")).toHaveAttribute(
    "data-config",
    mode,
  );
  if (relayOnly) await expect(sample).toContainText("TURN · RTT");
  console.log(
    "PASS performer voice stats",
    ((await sample.textContent()) ?? "").replaceAll("\n", " "),
  );
  await networkPanel.click();
  console.log(
    JSON.stringify({
      chrome: source.version(),
      receiver: channel,
      version: receiver.version(),
      joinMs,
      micMs,
      entryMs: Math.round(start - enterAt),
      totalMs: Math.round(start - enterAt) + micMs,
      earlySignals,
      offers,
      answers,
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
  for (const [side, page] of [
    ["tx", artist],
    ["rx", fan],
  ]) {
    console.log(
      "timing",
      side,
      JSON.stringify(
        await page.evaluate((t) => {
          const at = (x) => Math.round(x - t);
          const scene = window.venueRenderSnapshot?.();
          return {
            stalls: window.stalls
              .filter(([start, d]) => start + d >= t - 200)
              .map(([start, d]) => [at(start), d])
              .slice(-10),
            peer: window.voiceTrace
              .filter(([, start]) => start >= t)
              .map(([label, start]) => [label, at(start)])
              .slice(-15),
            world: scene?.startup,
            frames: scene?.frames,
            requests: performance
              .getEntriesByType("resource")
              .filter(
                (e) =>
                  e.name.includes("/api/showcase/live") &&
                  performance.timeOrigin + e.startTime > t - 500,
              )
              .map((e) => [
                at(performance.timeOrigin + e.startTime),
                Math.round(e.duration),
              ])
              .slice(-22),
          };
        }, browserStart),
      ),
    );
  }
  if (dropAnswer) {
    assert.ok(dropped);
    assert.equal(offers, 1, "Keep the original peer after one missing answer");
    assert.equal(answers, 2, "Retry one unconfirmed answer exactly once");
    assert.ok(micMs <= 5000, "Slow recovery of a missing answer");
  } else if (slowPeer)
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
      const onlineMs = Math.round(performance.now() - t);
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
      if (relayOnly) await verifyPath();
      await pause(600);
      const diff = await delta();
      const setupMs = await fan.evaluate(() => {
        const recent = (label) =>
          window.voiceTrace.findLast(([key]) => key === label)?.[1] ?? 0;
        return recent("constructed") - recent("construct");
      });
      const row = { round: i + 1, music, voice, diff, onlineMs, setupMs };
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
    await artist.getByTestId("stop-live-mic").click();
    await button(artist, "Start microphone").waitFor();
    await artist.waitForFunction(() =>
      window.soundProbe.stream.getTracks().every((t) => t.readyState === "ended"),
    );
    console.log("PASS quick microphone cut");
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
