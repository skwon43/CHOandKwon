import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { mkdtemp, readFile, writeFile } from "node:fs/promises";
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
const speech = process.argv.includes("--speech");
if (speech) {
  assert.ok(
    process.argv.includes("--startup-only"),
    "Speech has no periodic latency pulses",
  );
  const pcm = await readFile(".data/duck-speech.pcm");
  const fixture = fixtureWav(Math.ceil(pcm.length / 16000) + 3);
  fixture.fill(0, 44);
  pcm.copy(fixture, 44 + 16000);
  await writeFile(filename, fixture);
} else {
  const pulse = fixtureWav(1);
  for (let i = 44; i < pulse.length; i += 2) {
    // Keep the timing probe, with two harmonics for the voiced detector.
    const phase = (Math.PI * 220 * (i - 44)) / 8000;
    const harmonic = 1800 * Math.sin(phase * 2) + 1350 * Math.sin(phase * 3);
    pulse.writeInt16LE(
      i < 44 + 4800 ? Math.round(pulse.readInt16LE(i) * 18 + harmonic) : 0,
      i,
    );
  }
  await writeFile(filename, pulse);
}
// Chrome enumerates physical interfaces after granting mic access. Include
// loopback only for this test so its UDP socket can reach Docker on 127.0.0.1.
const loopback = process.env.KC_LOOPBACK_RELAY
  ? ["--allow-loopback-in-peer-connection"]
  : [];
