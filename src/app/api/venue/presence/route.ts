import { createHash } from "node:crypto";
import { isSameOrigin } from "../../../../auth/request-origin";
import { getSession } from "../../../../auth/server";
import { database } from "../../../../db/database";
import { getPresenceProfile } from "../../../../profile/repository";
import { parsePresenceMessage } from "../../../../venue/presence";
import { createPresenceRoom } from "../../../../venue/presence-room";

const headers = { "Cache-Control": "private, no-store" };

export async function POST(request: Request) {
  if (request.headers.get("sec-fetch-site") === "cross-site" || !isSameOrigin(request))
    return Response.json({ error: "Forbidden" }, { status: 403, headers });
  const contentType = request.headers.get("content-type")?.split(";")[0]?.trim();
  if (contentType !== "application/json")
    return Response.json({ error: "Expected JSON" }, { status: 415, headers });
  const message = parsePresenceMessage(await request.json().catch(() => null));
  if (!message)
    return Response.json(
      { error: "Invalid presence message" },
      { status: 400, headers },
    );

  const session = await getSession(request.headers);
  const identity =
    session && message.type === "sync" ? await getPresenceProfile(session.user) : null;
  const membershipKey = session
    ? `account:${session.session.id}`
    : `guest:${createHash("sha256").update(message.key).digest("hex")}`;

  return database.transaction().execute(async (tx) => {
    const row = await tx
      .selectFrom("legacy_venue_rooms")
      .select("state")
      .where("room_key", "=", "community")
      .forUpdate()
      .executeTakeFirstOrThrow();
    const room = createPresenceRoom(row.state);
    if (message.type === "leave") room.leave(membershipKey);
    const snapshot =
      message.type === "sync"
        ? room.sync(membershipKey, identity, message.position, Date.now())
        : null;
    await tx
      .updateTable("legacy_venue_rooms")
      .set("state", JSON.stringify(room.state()))
      .where("room_key", "=", "community")
      .execute();
    if (message.type === "leave") return new Response(null, { status: 204, headers });
    if (!snapshot)
      return Response.json({ error: "Venue is full" }, { status: 503, headers });
    return Response.json(snapshot, { headers });
  });
}
