import { randomUUID } from "node:crypto";
import { isSameOrigin } from "../../../../auth/request-origin";
import { database } from "../../../../db/database";
import { isCurrentVenuePerformer } from "../../../../showcase/repository";
import { WORLD_PREVIEW_TOPIC } from "../../../../venue/world-contract";
import {
  emptyWorldRoom,
  updateWorldRoom,
  worldMessage,
} from "../../../../venue/world-room";
import {
  notifyWorldChange,
  worldMember,
  worldRealtime,
} from "../../../../venue/world-server";

const headers = { "Cache-Control": "private, no-store" };
const deny = (status: number) =>
  Response.json({ error: "World preview unavailable" }, { status, headers });

export async function GET(request: Request) {
  const member = await worldMember(request.headers);
  if (member.error) return deny(member.error);
  return Response.json(
    {
      realtime:
        member.mode === "preview" ? worldRealtime(member.identity.publicId) : null,
    },
    { headers },
  );
}

export async function POST(request: Request) {
  if (request.headers.get("sec-fetch-site") === "cross-site" || !isSameOrigin(request))
    return deny(403);
  const member = await worldMember(request.headers);
  if (member.error) return deny(member.error);
  if (request.headers.get("content-type")?.split(";")[0] !== "application/json")
    return deny(415);
  const payload = await request.text();
  if (payload.length > 2048) return deny(413);
  let body: unknown;
  try {
    body = JSON.parse(payload);
  } catch {
    return deny(400);
  }
  const parsed = worldMessage.safeParse(body);
  if (!parsed.success) return deny(400);

  const role = (await isCurrentVenuePerformer(member.userId, new Date()))
    ? "performer"
    : "audience";
  const roomKey =
    member.mode === "preview"
      ? WORLD_PREVIEW_TOPIC
      : member.mode === "production"
        ? "production:community"
        : "local:release-world-01";
  const result = await database.transaction().execute(async (transaction) => {
    await transaction
      .insertInto("world_preview_rooms")
      .values({ room_key: roomKey, state: JSON.stringify(emptyWorldRoom()) })
      .onConflict((conflict) => conflict.column("room_key").doNothing())
      .execute();
    const { state } = await transaction
      .selectFrom("world_preview_rooms")
      .select("state")
      .where("room_key", "=", roomKey)
      .forUpdate()
      .executeTakeFirstOrThrow();
    const next = updateWorldRoom({
      state,
      identity: member.identity,
      role,
      message: parsed.data,
      mode: member.mode,
      now: Date.now(),
      eventId: randomUUID(),
    });
    await transaction
      .updateTable("world_preview_rooms")
      .set({ state: JSON.stringify(next.state) })
      .where("room_key", "=", roomKey)
      .execute();
    return next;
  });
  if (member.mode === "preview" && result.changed) await notifyWorldChange();
  return Response.json(result.snapshot, { headers });
}
