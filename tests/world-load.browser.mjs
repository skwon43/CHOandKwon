import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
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
      pair.map(async (c) => {
        const page = await browser.newPage({
          storageState: await c.api.storageState(),
          reducedMotion: "reduce",
          viewport: { width: 960, height: 540 },
        });
        pages.push(page);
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
  const snapshot = await r.json();
  if (status === 200 && data.pose) times.push(performance.now() - t);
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
  if (live) await openStage();
  const joined = await Promise.all(clients.map((c) => send(c, { type: "join" })));
  assert.equal(new Set(joined.map((s) => s.selfId)).size, clients.length);
  for (let wave = 0; wave < 5; wave++) {
    const all = await Promise.all(
      clients.map((c, i) => {
        const { x, y } = self(joined[i]);
        return send(c, {
          type: "sync",
          pose: { x, y, heading: wave / 4, clip: "Idle", dance: wave + 1 },
        });
      }),
    );
    for (const s of all) {
      assert.ok(s.active);
      assert.equal(s.guests.length, participants);
      assert.equal(self(s).dance, wave + 1);
      assert.doesNotMatch(JSON.stringify(s), /userId|email|connectionId|@example/i);
    }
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
    (await send(a, { type: "sync", connectionId: b.id, style: { ...style, hair: 3 } }))
      .active,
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
  console.log(
    JSON.stringify({
      sessions: participants,
      browserSessions: pages.length,
      samples: deltas.length,
      maxPlaybackGapMs: deltas.length ? Math.max(...deltas) : null,
      errors,
      durationSeconds,
      rounds,
      roomReads,
      chatReads,
      sync: times.length,
      ms: [0.5, 0.95, 1].map((p) => Math.round(times[Math.ceil(times.length * p) - 1])),
      restored: true,
    }),
  );
  if (live)
    assert.ok(deltas.length > 0 && Math.max(...deltas) <= 500 && errors.length === 0);
} finally {
  await browser?.close();
  await Promise.all(clients.map((c) => c.api.dispose()));
}
