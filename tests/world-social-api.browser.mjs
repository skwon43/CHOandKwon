import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { mkdir, writeFile } from "node:fs/promises";
import { dirname } from "node:path";
import { request } from "playwright";
import {
  browserTestBase,
  requireIsolatedShowcaseOrigin,
} from "./showcase-browser-fixture.mjs";

const origin = browserTestBase(process.argv[2]);
requireIsolatedShowcaseOrigin(origin);
const output = process.env.KC_WORLD_SOCIAL_API_EVIDENCE;
const world = "/api/venue/world";
const social = `${world}/social`;
const direct = `${social}/messages`;
const report = `${world}/reports`;
const operators = "/api/showcase/venue-reports";
const connectionHeader = "x-world-connection-id";
const clients = [];
const evidence = { status: "FAIL", authenticatedAccounts: 3, checks: [] };

async function expectStatus(response, expected, label) {
  assert.equal(response.status(), expected, label ?? response.url());
  return response;
}

async function join(account, type = "join") {
  const result = await account.api.post(world, {
    data: { type, connectionId: account.connection },
  });
  await expectStatus(result, 200);
  const state = await result.json();
  if (type === "join") assert.equal(state.active, true);
  return state;
}

async function account(name) {
  const api = await request.newContext({
    baseURL: origin.origin,
    timeout: 90_000,
    extraHTTPHeaders: { Origin: origin.origin, "Sec-Fetch-Site": "same-origin" },
  });
  clients.push(api);
  const token = randomUUID();
  await expectStatus(
    await api.post("/api/auth/sign-up/email", {
      data: { name, email: `${token}@example.test`, password: `LocalSocial!${token}` },
    }),
    200,
  );
  const identity = await expectStatus(await api.get("/api/venue/identity"), 200);
  const profile = await identity.json();
  assert.equal(profile.mode, "local");
  assert.equal(profile.identity.displayName, name);
  return { api, id: profile.identity.publicId, connection: randomUUID() };
}

function change(from, to, action) {
  return from.api.post(social, { data: { action, peerId: to.id } });
}

async function relation(from, to) {
  const result = await expectStatus(
    await from.api.get(social, { params: { peer: to.id } }),
    200,
  );
  return (await result.json()).relation;
}

async function list(from, endpoint = social, params) {
  return (await expectStatus(await from.api.get(endpoint, { params }), 200)).json();
}

function send(from, to, text, clientId = randomUUID()) {
  return from.api.post(direct, {
    data: { action: "send", peerId: to.id, clientId, text },
  });
}

const headers = (who) => ({ [connectionHeader]: who.connection });

