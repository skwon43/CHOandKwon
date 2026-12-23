import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { request } from "playwright";
import {
  browserTestBase,
  requireIsolatedShowcaseOrigin,
} from "./showcase-browser-fixture.mjs";

const base = browserTestBase(process.argv[2]);
requireIsolatedShowcaseOrigin(base);
assert.ok(["localhost", "127.0.0.1"].includes(base.hostname));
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
  for (let i = 0; i < 22; i++) {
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
      assert.equal(s.guests.length, clients.length);
      assert.equal(self(s).dance, wave + 1);
      assert.doesNotMatch(JSON.stringify(s), /userId|email|connectionId|@example/i);
    }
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
  assert.equal((await send(b, { type: "sync" })).guests.length, 21);
  a.id = randomUUID();
  const restored = await send(a, { type: "join" });
  assert.deepEqual(self(restored).style, style);
  assert.equal(restored.selfId, joined[0].selfId);
  assert.equal(restored.guests.length, 22);
  times.sort((x, y) => x - y);
  console.log(
    JSON.stringify({
      sessions: clients.length,
      sync: times.length,
      ms: [0.5, 0.95, 1].map((p) => Math.round(times[Math.ceil(times.length * p) - 1])),
      restored: true,
    }),
  );
} finally {
  await Promise.all(clients.map((c) => c.api.dispose()));
}
