import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { writeFile } from "node:fs/promises";
import { chromium, request } from "playwright";
import {
  browserTestBase,
  fixtureWav,
  requireIsolatedShowcaseOrigin,
} from "./showcase-browser-fixture.mjs";

const base = browserTestBase(process.argv[2]);
requireIsolatedShowcaseOrigin(base);
assert.ok(["localhost", "127.0.0.1"].includes(base.hostname));
const participants = Number(process.argv[3] ?? 22);
const durationSeconds = Number(process.argv[4] ?? 0);
assert.ok(Number.isInteger(participants) && participants >= 2 && participants <= 30);
assert.ok(
  Number.isInteger(durationSeconds) && durationSeconds >= 0 && durationSeconds <= 600,
);
const live = process.argv.includes("--live");
const quality = process.argv.includes("--auto") ? "auto" : "balanced";
const danceCheck = process.argv.includes("--dance");
if (danceCheck) assert.ok(!live && participants === 30);
async function danceCrowd() {
  // One real WebGL viewport, N-1 authenticated room clients. Keep the other
  // clients alive while sampling a fixed camera with rendering diagnostics.
  const local = clients[0];
  browser = await chromium.launch({ channel: "chrome" });
  const page = await browser.newPage({
    storageState: await local.api.storageState(),
    viewport: { width: 1280, height: 720 },
    reducedMotion: "no-preference",
  });
  page.on("pageerror", (e) => errors.push(e.message));
  page.on("crash", () => errors.push("crash"));
  await page.goto(new URL("/venue?worldDiagnostics=1", base).href);
  const skip = page.getByRole("button", { name: "Skip", exact: true });
  await skip.click();
  await page.waitForFunction(
    () => {
      const s = window.venueRenderSnapshot?.();
      return (
        s?.player?.id &&
        s.frames > 12 &&
        document
          .querySelector("[data-world-connection]")
          ?.getAttribute("data-world-connection") === "connected"
      );
    },
    undefined,
    { timeout: 45000 },
  );
  await page.getByTestId("world-header-settings").click();
  await page.getByTestId("world-quality").selectOption(quality);
  // Wait for the server echo before admitting the other dancers. Closing
  // settings and sending a key in the same frame can precede input restoration.
  await page.getByTestId("world-dock-close").click();
  await page.getByTestId("world-panel-dance").click();
  const jump = page.getByTestId("world-dance-8");
  await jump.click();
  try {
    await page.waitForFunction(() => {
      const s = window.venueRenderSnapshot();
      return (
        s.player.dancing &&
        s.actors.some((a) => a.id === s.player.id && a.target.dance === 8)
      );
    });
  } catch (error) {
    console.log(
      "Initial pose",
      await page.evaluate(() => {
        const s = window.venueRenderSnapshot();
        return {
          frames: s.frames,
          clip: s.player.clip,
          chosen: s.player.dance,
          dancing: s.player.dancing,
          echo: s.actors.find((a) => a.id === s.player.id)?.target.dance,
          queue: s.combo,
          quality: s.quality,
          active: !!s.player.id,
        };
      }),
      errors,
    );
    throw error;
  }
  await page.getByTestId("world-dock-close").click();
  await page.evaluate(() => {
    window.gaps = [];
    window.blocks = [];
    let prev = 0;
    function record(t) {
      if (prev) window.gaps.push(t - prev);
      prev = t;
      requestAnimationFrame(record);
    }
    requestAnimationFrame(record);
    new PerformanceObserver((events) => {
      for (const e of events.getEntries()) window.blocks.push(Math.round(e.duration));
    }).observe({ type: "longtask" });
  });
  async function stats(phase) {
    const timing = await page.evaluate(() => {
      const a = window.gaps.splice(0).sort((x, y) => x - y);
      const quant = (n) => Math.round(a[Math.floor(n * (a.length - 1))] || 0);
      return {
        raf: a.length,
        p95: quant(0.95),
        p99: quant(0.99),
        worst: quant(1),
        over100: a.filter((x) => x > 100).length,
        long: window.blocks
          .splice(0)
          .sort((x, y) => y - x)
          .slice(0, 4),
      };
    });
    console.log("Frame", phase, JSON.stringify(timing));
  }
  const peers = [];
  for (const size of [10, 20, 30]) {
    while (peers.length < size - 1) {
      const c = clients[peers.length + 1];
      const { x, y } = self(await send(c, { type: "join" }));
      peers.push({ c, x, y });
    }
    const update = async () =>
      Promise.all(
        peers.map(({ c, x, y }, i) =>
          send(c, {
            type: "sync",
            pose: {
              x: x + ((i % 6) - 2.5) * 0.76,
              y: y + 0.8 + Math.floor(i / 6) * 0.88,
              heading: 0,
              clip: "Idle",
              dance: (i % 9) + 1,
            },
          }),
        ),
      );
    for (let wave = 0; wave < 8; wave++) {
      await update();
      await page.waitForTimeout(240);
    }
    const sample = () =>
      page.evaluate(() => {
        const s = window.venueRenderSnapshot();
        return {
          time: performance.now(),
          frames: s.frames,
          total: s.actors.length,
          near: s.actors.filter((a) => a.tier === "near" && a.dancing).length,
          inView: s.actors.filter((a) => a.tier !== "outside").length,
          selected: s.actors.filter((a) => a.target.dance > 0).length,
          quality: s.quality,
          effectBudget: s.effectBudget,
          crowdWarmupMs: Math.round(s.startup?.crowdWarmupMs ?? 0),
          firstFrameMs: Math.round(s.startup?.firstFramePreparedMs ?? 0),
          draws: s.drawCalls,
          heap: Math.round(performance.memory.usedJSHeapSize / 1048576),
        };
      });
    await stats(`entry-${size}`);
    const fps = [];
    let last = await sample();
    for (let n = 0; n < 12; n++) {
      const replies = await update();
      await page.waitForTimeout(920);
      const next = await sample();
      if (next.total !== size) {
        console.log("Roster mismatch", {
          expected: size,
          actors: next.total,
          elapsedMs: Math.round(next.time - last.time),
          frames: next.frames - last.frames,
          activeClients: replies.filter((r) => r.active).length,
          serverCounts: replies.map((r) => r.guests.length),
          maxRequestMs: Math.round(Math.max(...times.slice(-peers.length))),
          errors,
        });
      }
      assert.equal(next.total, size);
      if (next.selected !== size)
        console.log(
          "Unconfirmed",
          await page.evaluate(() => {
            const s = window.venueRenderSnapshot();
            return s.actors
              .filter((a) => !(a.target.dance > 0))
              .map((a) => ({
                local: a.id === s.player.id,
                clip: a.clip,
                dancing: a.dancing,
                tier: a.tier,
              }));
          }),
        );
      assert.equal(next.selected, size);
      assert.equal(next.quality, quality);
      fps.push(
        Math.round((10000 * (next.frames - last.frames)) / (next.time - last.time)) /
          10,
      );
      last = next;
    }
    await stats(`steady-${size}`);
    fps.sort((a, b) => a - b);
    console.log(
      JSON.stringify({
        browser: browser.version(),
        ...last,
        fps,
        median: (fps[5] + fps[6]) / 2,
        errors,
      }),
    );
    assert.ok(fps[0] > 0 && last.near > 0 && !errors.length);
  }
}
if (live)
  assert.ok(participants >= 4 && durationSeconds >= 10 && durationSeconds <= 480);