// Keep the loopback Next server at its normal scheduling priority even
// when running the automated browser workload in the background.
if (process.argv.includes("--background-browser") && process.platform === "win32")
  os.setPriority(0, os.constants.priority.PRIORITY_BELOW_NORMAL);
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
// Matched startup runs vary only the artist renderer. --stage also tests backstage UI.
const render = stage || process.argv.includes("--render");
const artist = await source.newPage({
  reducedMotion: render ? "no-preference" : "reduce",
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
const pollUrl = `${url("/api/showcase/live")}?`;
const checkMix = process.argv.includes("--mix");
const startupOnly = process.argv.includes("--startup-only");
const musicFirst = process.argv.includes("--music-first");
const lateEntry = process.argv.includes("--late-entry");
assert.ok(!musicFirst || !lateEntry, "Choose one entry sequence");
if (musicFirst)
  assert.ok(
    startupOnly && !stage && !checkMix,
    "Use --music-first with --startup-only without --stage or --mix",
  );
const dropAnswer = process.argv.includes("--drop-answer");
const dropOffer = process.argv.includes("--drop-offer");
const dropRejoin = process.argv.includes("--drop-rejoin");
assert.ok(!dropRejoin || !startupOnly);
assert.ok(!dropOffer || (!dropAnswer && !checkMix));
const offerTimes = [];
let firstOffer;
let sameOffer = false;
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
  window.addEventListener(
    "playing",
    (event) => {
      if (!monitor.musicAt && event.target?.dataset?.playbackEngine === "showcase")
        monitor.musicAt = performance.timeOrigin + performance.now();
    },
    true,
  );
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
  monitor.inputScans = 0;
  const scan = media.enumerateDevices.bind(media);
  media.enumerateDevices = () => {
    monitor.inputScans++;
    return scan();
  };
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
    monitor.lastSignal = performance.now();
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
      if (peak > 0.01) monitor.lastSignal = performance.now();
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
  await page.goto(url(render ? "/venue?worldDiagnostics=1" : "/venue"));
  await button(page, "Skip").click();
  await expect(page.getByTestId("world-hud-status")).toContainText("Connected");
}
async function levels(page, track, voice, masterMuted = false) {
  await expect
    .poll(() =>
      page.evaluate(() =>
        ["showcase", "voice"].map((key) => {
          const el = document.querySelector(`[data-playback-engine="${key}"]`);
          return [Math.round(el.volume * 100), el.muted];
        }),
      ),
    )
    .toEqual([
      [track, masterMuted || !track],
      [voice, masterMuted || !voice],
    ]);
}

async function waitForDucking(page) {
  await page.waitForFunction(
    () => {
      const track = document.querySelector('[data-playback-engine="showcase"]');
      const voice = document.querySelector('[data-playback-engine="voice"]');
      return (
        track &&
        !track.muted &&
        Math.abs(track.volume - 0.35) < 0.001 &&
        voice &&
        !voice.muted &&
        voice.volume === 1
      );
    },
    undefined,
    { polling: 30, timeout: 10000 },
  );
}

async function checkSpeech() {
  // Independent monitor on the received stream, measured against the actual
  // backing element. Wait for a complete quiet period before timing speech.
  const cycles = await fan.evaluate(async () => {
    const track = document.querySelector('[data-playback-engine="showcase"]');
    const voice = document.querySelector('[data-playback-engine="voice"]');
    const stream = voice.srcObject;
    const results = [];
    const began = performance.now();
    let phase = "quiet",
      ready = 0,
      onset = 0,
      attack = 0;
    while (performance.now() - began < 34000) {
      await new Promise((resolve) => setTimeout(resolve, 15));
      const now = performance.now();
      const last = window.soundProbe.lastSignal;
      const volume = track.volume;
      if (
        voice.muted ||
        voice.volume !== 1 ||
        voice.srcObject !== stream ||
        voice.paused ||
        track.paused ||
        track.muted
      )
        throw Error(
          `Audio path interrupted ${JSON.stringify({
            at: Math.round(now - began),
            phase,
            voiceMuted: voice.muted,
            voicePaused: voice.paused,
            voiceVolume: voice.volume,
            replaced: voice.srcObject !== stream,
            state: stream?.getAudioTracks()[0]?.readyState,
            musicPaused: track.paused,
            musicMuted: track.muted,
            musicReady: track.readyState,
            rtc: window.soundProbe.peer?.connectionState,
          })}`,
        );
      if (phase === "quiet" && now - last > 1250 && volume === 1) {
        ready = now;
        phase = "waiting";
      } else if (phase === "waiting") {
        if (last > ready) {
          phase = "speaking";
          onset = last;
        } else if (volume < 0.99) throw Error("Ducked during silence");
      } else if (phase === "speaking" && volume <= 0.351) {
        attack = Math.round(now - onset);
        phase = "release";
      } else if (phase === "release" && volume === 1 && now - last > 350) {
        results.push({ attack, release: Math.round(now - last) });
        if (results.length === 2) return results;
        phase = "quiet";
      }
    }
    throw Error(JSON.stringify({ phase, results, level: track.volume }));
  });
  console.log("Speech ducking ms", JSON.stringify(cycles));
  assert.ok(
    cycles.every(
      ({ attack, release }) =>
        attack > 0 && attack < 650 && release > 350 && release < 1800,
    ),
  );
}
async function checkBackingPause() {
  const voice = fan.locator('[data-playback-engine="voice"]');
  const track = fan.locator(audio);
  await waitForDucking(fan);
  const snapshot = await fan.evaluate(() => {
    const remote = document.querySelector('[data-playback-engine="voice"]');
    window.pauseStream = remote.srcObject;
    return {
      voice: remote.volume,
      track: document.querySelector('[data-playback-engine="showcase"]').volume,
    };
  });
  await button(fan, "Pause backing track").click();
  await expect(track).toHaveJSProperty("paused", true);
  const muted = await voice.evaluate((el) => el.muted);
  console.log("Backing pause", snapshot, { voiceMuted: muted });
  assert.equal(muted, false, "Pausing the song must not mute the artist");
  await expect(voice).toHaveJSProperty("paused", false);
  await expect(
    fan.getByText("Music paused · Voice live", { exact: true }),
  ).toBeVisible();
  const at = await track.evaluate((el) => el.currentTime);
  await fan.waitForFunction(
    (n) => window.soundProbe.events.length > n,
    await fan.evaluate(() => window.soundProbe.events.length),
    { timeout: 5500 },
  );
  assert.equal(await track.evaluate((el) => el.currentTime), at);
  await button(fan, "Mute").click();
  await expect(voice).toHaveJSProperty("muted", true);
  await button(fan, "Unmute").click();
  await expect(voice).toHaveJSProperty("muted", false);
  await expect(track).toHaveJSProperty("paused", true);
  await button(fan, "Resume backing track").click();
  await playing(fan);
  await audible();
  assert.ok(await voice.evaluate((el) => el.srcObject === window.pauseStream));
  await expect
    .poll(async () => await delta(), { timeout: 8000 })
    .toBeLessThanOrEqual(500);
  console.log(
    "PASS new voice pulse while music is paused, master mute, same stream on resume; gap ms",
    await delta(),
  );
}
async function checkPersonalMix() {
  await checkBackingPause();
  const count = artist.getByTestId("mic-connections").locator("strong");
  await expect(count).toHaveText("1");
  await expect(artist.getByTestId("listener-mix")).toHaveCount(0);
  await expect(artist.getByTestId("mic-badge")).toHaveText("1");
  await fan.getByTestId("world-panel-mix").click();
  const panel = fan.getByTestId("listener-mix");
  await expect(panel).toBeVisible();
  assert.ok(await panel.evaluate((el) => el.scrollWidth <= el.clientWidth + 1));
  await expect(fan.getByTestId("mix-reset")).toHaveAttribute("aria-pressed", "true");
  await panel.locator("summary").click();
  const gate = panel.getByLabel("Voice detection"),
    fade = panel.getByLabel("Music fade back");
  await gate.selectOption("soft");
  await fade.selectOption("850");
  await expect(gate).toHaveValue("soft");
  await expect(fade).toHaveValue("850");
  assert.ok(await panel.evaluate((el) => el.scrollWidth <= el.clientWidth + 1));
  await gate.selectOption("normal");
  await fade.selectOption("460");
  await panel.locator("summary").click();
  console.log("PASS listener sensitivity and release controls");
  await fan.getByTestId("mix-voice-only").click();
  await levels(fan, 0, 100);
  await audible();
  await playing(fan);
  await fan.getByTestId("mix-focus").click();
  if (process.argv.includes("--mix-screens")) {
    await panel.screenshot({ path: ".data/mix-mobile.png" });
    await artist
      .getByTestId("world-hud-actions")
      .screenshot({ path: ".data/mix-header.png" });
  }
  await levels(fan, 18, 100);
  await fan.getByTestId("mix-voice").fill("65");
  await levels(fan, 18, 65);
  await fan.getByTestId("mix-track-only").click();
  await levels(fan, 100, 0);
  await fan.getByTestId("world-dock-close").click();
  await button(fan, "Pause backing track").click();
  await levels(fan, 100, 0);
  await button(fan, "Resume backing track").click();
  await playing(fan);
  await levels(fan, 100, 0);
  await expect(count).toHaveText("1");
  await fan.getByTestId("world-panel-schedule").click();
  await expect(fan.getByTestId("mix-voice")).toHaveValue("0");
  await fan.getByTestId("mix-reset").click();
  await waitForDucking(fan);
  await fan.getByTestId("world-dock-close").click();
  await button(fan, "Mute").click();
  await fan.getByTestId("world-panel-mix").click();
  await fan.getByTestId("mix-track").fill("70");
  await levels(fan, 70, 100, true);
  await fan.getByTestId("world-dock-close").click();
  await button(fan, "Unmute").click();
  await levels(fan, 70, 100);
  await audible();
  await expect(artist.locator(audio)).toHaveJSProperty("volume", 1);
  const guest = await receiver.newPage({ viewport: { width: 360, height: 740 } });
  try {
    await guest.addInitScript(instrument, { slow: false, forceRelay: relayOnly });
    await guest.goto(url("/listen"));
    await guest.getByTestId("listen-now").click();
    await playing(guest);
    await expect(count).toHaveText("2", { timeout: 12000 });
    await expect(artist.getByTestId("mic-badge")).toHaveText("2");
    await waitForDucking(guest);
    await button(guest, "Pause backing track").click();
    await expect(guest.locator(audio)).toHaveJSProperty("paused", true);
    await audible(guest);
    await button(guest, "Resume backing track").click();
    await playing(guest);
    await guest.getByTestId("mix-track-only").click();
    await levels(guest, 100, 0);
    await levels(fan, 70, 100);
    await button(guest, "End listening").click();
    await expect(guest.getByTestId("listener-mix")).toHaveCount(0);
    await expect(count).toHaveText("1", { timeout: 10000 });
    await guest.getByTestId("listen-now").click();
    await expect(guest.getByTestId("mix-voice")).toHaveValue("100");
    await playing(guest);
    // Simulate hardware-only volume with a read-only backing track.
    await guest
      .locator(audio)
      .evaluate((el) => Object.defineProperty(el, "volume", { get: () => 1 }));
    await guest.getByTestId("mix-focus").click();
    const switches = guest.getByTestId("listener-mix").getByRole("checkbox");
    await expect(switches).toHaveCount(2);
    await switches.first().uncheck();
    await expect(guest.locator(audio)).toHaveJSProperty("muted", true);
    await switches.first().check();
    await expect(guest.locator(audio)).toHaveJSProperty("muted", false);
    await switches.last().uncheck();
    await levels(guest, 100, 0);
    await switches.last().check();
    await levels(guest, 100, 100);
    await button(guest, "End listening").click();
  } finally {
    await guest.close();
  }
  console.log(
    "PASS local mix, mobile panels, master mute, isolated guest and performer counts",
  );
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
// Two Playwright commands may reach different main threads at different
// times. Match the audio POC's common timestamp and keep the raw gap too.
async function playbackGap() {
  for (let attempt = 1; attempt <= 3; attempt++) {
    const [left, right] = await Promise.all(
      [artist, fan].map((p) =>
        p.locator(audio).evaluate((a) => ({
          positionMs: a.currentTime * 1000,
          atMs: performance.timeOrigin + performance.now(),
          rate: !a.paused && !a.seeking && a.readyState >= 3 ? a.playbackRate : 0,
        })),
      ),
    );
    const rawMs = Math.round(Math.abs(left.positionMs - right.positionMs));
    const skewMs = Math.round(Math.abs(left.atMs - right.atMs));
    // Repeat only an asynchronous sample, never a large playback gap.
    if (skewMs > 50) {
      console.log(
        "Asynchronous playback sample",
        JSON.stringify({ attempt, rawMs, skewMs }),
      );
      continue;
    }
    const common = Math.max(left.atMs, right.atMs);
    const position = (sample) =>
      sample.positionMs + sample.rate * (common - sample.atMs);
    const diff = Math.round(Math.abs(position(left) - position(right)));
    return { diff, rawMs, skewMs };
  }
  assert.fail("Could not sample both players within 50ms");
}
async function delta() {
  return (await playbackGap()).diff;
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
  if (render && process.argv.includes("--settled"))
    await artist.waitForFunction(
      () => window.venueRenderSnapshot?.()?.frames > 30,
      undefined,
      { timeout: 60000 },
    );
  if (render && process.argv.includes("--low")) {
    await artist.getByTestId("world-header-settings").click();
    await artist.getByTestId("world-quality").selectOption("low");
    await artist.getByTestId("world-dock-close").click();
    await artist.waitForFunction(
      () => window.venueRenderSnapshot?.()?.quality === "low",
      undefined,
      { timeout: 45000 },
    );
    console.log("PASS artist 3D low via venue settings");
  }
  const artistClick = Date.now();
  await button(artist, "Join listening").click();
  try {
    await playing(artist);
  } finally {
    if (render)
      console.log(
        "Artist startup",
        JSON.stringify(
          await artist.evaluate((began) => {
            const a = document.querySelector('[data-playback-engine="showcase"]');
            const scene = window.venueRenderSnapshot?.();
            const gl = document
              .querySelector('[data-testid="world-play-canvas"]')
              ?.getContext?.("webgl2");
            const info = gl?.getExtension("WEBGL_debug_renderer_info");
            return {
              musicAt: window.soundProbe.musicAt
                ? Math.round(window.soundProbe.musicAt - began)
                : null,
              ready: a?.readyState,
              paused: a?.paused,
              mediaError: a?.error?.code,
              frames: scene?.frames,
              startup: scene?.startup,
              software: info
                ? /swiftshader|llvmpipe|basic render/i.test(
                    gl.getParameter(info.UNMASKED_RENDERER_WEBGL),
                  )
                : undefined,
              stalls: window.stalls
                .filter(([t, d]) => t + d > began - 500)
                .map(([t, d]) => [Math.round(t - began), d])
                .slice(-10),
            };
          }, artistClick),
        ),
      );
  }
  if (stage) {
    await artist.getByTestId("world-header-settings").click();
    await artist.getByTestId("open-mic-check").click();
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
    await expect
      .poll(() => check.locator("select").nth(1).locator("option").count())
      .toBeGreaterThan(1);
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
      await artist.getByTestId("open-mic-check").click();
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
  let dropStart = process.argv.includes("--drop-start");
  async function startBroadcast() {
    const starts = [];
    const endpoint = "**/api/showcase/live";
    const intercept = async (route) => {
      const request = route.request();
      if (
        request.method() === "POST" &&
        request.postDataJSON().type === "performer-ready"
      ) {
        starts.push(request.postData());
        if (starts.length === 1) return route.abort("connectionreset");
      }
      return route.fallback();
    };
    if (dropStart) await artist.route(endpoint, intercept);
    await button(artist, "Start microphone").click();
    await artist
      .getByText("Your microphone is live for connected audience members.")
      .waitFor();
    if (dropStart) {
      await artist.unroute(endpoint, intercept);
      assert.equal(starts.length, 2);
      assert.equal(starts[0], starts[1]);
      dropStart = false;
      console.log("PASS lost performer-ready recovered with one retry");
    }
  }
  if (!musicFirst) await startBroadcast();
  if (checkMix) {
    const signal = (name) =>
      artist.evaluate(
        (eventName) =>
          window.soundProbe.stream
            .getAudioTracks()[0]
            .dispatchEvent(new Event(eventName)),
        name,
      );
    await signal("mute");
    await expect(artist.getByTestId("mic-input-status")).toContainText(
      "input interrupted",
    );
    await signal("unmute");
    await expect(artist.getByTestId("mic-input-status")).toContainText("is live");
    console.log("PASS simulated input interruption and recovery");
  }
  if (stage) {
    await artist.waitForFunction(
      () => window.venueRenderSnapshot?.()?.headliner?.singing,
    );
    await artist.waitForFunction(() => window.venueRenderSnapshot().artistFocus > 0.4);
    console.log("PASS live artist focus light");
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
  // The server retains signaling messages for 30 seconds. Do not mock or
  // alter its clock: a real late arrival must work without performer-ready.
  if (lateEntry) await pause(31_000);
  const enterAt = performance.now();
  let negotiating = false;
  let earlySignals = 0;
  fan.on("request", (r) => {
    if (!negotiating && r.method() === "POST" && r.url() === url("/api/showcase/live"))
      earlySignals++;
  });
  // Preserve entryMs/totalMs for earlier runs, but separate fixture signup
  // from the time a returning listener spends opening the venue.
  if (!stage) await provision(fan, "Mobile probe");
  const venueStart = performance.now();
  const firstPoll = lateEntry
    ? fan.waitForResponse(
        (r) => r.ok() && r.request().method() === "GET" && r.url().startsWith(pollUrl),
      )
    : undefined;
  await join(fan);
  const venueReady = performance.now();
  if (firstPoll) {
    const batch = await (await firstPoll).json();
    assert.ok(!batch.messages.some((m) => m.type === "performer-ready"));
    console.log("PASS late arrival without a readiness marker");
  }
  assert.equal(earlySignals, 0);
  assert.ok(
    await fan.evaluate(
      () =>
        !window.soundProbe.peer &&
        !window.soundProbe.stream &&
        !window.voiceTrace.some(([name]) => name === "construct"),
    ),
    "No WebRTC startup or capture before listening",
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
  if (dropOffer)
    await artist.route("**/api/showcase/live", (route) => {
      if (
        !dropped &&
        route.request().method() === "POST" &&
        route.request().postDataJSON().type === "offer"
      ) {
        dropped = true;
        return route.abort("connectionreset");
      }
      return route.continue();
    });
  artist.on("request", (request) => {
    if (
      request.method() === "POST" &&
      request.url() === url("/api/showcase/live") &&
      request.postDataJSON().type === "offer"
    ) {
      offers++;
      if (dropOffer) {
        offerTimes.push(performance.now());
        if (offers === 1) firstOffer = request.postData();
        if (offers === 2) sameOffer = request.postData() === firstOffer;
      }
    }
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
  console.log("voice-timing listen", Math.round(browserStart));
  await button(fan, "Join listening").click();
  await playing(fan);
  const joinMs = Math.round(performance.now() - start);
  let lateMicStart;
  if (musicFirst) {
    // Exercise a real music-only show through multiple signaling polls.
    for (let i = 0; i < 2; i++)
      await fan.waitForResponse(
        (r) =>
          r.ok() &&
          r.request().method() === "GET" &&
          r.url().startsWith(pollUrl) &&
          new URL(r.url()).searchParams.has("connectionId"),
      );
    const idle = await fan.evaluate(() => ({
      peers: window.voiceTrace.filter(([name]) => name === "construct").length,
      scans: window.soundProbe.inputScans,
      largestTaskMs: Math.max(0, ...window.stalls.map(([, ms]) => ms)),
      capture: !!window.soundProbe.stream,
    }));
    console.log(
      "Music-only entry",
      JSON.stringify({
        ...idle,
        venueToMusicMs: Math.round(start - venueStart) + joinMs,
      }),
    );
    assert.equal(idle.capture, false);
    assert.equal(idle.peers, 0, "Music-only entry should not start WebRTC");
    assert.equal(idle.scans, 0, "Listening should not enumerate input devices");
    lateMicStart = performance.now();
    await startBroadcast();
  }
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
  const lateMicMs =
    lateMicStart === undefined
      ? undefined
      : Math.round(performance.now() - lateMicStart);
  const startup = await fan.evaluate((startAt) => {
    const trace = window.voiceTrace;
    const first = (name) => trace.find(([label]) => label === name)?.[1];
    return {
      scans: window.soundProbe.inputScans,
      peers: trace.filter(([label]) => label === "construct").length,
      constructorMs: first("constructed") - first("construct"),
      musicStartedMs: Math.round(window.soundProbe.musicAt - startAt),
      largestTaskMs: Math.max(0, ...window.stalls.map(([, ms]) => ms)),
    };
  }, browserStart);
  console.log("Receiver startup", JSON.stringify({ ...startup, lateMicMs }));
  assert.equal(startup.scans, 0, "Receiving voice should not enumerate input devices");
  if (musicFirst)
    assert.equal(startup.peers, 1, "Reuse the first peer when voice starts");
  if (render)
    await artist.waitForFunction(() => window.venueRenderSnapshot?.()?.frames > 0);
  await verifyPath();
  if (speech) await checkSpeech();
  if (checkMix) await checkPersonalMix();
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
  if (process.argv.includes("--meter")) {
    await expect(sample.getByTestId("voice-throughput")).toHaveText(/[1-9]\d* kbps/, {
      timeout: 8500,
    });
  }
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
      fixtureSetupMs: Math.round(venueStart - enterAt),
      venueReadyMs: Math.round(venueReady - venueStart),
      venueToVoiceMs: Math.round(start - venueStart) + micMs,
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
  if (dropOffer) {
    const retryMs = Math.round(offerTimes[1] - offerTimes[0]);
    console.log(
      "Offer recovery",
      JSON.stringify({ retryMs, sameOffer, offers, answers, micMs }),
    );
    assert.ok(dropped && sameOffer && retryMs < 1500, "Retry the same offer promptly");
    assert.equal(offers, 2);
    assert.equal(answers, 1);
  }
  if (dropAnswer) {
    assert.ok(dropped);
    assert.equal(offers, 1, "Keep the original peer after one missing answer");
    assert.equal(answers, 2, "Retry one unconfirmed answer exactly once");
    assert.ok(micMs <= 5000, "Slow recovery of a missing answer");
  } else if (slowPeer)
    assert.equal(offers, 1, "Do not replace the offer during negotiation");
  if (!speech) await measure();
  assert.equal(errors.length, 0);
  if (process.argv.includes("--listeners")) {
    const n = Number(process.argv[process.argv.indexOf("--listeners") + 1]);
    assert.ok(startupOnly && n >= 2 && n <= 10 && Number.isInteger(n));
    assert.equal(base.hostname, "127.0.0.1");
    const guests = [fan],
      latencies = [];
    try {
      for (let i = 1; i < n; i++) {
        const page = await receiver.newPage({
          viewport: { width: 390, height: 740 },
          reducedMotion: "reduce",
        });
        guests.push(page);
        page.on("pageerror", (e) => errors.push(e.message.slice(0, 80)));
        await page.addInitScript(instrument, { slow: false, forceRelay: false });
        await page.goto(url("/listen"));
        const play = page.getByTestId("listen-now");
        await play.waitFor({ timeout: 12000 });
        const start = performance.now();
        await play.click();
        await playing(page);
        await audible(page);
        latencies.push(Math.round(performance.now() - start));
      }
      const listeners = artist.getByTestId("mic-connections").locator("strong");
      await expect(listeners).toHaveText(String(n), { timeout: 12000 });
      const measureGroup = () =>
        Promise.all(
          guests.map((p) =>
            p.evaluate(async () => {
              const stats = await window.soundProbe.peer.getStats();
              const audio = Array.from(stats.values()).find(
                (s) => s.kind === "audio" && s.type === "inbound-rtp",
              );
              return {
                packets: audio?.packetsReceived ?? 0,
                bytes: audio?.bytesReceived ?? 0,
                at: audio?.timestamp ?? 0,
              };
            }),
          ),
        );
      const before = await measureGroup();
      await pause(6000);
      const after = await measureGroup();
      const pos = await Promise.all(
        [artist, ...guests].map((p) => p.locator(audio).evaluate((a) => a.currentTime)),
      );
      const gap = Math.round((Math.max(...pos) - Math.min(...pos)) * 1000);
      const payloadKbps = after.map((s, i) =>
        Math.round((8 * (s.bytes - before[i].bytes)) / (s.at - before[i].at)),
      );
      console.log(
        "AUDIENCE",
        JSON.stringify({ listeners: n, latencies, gap, payloadKbps, errors }),
      );
      assert.ok(
        after.every((s, i) => s.packets > before[i].packets) &&
          payloadKbps.every((v) => Number.isFinite(v) && v > 0),
      );
      assert.ok(gap <= 500 && errors.length === 0);
    } finally {
      await Promise.all(guests.slice(1).map((p) => p.close()));
    }
  }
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
  if (checkMix && startupOnly) {
    await fan.getByTestId("world-panel-mix").click();
    await fan.getByTestId("mix-reset").click();
    await waitForDucking(fan);
    await fan.getByTestId("world-dock-close").click();
    await artist.getByTestId("stop-live-mic").click();
    await levels(fan, 100, 100);
    await expect(fan.locator('[data-playback-engine="voice"]')).toHaveJSProperty(
      "srcObject",
      null,
    );
    await playing(fan);
    console.log("PASS original music volume restored when the artist stops the mic");
  }
  if (!startupOnly) {
    const network = await fan.context().newCDPSession(fan);
    await network.send("Network.enable");
    let lose = "";
    const losses = [];
    if (dropRejoin) {
      for (const page of [fan, artist])
        await page.route("**/api/showcase/live", async (route) => {
          if (!lose || route.request().method() !== "POST") return route.continue();
          const message = route.request().postDataJSON();
          const resume = lose === "resume" || lose === "duplicate";
          if (message.type !== (resume ? "listener-ready" : lose))
            return route.continue();
          if (resume && !message.resumeId) errors.push("Missing resume ID");
          const kind = lose;
          losses.push(kind);
          lose = "";
          if (kind === "duplicate") {
            const first = await route.fetch();
            const repeat = await route.fetch();
            if (
              first.status() !== 201 ||
              repeat.status() !== 201 ||
              (await first.json()).sequence !== (await repeat.json()).sequence
            )
              errors.push("Duplicate resume created another sequence");
            return route.fulfill({ response: repeat });
          }
          return route.abort("connectionreset");
        });
    }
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
      if (dropRejoin) lose = ["resume", "duplicate", "offer", "answer"][i] ?? "";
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
      if (checkMix) await levels(fan, 70, 100);
      await pause(600);
      const { diff, rawMs, skewMs } = await playbackGap();
      const setupMs = await fan.evaluate(() => {
        const recent = (label) =>
          window.voiceTrace.findLast(([key]) => key === label)?.[1] ?? 0;
        return recent("constructed") - recent("construct");
      });
      if (voice > 3500) {
        const diagnostics = await fan.evaluate(
          (elapsed) => {
            const since = performance.timeOrigin + performance.now() - elapsed;
            return {
              stalls: window.stalls
                .filter(([s, d]) => s + d >= since)
                .map(([s, d]) => [Math.round(s - since), d])
                .slice(-8),
              peer: window.voiceTrace
                .filter(([, at]) => at >= since)
                .map(([label, at]) => [label, Math.round(at - since)])
                .slice(-16),
            };
          },
          Math.round(performance.now() - t),
        );
        console.log("Slow receiver", i + 1, JSON.stringify(diagnostics));
      }
      const row = {
        round: i + 1,
        music,
        voice,
        diff,
        rawMs,
        skewMs,
        onlineMs,
        setupMs,
      };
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
    if (checkMix) {
      await levels(fan, 70, 100);
      await expect(artist.getByTestId("mic-connections").locator("strong")).toHaveText(
        "1",
      );
    }
    await artist.getByTestId("stop-live-mic").click();
    if (checkMix) await expect(artist.getByTestId("mic-connections")).toHaveCount(0);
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
    assert.ok(samples.every((s) => s.music <= 5000 && s.rawMs <= 500 && s.diff <= 500));
    if (dropRejoin) {
      assert.deepEqual(losses, ["resume", "duplicate", "offer", "answer"]);
      console.log("PASS rejoin signal faults", losses.join(" "));
    }
    assert.ok(joinMs <= 5000);
    assert.ok(
      samples.every((s) => s.voice <= 5000),
      "Slow voice recovery",
    );
  }
} finally {
  await Promise.all([source.close(), receiver.close()]);
}
