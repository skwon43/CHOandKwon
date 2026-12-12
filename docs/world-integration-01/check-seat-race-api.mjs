import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { mkdir, writeFile } from "node:fs/promises";
import { dirname, resolve } from "node:path";
import { setTimeout as pause } from "node:timers/promises";
import { parseArgs } from "node:util";
import { request } from "playwright";
import { browserTestBase, requireIsolatedShowcaseOrigin } from "../../tests/showcase-browser-fixture.mjs";

const { values } = parseArgs({
  options: { origin: { type: "string" }, output: { type: "string" } },
});
assert.ok(values.origin && values.output, "Pass --origin and --output.");
const base = browserTestBase(values.origin);
requireIsolatedShowcaseOrigin(base);
const output = resolve(values.output);
const contexts = [];
const evidence = { origin: base.origin, status: "FAIL", transport: "Same-origin authenticated HTTP", checks: {} };
const world = "/api/venue/world";
const chat = world + "/chat";
const seatId = "FrontLoungeRear-05";
const headers = { Origin: base.origin, "Sec-Fetch-Site": "same-origin" };

async function newContext(storageState) {
  const api = await request.newContext({ baseURL: base.origin, extraHTTPHeaders: headers, storageState });
  contexts.push(api);
  return api;
}

async function signup(label) {
  const api = await newContext();
  const token = randomUUID();
  const signup = await api.post("/api/auth/sign-up/email", {
    data: { name: label, email: token + "@example.test", password: "IntegrationLocal!" + token },
  });
  assert.equal(signup.status(), 200);
  const response = await api.get("/api/venue/identity");
  assert.equal(response.status(), 200);
  const { mode, identity } = await response.json();
  assert.equal(mode, "local");
  assert.equal(identity.displayName, label);
  return { api, id: identity.publicId, connectionId: randomUUID(), label };
}

async function send(actor, message) {
  const result = await actor.api.post(world, {
    data: { connectionId: actor.connectionId, ...message },
  });
  assert.equal(result.status(), 200);
  return result.json();
}

function own(actor, state) {
  assert.equal(state.active, true);
  const guest = state.guests.find(({ id }) => id === actor.id);
  assert.ok(guest);
  return guest;
}

async function approach(actors, positions, axis, target) {
  for (let step = 0; step < 45; step += 1) {
    if (positions.every((position) => Math.abs(position[axis] - target) < 0.025)) break;
    await pause(110);
    positions = await Promise.all(actors.map(async (actor, index) => {
      const previous = positions[index];
      const distance = target - previous[axis];
      const movement = Math.max(-0.28, Math.min(0.28, distance));
      const pose = { x: previous.x, y: previous.y, heading: previous.heading, clip: "Walk" };
      pose[axis] = previous[axis] + movement;
      return own(actor, await send(actor, { type: "sync", pose }));
    }));
  }
  assert.ok(positions.every((position) => Math.abs(position[axis] - target) < 0.025),
    "Authoritative approach stalled at " + JSON.stringify(positions.map(({ x, y, floor }) => ({ x, y, floor }))));
  return positions;
}

await mkdir(dirname(output), { recursive: true });
try {
  const manifest = await (await fetch(new URL("/world/art-03/manifest.json", base))).json();
  const anchors = await (await fetch(new URL(manifest.venue.seatAnchors.url, base))).json();
  const seat = anchors.seats.find(({ seatId: id }) => id === seatId);
  assert.ok(seat);
  const [x, floor, z] = seat.approachPosition;
  const actors = [await signup("Seat race A"), await signup("Seat race B")];
  const joined = await Promise.all(actors.map(async (actor) => own(actor, await send(actor, { type: "join" }))));
  const atEntry = await approach(actors, joined, "y", -z);
  const before = await approach(actors, atEntry, "x", x);
  assert.ok(before.every((guest) => guest.floor === floor && !guest.seat));

  const replies = await Promise.all(actors.map((actor) => send(actor, { type: "sit", seatId })));
  const occupied = replies.findIndex((state) => state.seatRejection === "occupied");
  assert.notEqual(occupied, -1);
  const winner = actors[1 - occupied];
  assert.equal(replies[1 - occupied].seatRejection, undefined);
  for (const state of replies) {
    assert.deepEqual(state.guests.filter(({ seat }) => seat?.seatId === seatId).map(({ id }) => id),
      [winner.id]);
  }
  evidence.checks.concurrentSeatRequests = {
    seatId, usedPacedAuthoritativeMovement: true, sameSeatClaimsDispatchedTogether: replies.length,
    before: before.map(({ x, y, floor }) => ({ x, y, floor })),
    owner: winner.label, otherServerRejection: "occupied", oneOwnerInBothResponses: true,
  };

  const previous = actors[occupied];
  const next = {
    ...previous,
    api: await newContext(await previous.api.storageState()),
    connectionId: randomUUID(),
  };
  assert.equal((await send(next, { type: "join" })).active, true);
  const previousState = await send(previous, { type: "sync" });
  assert.equal(previousState.active, false);
  assert.ok(previousState.guests.some(({ id }) => id === previous.id));
  const access = ({ api, connectionId }) => api.get(chat, { headers: { "x-world-connection-id": connectionId } });
  const [oldChat, newChat] = await Promise.all([access(previous), access(next)]);
  assert.equal(oldChat.status(), 403);
  assert.equal(newChat.status(), 200);
  evidence.checks.sameAccountLeaseReplacement = {
    newTabAuthorityActive: true, previousAuthorityActive: false, previousLeaseStatus: 403, newLeaseStatus: 200,
  };
  evidence.status = "PASS";
} catch (error) {
  evidence.error = error.message;
  throw error;
} finally {
  await Promise.all(contexts.map((api) => api.dispose()));
  await writeFile(output, JSON.stringify(evidence, null, 2) + "\n");
}