let browser;
const pages = [],
  deltas = [],
  errors = [];
async function openStage() {
  const pair = clients.splice(-2);
  try {
    const { api } = pair[0];
    const upload = await api.post("/api/tracks", {
      multipart: {
        title: "Load check",
        rightsConfirmed: "true",
        contentType: "human",
        file: {
          name: "live.wav",
          mimeType: "audio/wav",
          buffer: fixtureWav(durationSeconds + 100),
        },
      },
    });
    assert.equal(upload.status(), 201);
    const queued = await api.post("/api/showcase/queue", {
      data: { trackPublicId: (await upload.json()).publicId },
    });
    assert.equal(queued.status(), 201);
    browser = await chromium.launch({ channel: "chrome" });
    await Promise.all(
      pair.map(async (c, index) => {
        const page = await browser.newPage({
          storageState: await c.api.storageState(),
          reducedMotion:
            process.argv.includes("--circle") && index === 1
              ? "no-preference"
              : "reduce",
          viewport: { width: 960, height: 540 },
        });
        pages[index] = page;
        page.on("request", (request) => {
          const path = new URL(request.url()).pathname.replace(
            /[a-f\d]{8}(?:-[a-f\d]{4}){3}-[a-f\d]{12}/gi,
            ":id",
          );
          if (path.startsWith("/api/")) calls.set(path, (calls.get(path) ?? 0) + 1);
        });
        page.on("pageerror", (e) => errors.push(e.message));
        page.on("response", (r) => {
          if (r.status() >= 500) errors.push(r.status());
        });
        await page.goto(new URL("/venue", base).href);
        await page.getByRole("button", { name: "Skip", exact: true }).click();
        await page.getByRole("button", { name: "Join listening", exact: true }).click();
        await page.waitForFunction(
          () =>
            document
              .querySelector('[data-testid="world-hud-status"]')
              ?.textContent.includes("Connected") &&
            document.querySelector('[data-playback-engine="showcase"]')?.currentTime >
              0,
        );
      }),
    );
  } finally {
    await Promise.all(pair.map((c) => c.api.dispose()));
  }
}
async function sample() {
  const positions = await Promise.all(
    pages.map((p) =>
      p.evaluate(() => {
        const audio = document.querySelector('[data-playback-engine="showcase"]');
        return {
          position: audio.currentTime,
          playing: !audio.paused,
          source: audio.currentSrc,
          connected: document
            .querySelector('[data-testid="world-hud-status"]')
            ?.textContent.includes("Connected"),
        };
      }),
    ),
  );
  assert.ok(
    positions.every(
      (p) => p.playing && p.connected && p.source && p.source === positions[0].source,
    ),
  );
  deltas.push(
    Math.round(Math.abs(positions[0].position - positions[1].position) * 1000),
  );
}
const calls = new Map();
let bytes = 0;
const clients = [],
  times = [];
