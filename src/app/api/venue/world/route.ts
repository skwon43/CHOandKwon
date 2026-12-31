import { randomUUID } from "node:crypto";
import { isSameOrigin } from "../../../../auth/request-origin";
import {
  database,
  persistDatabase,
  persistLocalMetrics,
} from "../../../../db/database";
import { limitedJson } from "../../../../http/limited-json";
import { currentWorldShow } from "../../../../showcase/repository";
import { metricsEnabled, recordSet } from "../../../../showcase/set-metrics";
import {
  worldArtManifestForMode,
  worldClientManifestMatches,
} from "../../../../venue/world-art-release";
import {
  emptyWorldRoom,
  updateWorldRoom,
  worldMessage,
} from "../../../../venue/world-room";
import {
  notifyWorldChange,
  worldMember,
  worldRealtime,
  worldRoomKey,
} from "../../../../venue/world-server";

const headers = { "Cache-Control": "private, no-store" };
const deny = (status: number) =>
  Response.json({ error: "World preview unavailable" }, { status, headers });

export async function GET(request: Request) {
  const member = await worldMember(request.headers);
  if (member.error) return deny(member.error);
  const assetManifest = worldArtManifestForMode(member.mode, {
    previewEnabled: process.env.WORLD_ART_03_PREVIEW_ENABLED === "1",
    productionEnabled: process.env.WORLD_ART_03_PRODUCTION_ENABLED === "1",
  });
  return Response.json(
    {
      assetManifest,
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
  const assetManifest = worldArtManifestForMode(member.mode, {
    previewEnabled: process.env.WORLD_ART_03_PREVIEW_ENABLED === "1",
    productionEnabled: process.env.WORLD_ART_03_PRODUCTION_ENABLED === "1",
  });
  if (
    member.mode !== "local" &&
    !worldClientManifestMatches(
      assetManifest,
      request.headers.get("x-world-asset-manifest"),
    )
  ) {
    return Response.json(
      { error: "Venue assets changed; reload /venue." },
      { status: 409, headers },
    );
  }
  if (request.headers.get("content-type")?.split(";")[0] !== "application/json")
    return deny(415);
  const body = await limitedJson(request, 2048);
  if (body.status !== 200) return deny(body.status);
  const parsed = worldMessage.safeParse(body.value);
  if (!parsed.success) return deny(400);

  const roomKey = worldRoomKey(member.mode);
  const result = await database.transaction().execute(async (transaction) => {
    const lockRoom = () =>
      transaction
        .selectFrom("world_preview_rooms")
        .select("state")
        .where("room_key", "=", roomKey)
        .forUpdate();
    let room = await lockRoom().executeTakeFirst();
    if (!room) {
      await transaction
        .insertInto("world_preview_rooms")
        .values({ room_key: roomKey, state: JSON.stringify(emptyWorldRoom()) })
        .onConflict((c) => c.column("room_key").doNothing())
        .execute();
      room = await lockRoom().executeTakeFirstOrThrow();
    }
    const { state } = room;
    const message = parsed.data;
    const before = state.members[member.identity.publicId];
    const expiry = before?.expiresAt ?? 0;
    const savedStyle =
      message.type === "join"
        ? await transaction
            .selectFrom("venue_avatar_styles")
            .select(["outfit", "tone", "hair", "cut", "shape"])
            .where("user_id", "=", member.userId)
            .executeTakeFirst()
        : undefined;
    const now = Date.now();
    const show = await currentWorldShow(transaction, member.userId, new Date(now));
    const next = updateWorldRoom({
      state,
      identity: member.identity,
      role: show.performer ? "performer" : "audience",
      performanceId: show.performanceId,
      artistId: show.artistId,
      showStart: show.showStart,
      showEnd: show.showEnd,
      message,
      savedStyle,
      mode: member.mode,
      now,
      eventId: randomUUID(),
    });
    let measured = false;
    if (metricsEnabled() && show.performanceId && next.snapshot.active) {
      const count = next.audience;
      const id = show.performanceId;
      const old = state.measured?.id === id ? state.measured.peak : -1;
      const entry = message.type === "join" && !show.performer && expiry <= now;
      if (count > old || entry) {
        await recordSet(transaction, id, { peak: count, entries: entry ? 1 : 0 });
        // A performer alone only initializes the zero baseline. Keep that
        // transaction, but don't export the entire local DB for zero guests.
        measured = count > 0 || entry;
        next.state.measured = { id, peak: Math.max(count, old) };
        next.changed = true;
      }
    }
    const save =
      message.type === "sync" && next.snapshot.active ? message.style : undefined;
    if (save) {
      await transaction
        .insertInto("venue_avatar_styles")
        .values({ ...save, user_id: member.userId })
        .onConflict((c) =>
          c.column("user_id").doUpdateSet({ ...save, updated_at: new Date(now) }),
        )
        .execute();
    }
    // No write for a pure heartbeat until at most four seconds of the lease remain.
    if (
      next.changed ||
      (!next.snapshot.full &&
        (message.type !== "sync" || message.pose || expiry - now <= 4000))
    )
      await transaction
        .updateTable("world_preview_rooms")
        .set({ state: JSON.stringify(next.state) })
        .where("room_key", "=", roomKey)
        .execute();
    return { ...next, savedStyle: !!save, measured };
  });
  if (result.savedStyle) await persistDatabase();
  else if (result.measured) persistLocalMetrics();
  if (member.mode === "preview" && result.changed) await notifyWorldChange();
  return Response.json(result.snapshot, { headers });
}