try {
  const first = await account("Social API One");
  const second = await account("Social API Two");
  const stranger = await account("Social API Three");
  await Promise.all([join(first), join(second), join(stranger)]);
  assert.equal(new Set([first.id, second.id, stranger.id]).size, 3);
  const cross = await Promise.all([
    change(first, second, "request"),
    change(second, first, "request"),
  ]);
  await Promise.all(cross.map((reply) => expectStatus(reply, 200)));
  assert.equal(await relation(first, second), "friends");
  assert.equal(await relation(second, first), "friends");
  await expectStatus(await change(first, second, "request"), 200);
  assert.equal((await list(first)).friends.length, 1);
  assert.equal((await list(first)).friends[0].venue, null);
  await expectStatus(
    await second.api.post(social, {
      data: { action: "share-venue", enabled: true },
    }),
    200,
  );
  await join(second);
  assert.equal((await list(first)).friends[0].venue, "SUBLEVEL 01");
  assert.equal((await list(stranger)).friends.length, 0);
  evidence.checks.push(
    "Crossed and duplicate requests, friend presence and venue visibility",
  );

  const text = `실제 대화 🎧 ${randomUUID()}`;
  const clientId = randomUUID();
  const one = await expectStatus(await send(first, second, text, clientId), 200);
  const two = await expectStatus(await send(first, second, text, clientId), 200);
  const original = (await one.json()).message;
  assert.equal((await two.json()).message.id, original.id);
  await expectStatus(await send(first, second, `${text} edited`, clientId), 409);
  const other = await expectStatus(await send(second, first, "두 번째 메시지 🎵"), 200);
  assert.equal((await other.json()).message.senderId, second.id);
  assert.equal((await list(second, social, { summary: "1" })).unreadCount, 1);
  assert.equal((await list(second, direct, { peer: first.id })).messages[0].text, text);
  await expectStatus(
    await second.api.post(direct, {
      data: { action: "read", peerId: first.id, throughId: original.id },
    }),
    204,
  );
  assert.equal((await list(second, social, { summary: "1" })).unreadCount, 0);
  await expectStatus(
    await stranger.api.get(direct, { params: { peer: first.id } }),
    403,
  );
  await expectStatus(
    await stranger.api.post(direct, {
      data: {
        action: "send",
        peerId: first.id,
        clientId: randomUUID(),
        text,
        senderId: second.id,
      },
    }),
    400,
  );
  await expectStatus(
    await stranger.api.post(report, {
      data: {
        targetId: first.id,
        reason: "spam",
        evidence: { kind: "direct-message", id: original.id },
      },
    }),
    403,
  );
  await expectStatus(
    await join(second, "leave").then(() =>
      second.api.post(report, {
        data: {
          targetId: first.id,
          reason: "spam",
          evidence: { kind: "direct-message", id: original.id },
        },
      }),
    ),
    201,
  );
  second.connection = randomUUID();
  await join(second);
  assert.equal(
    (await list(second, direct, { peer: first.id })).messages[0].id,
    original.id,
  );
  const globalBefore = await expectStatus(
    await second.api.get(`${world}/chat`, {
      headers: headers(second),
    }),
    200,
  );
  assert.ok(
    !(await globalBefore.json()).messages.some((message) => message.text === text),
  );
  evidence.checks.push(
    "Private bidirectional text, dedup, unread, third-party denial, evidence visibility and reconnect",
  );

  const before = (await list(first, social, { summary: "1" })).visibilityKey;
  await new Promise((resolve) => setTimeout(resolve, 1100));
  const [blocked, raceSend] = await Promise.all([
    change(first, second, "block"),
    send(second, first, "Race with block"),
  ]);
  await expectStatus(blocked, 200);
  assert.ok(
    [200, 403].includes(raceSend.status()),
    "Commit before block or reject after it.",
  );
  evidence.racingSendStatus = raceSend.status();
  assert.notEqual((await list(first, social, { summary: "1" })).visibilityKey, before);
  assert.equal(await relation(first, second), "blocked");
  assert.equal(await relation(second, first), "unavailable");
  await expectStatus(await change(second, first, "request"), 403);
  await expectStatus(await send(first, second, "Cannot send"), 403);
  await expectStatus(await send(second, first, "Cannot send"), 403);
  await expectStatus(await first.api.get(direct, { params: { peer: second.id } }), 403);
  assert.equal((await list(first)).friends.length, 0);

  await join(second);
  const publicText = `Public message ${randomUUID()}`;
  const posted = await expectStatus(
    await second.api.post(`${world}/chat`, {
      headers: headers(second),
      data: { text: publicText, clientId: randomUUID() },
    }),
    200,
  );
  const publicMessage = (await posted.json()).message;
  await Promise.all([join(first), join(stranger)]);
  const visible = await expectStatus(
    await stranger.api.get(`${world}/chat`, {
      headers: headers(stranger),
    }),
    200,
  );
  const hidden = await expectStatus(
    await first.api.get(`${world}/chat`, {
      headers: headers(first),
    }),
    200,
  );
  assert.ok(
    (await visible.json()).messages.some((message) => message.id === publicMessage.id),
  );
  assert.ok(
    !(await hidden.json()).messages.some((message) => message.id === publicMessage.id),
  );
  const input = {
    targetId: second.id,
    reason: "spam",
    evidence: { kind: "world-chat", id: publicMessage.id },
  };
  await join(first);
  await expectStatus(
    await first.api.post(report, { headers: headers(first), data: input }),
    403,
  );
  await join(stranger);
  const receipt = await expectStatus(
    await stranger.api.post(report, {
      headers: headers(stranger),
      data: input,
    }),
    201,
  );
  assert.deepEqual(Object.keys(await receipt.json()).sort(), ["id", "status"]);
  await expectStatus(await second.api.get(operators), 403);
  await expectStatus(await change(first, second, "unblock"), 200);
  assert.equal(await relation(first, second), "none");
  evidence.checks.push(
    "Atomic blocking, two-direction chat filtering, authorized reports and operator isolation",
  );

  const unsigned = await request.newContext({ baseURL: origin.origin });
  clients.push(unsigned);
  await expectStatus(await unsigned.get(`${social}?summary=1`), 401);
  const trial = await first.api.get(`${social}?summary=1`);
  assert.equal(trial.status(), 200);
  const etag = trial.headers().etag;
  assert.ok(etag);
  await expectStatus(
    await first.api.get(`${social}?summary=1`, {
      headers: { "If-None-Match": etag },
    }),
    304,
  );
  evidence.checks.push("Authenticated-only state and conditional summary");
  evidence.status = "PASS";
} catch (error) {
  evidence.failure = error instanceof Error ? error.message : String(error);
  throw error;
} finally {
  await Promise.all(clients.map((client) => client.dispose()));
  if (output) {
    await mkdir(dirname(output), { recursive: true });
    await writeFile(output, `${JSON.stringify(evidence, null, 2)}\n`);
  }
  console.log(JSON.stringify(evidence, null, 2));
}