const style = { tone: 5, outfit: 7, hair: 1, cut: 3, shape: 0 };
const self = (s) => s.guests.find((g) => g.id === s.selfId);
async function send(c, data, status = 200) {
  const t = performance.now();
  const r = await c.api.post("/api/venue/world", {
    data: { connectionId: c.id, ...data },
  });
  assert.equal(r.status(), status);
  const body = await r.body();
  const snapshot = JSON.parse(body.toString("utf8"));
  if (status === 200 && data.pose) {
    bytes += body.length;
    times.push(performance.now() - t);
  }
  await r.dispose();
  return snapshot;
}
try {
  for (let i = 0; i < participants; i++) {
    if (i && i % 3 === 0) await new Promise((resolve) => setTimeout(resolve, 11000));
    const api = await request.newContext({
      baseURL: base.href,
      extraHTTPHeaders: { Origin: base.origin, Referer: base.href },
    });
    clients.push({ api, id: randomUUID() });
    const r = await api.post("/api/auth/sign-up/email", {
      data: {
        email: `${randomUUID()}@example.test`,
        password: `LocalOnly!${randomUUID()}`,
        name: `Guest ${i}`,
      },
    });
    assert.ok(r.ok(), `signup ${r.status()}`);
  }
  if (danceCheck) {
    await danceCrowd();
  } else {
    if (live) await openStage();
    const joining = performance.now();
    const joined = await Promise.all(clients.map((c) => send(c, { type: "join" })));
    const joinWaveMs = Math.round(performance.now() - joining);
    console.log("Concurrent join ms", joinWaveMs);
    assert.equal(new Set(joined.map((s) => s.selfId)).size, clients.length);
    const ovation = process.argv.includes("--ovation");
    if (ovation)
      assert.ok(live && clients.length >= 3 && joined[0].crowd?.performanceId);
    const setId = joined[0].crowd?.performanceId;
    for (let wave = 0; wave < 5; wave++) {
      const all = await Promise.all(
        clients.map((c, i) => {
          const { x, y } = self(joined[i]);
          return send(c, {
            type: "sync",
            ...(ovation && i < 3 && wave === 0 ? { cheerFor: setId } : {}),
            ...(ovation && i < 3 && wave === 3 ? { encoreFor: setId } : {}),
            pose: { x, y, heading: wave / 4, clip: "Idle", dance: wave + 1 },
          });
        }),
      );
      if (ovation && (wave === 0 || wave === 3)) {
        const kind = wave === 0 ? "cheer" : "encore";
        assert.ok(all.some((s) => s.crowd?.ovation?.kind === kind));
        const other = await send(clients.at(-1), { type: "sync" });
        assert.equal(other.crowd?.ovation?.kind, kind);
        console.log("PASS distinct crowd cue observed by peer", kind);
      }
      for (const s of all) {
        assert.ok(s.active);
        assert.equal(s.guests.length, participants);
        assert.equal(self(s).dance, wave + 1);
        assert.doesNotMatch(JSON.stringify(s), /userId|email|connectionId|@example/i);
      }
    }
    if (process.argv.includes("--circle")) {
      const room = pages[1];
      await room.bringToFront();
      await room.locator('[data-venue-mode="3d"]').waitFor({ timeout: 4500 });
      await room.getByTestId("dance-circle").waitFor({ timeout: 12000 });
      await room.getByTestId("world-panel-dance").click({ timeout: 2500 });
      // The group moves five times while the browser is loading. Join the final cue.
      const button = room
        .getByTestId("join-dance-circle")
        .filter({ hasText: "Running Man" });
      await button.click({ timeout: 5000 });
      await room.waitForFunction(
        () =>
          document
            .querySelector('[data-testid="world-dance-5"]')
            ?.getAttribute("aria-pressed") === "true",
        null,
        { timeout: 4500 },
      );
      await room.getByTestId("world-dock-close").click({ timeout: 2500 });
      console.log("PASS audience joined group dance 5");
    }
    const until = performance.now() + durationSeconds * 1000;
    let rounds = 0,
      roomReads = 0,
      chatReads = 0;
    while (performance.now() < until) {
      const start = performance.now();
      const snapshots = await Promise.all(
        clients.map(async (c, i) => {
          const { x, y } = self(joined[i]);
          const state = await send(c, {
            type: "sync",
            pose: {
              x,
              y,
              clip: "Idle",
              heading: (rounds % 5) / 4,
              dance: (i + rounds) % 6,
            },
          });
          if ((rounds + i) % 3 === 0) {
            const session = await c.api.get("/api/showcase/session");
            assert.equal(session.status(), 200);
            await session.dispose();
            roomReads++;
          }
          if ((rounds + i) % 5 === 0) {
            const chat = await c.api.get("/api/venue/world/chat", {
              headers: { "x-world-connection-id": c.id },
            });
            assert.equal(chat.status(), 200);
            await chat.dispose();
            chatReads++;
          }
          return state;
        }),
      );
      for (const state of snapshots) {
        assert.ok(state.active);
        assert.equal(state.guests.length, participants);
      }
      if (live && rounds % 5 === 0) await sample();
      rounds++;
      await new Promise((resolve) =>
        setTimeout(resolve, Math.max(0, 340 - (performance.now() - start))),
      );
    }
    const [a, b] = clients;
    await send(a, { type: "sync", style: { ...style, tone: 10 } }, 400);
    await send(a, { type: "sync", style });
    assert.equal(
      (
        await send(a, {
          type: "sync",
          connectionId: b.id,
          style: { ...style, hair: 3 },
        })
      ).active,
      false,
    );
    await send(a, { type: "leave" });
    assert.equal((await send(b, { type: "sync" })).guests.length, participants - 1);
    a.id = randomUUID();
    const restored = await send(a, { type: "join" });
    assert.deepEqual(self(restored).style, style);
    assert.equal(restored.selfId, joined[0].selfId);
    assert.equal(restored.guests.length, participants);
    times.sort((x, y) => x - y);
    const p95 = times[Math.ceil(times.length * 0.95) - 1];
    const proof = JSON.stringify({
      slowSyncCount: times.filter((ms) => ms > 500).length,
      syncPayloadMB: Math.round(bytes / 10000) / 100,
      warnings: [
        ...(p95 > 340 ? ["p95 above movement cycle"] : []),
        ...(joinWaveMs > 5000 ? ["slow joins"] : []),
      ],
      sessions: participants,
      browserSessions: pages.length,
      samples: deltas.length,
      maxPlaybackGapMs: deltas.length ? Math.max(...deltas) : null,
      errors,
      durationSeconds,
      browserApiRequests: Object.fromEntries(calls),
      joinWaveMs,
      avgPoseResponseBytes: Math.round(bytes / Math.max(1, times.length)),
      rounds,
      roomReads,
      chatReads,
      sync: times.length,
      ms: [0.5, 0.95, 1].map((p) => Math.round(times[Math.ceil(times.length * p) - 1])),
      restored: true,
    });
    console.log(proof);
    if (live)
      assert.ok(deltas.length > 0 && Math.max(...deltas) <= 500 && errors.length === 0);
    if (process.env.KC_WORLD_LOAD_REPORT)
      await writeFile(process.env.KC_WORLD_LOAD_REPORT, proof, { flag: "wx" });
  }
} finally {
  await browser?.close();
  await Promise.all(clients.map((c) => c.api.dispose()));
}
