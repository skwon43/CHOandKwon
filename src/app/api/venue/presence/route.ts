import { performance } from "node:perf_hooks";
import { getSession } from "../../../../auth/server";
import { getPresenceProfile } from "../../../../profile/repository";
import { parsePresenceMessage } from "../../../../venue/presence";
import { createPresenceRoom, VENUE_LEASE_MS } from "../../../../venue/presence-room";

const room = createPresenceRoom();
const connections = new Map<string, { membershipKey: string; lastSeen: number }>();
const headers = { "Cache-Control": "no-store" };

export async function POST(request: Request) {
  const contentType = request.headers.get("content-type")?.split(";")[0]?.trim();
  if (contentType !== "application/json") {
    return Response.json({ error: "Expected JSON" }, { status: 415, headers });
  }

  const body: unknown = await request.json().catch(() => null);
  const message = parsePresenceMessage(body);
  if (!message) {
    return Response.json(
      { error: "Invalid presence message" },
      { status: 400, headers },
    );
  }

  if (message.type === "leave") {
    const membershipKey =
      connections.get(message.key)?.membershipKey ?? `guest:${message.key}`;
    room.leave(membershipKey);
    connections.delete(message.key);
    return new Response(null, { status: 204, headers });
  }

  const session = await getSession(request.headers);
  const identity = session ? await getPresenceProfile(session.user) : null;
  const membershipKey = session ? `account:${session.user.id}` : `guest:${message.key}`;
  const now = performance.now();
  for (const [key, connection] of connections) {
    if (connection.lastSeen <= now - VENUE_LEASE_MS * 2) connections.delete(key);
  }
  const previousMembership = connections.get(message.key)?.membershipKey;
  if (previousMembership && previousMembership !== membershipKey) {
    room.leave(previousMembership);
  }
  connections.set(message.key, { membershipKey, lastSeen: now });

  const snapshot = room.sync(membershipKey, identity, message.position, now);
  if (!snapshot) {
    return Response.json({ error: "Venue is full" }, { status: 503, headers });
  }
  return Response.json(snapshot, { headers });
}
