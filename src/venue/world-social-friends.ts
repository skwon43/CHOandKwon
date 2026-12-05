import "server-only";

import { sql, type Updateable } from "kysely";
import { database, persistDatabase } from "../db/database";
import type { WorldSocialDatabase } from "../db/world-social-types";
import { worldPreviewAccounts } from "./world-environment";
import { worldRoomKey } from "./world-server";
import type { WorldSocialViewer } from "./world-social-access";
import type {
  WorldSocialPerson,
  WorldSocialRelation,
  WorldSocialRelationAction,
  WorldSocialSnapshot,
  WorldSocialSummary,
} from "./world-social-contract";
import {
  worldSocialPairKey,
  worldSocialPairQuery,
  worldSocialPeer,
} from "./world-social-peer";
import {
  worldSocialRelationFor,
  worldSocialVisibilityKey,
} from "./world-social-privacy";

function readSocialRows(viewerId: string) {
  const peerAccountId = sql<string>`CASE
    WHEN pair.low_user_id = ${viewerId} THEN pair.high_user_id
    ELSE pair.low_user_id END`;
  return database
    .selectFrom("world_social_pairs as pair")
    .innerJoin("profiles as peer", (join) =>
      join.on((eb) => eb("peer.user_id", "=", peerAccountId)),
    )
    .where(({ or, eb }) =>
      or([
        eb("pair.low_user_id", "=", viewerId),
        eb("pair.high_user_id", "=", viewerId),
      ]),
    )
    .where(({ or, eb }) =>
      or([
        eb("pair.low_blocked_at", "is not", null),
        eb("pair.high_blocked_at", "is not", null),
        eb("pair.requester_user_id", "is not", null),
        eb("pair.friends_since", "is not", null),
      ]),
    )
    .leftJoin(
      "world_social_preferences as preferences",
      "peer.user_id",
      "preferences.user_id",
    )
    .selectAll("pair")
    .select([
      "peer.user_id as peerAccountId",
      "peer.public_id as peerId",
      "peer.display_name as displayName",
      "preferences.share_venue as shareVenue",
    ])
    .select(
      sql<number>`CASE WHEN pair.friends_since IS NULL THEN 0 ELSE (
        SELECT count(*)::integer FROM world_social_messages AS dm
        WHERE dm.low_user_id = pair.low_user_id
          AND dm.high_user_id = pair.high_user_id
          AND dm.sender_user_id = peer.user_id
          AND dm.id > CASE WHEN pair.low_user_id = ${viewerId}
            THEN pair.low_read_through ELSE pair.high_read_through END
      ) END`.as("unread"),
    );
}

export function readWorldSocialSummary(
  viewer: WorldSocialViewer,
): Promise<WorldSocialSummary>;
export function readWorldSocialSummary(
  viewer: WorldSocialViewer,
  includePeople: true,
): Promise<WorldSocialSnapshot>;
export async function readWorldSocialSummary(
  viewer: WorldSocialViewer,
  includePeople = false,
): Promise<WorldSocialSummary | WorldSocialSnapshot> {
  const query = readSocialRows(viewer.userId);
  const accounts = viewer.mode === "preview" ? worldPreviewAccounts() : null;
  const allowedPeer = (peerId: string) =>
    viewer.mode !== "preview" || !!accounts?.has(peerId);
  const rows = includePeople
    ? await query
        .orderBy("peer.display_name", "asc")
        .orderBy("peer.public_id", "asc")
        .execute()
    : await query.execute();
  const hiddenIds: string[] = [];
  const summary: WorldSocialSummary = {
    unreadCount: 0,
    incomingCount: 0,
    visibilityKey: "",
  };
  const friends: WorldSocialPerson[] = [];
  const incoming: WorldSocialPerson[] = [];
  const outgoing: WorldSocialPerson[] = [];
  const blocked: WorldSocialPerson[] = [];
  let room: Awaited<ReturnType<typeof readRoom>>;
  if (
    includePeople &&
    rows.some((row) => row.friends_since && allowedPeer(row.peerId))
  ) {
    room = await readRoom(viewer);
  }
  const now = Date.now();

  for (const row of rows) {
    if (row.low_blocked_at || row.high_blocked_at) hiddenIds.push(row.peerAccountId);
    if (!allowedPeer(row.peerId)) continue;
    const relation = worldSocialRelationFor(row, viewer.userId);
    if (relation === "incoming") summary.incomingCount++;
    if (relation === "friends") summary.unreadCount += row.unread;
    if (!includePeople) continue;
    const online =
      relation === "friends" && (room?.state.members[row.peerId]?.expiresAt ?? 0) > now;
    const person = {
      publicId: row.peerId,
      displayName: row.displayName,
      online,
      venue: online && row.shareVenue ? "SUBLEVEL 01" : null,
      unread: relation === "friends" ? row.unread : 0,
    };
    if (relation === "friends") friends.push(person);
    if (relation === "incoming") incoming.push(person);
    if (relation === "outgoing") outgoing.push(person);
    if (relation === "blocked") blocked.push(person);
  }
  summary.visibilityKey = worldSocialVisibilityKey(viewer.userId, hiddenIds);
  if (!includePeople) return summary;
  const preference = await database
    .selectFrom("world_social_preferences")
    .select("share_venue")
    .where("user_id", "=", viewer.userId)
    .executeTakeFirst();
  return {
    ...summary,
    friends,
    incoming,
    outgoing,
    blocked,
    shareVenue: !!preference?.share_venue,
  };
}

function readRoom(viewer: WorldSocialViewer) {
  return database
    .selectFrom("world_preview_rooms")
    .where("room_key", "=", worldRoomKey(viewer.mode))
    .select("state")
    .executeTakeFirst();
}

export async function readWorldSocialRelation(
  viewer: WorldSocialViewer,
  peerId: string,
): Promise<WorldSocialRelation> {
  const peer = await worldSocialPeer(database, viewer, peerId);
  if (!peer) return "unavailable";
  const pair = await worldSocialPairQuery(database, viewer.userId, peer.userId)
    .selectAll()
    .executeTakeFirst();
  return worldSocialRelationFor(pair, viewer.userId);
}

type RelationResult =
  | { relation: WorldSocialRelation; changed: boolean }
  | { error: 403 | 404 | 409 };

export async function changeWorldSocialRelation(
  viewer: WorldSocialViewer,
  peerId: string,
  action: WorldSocialRelationAction,
): Promise<RelationResult> {
  if (peerId === viewer.identity.publicId) return { error: 409 };
  const result = await database
    .transaction()
    .setIsolationLevel("read committed")
    .execute<RelationResult>(async (tx) => {
      const peer = await worldSocialPeer(tx, viewer, peerId);
      if (!peer) return { error: 404 };
      const keys = worldSocialPairKey(viewer.userId, peer.userId);
      if (action === "request" || action === "block") {
        await tx
          .insertInto("world_social_pairs")
          .values(keys)
          .onConflict((conflict) =>
            conflict.columns(["low_user_id", "high_user_id"]).doNothing(),
          )
          .execute();
      }
      // Lock the same ordered pair used by DM writes before checking the relationship.
      const pair = await worldSocialPairQuery(tx, viewer.userId, peer.userId)
        .selectAll()
        .forUpdate()
        .executeTakeFirst();
      const previous = worldSocialRelationFor(pair, viewer.userId);
      if (!pair)
        return action === "accept"
          ? { error: 409 }
          : { relation: previous, changed: false };
      const now = new Date();
      const ownBlock =
        keys.low_user_id === viewer.userId ? "low_blocked_at" : "high_blocked_at";
      let update: Updateable<WorldSocialDatabase["world_social_pairs"]>;
      if (action === "block") {
        if (previous === "blocked") return { relation: previous, changed: false };
        update = { [ownBlock]: now, friends_since: null, requester_user_id: null };
      } else if (action === "unblock") {
        if (previous !== "blocked") return { relation: previous, changed: false };
        update = { [ownBlock]: null };
      } else {
        if (previous === "blocked" || previous === "unavailable") return { error: 403 };
        switch (action) {
          case "request":
            if (previous === "friends" || previous === "outgoing")
              return { relation: previous, changed: false };
            update =
              previous === "incoming"
                ? { friends_since: now, requester_user_id: null }
                : { requester_user_id: viewer.userId };
            break;
          case "accept":
            if (previous === "friends") return { relation: previous, changed: false };
            if (previous !== "incoming") return { error: 409 };
            update = { friends_since: now, requester_user_id: null };
            break;
          case "decline":
          case "cancel":
          case "remove": {
            if (previous === "none") return { relation: previous, changed: false };
            const expected =
              action === "decline"
                ? "incoming"
                : action === "cancel"
                  ? "outgoing"
                  : "friends";
            if (previous !== expected) return { error: 409 };
            update = { friends_since: null, requester_user_id: null };
            break;
          }
        }
      }
      const saved = await tx
        .updateTable("world_social_pairs")
        .set(update)
        .where("low_user_id", "=", keys.low_user_id)
        .where("high_user_id", "=", keys.high_user_id)
        .returningAll()
        .executeTakeFirstOrThrow();
      return { relation: worldSocialRelationFor(saved, viewer.userId), changed: true };
    });
  if ("changed" in result && result.changed) await persistDatabase();
  return result;
}

export async function setWorldSocialVenueSharing(viewerId: string, enabled: boolean) {
  await database
    .insertInto("world_social_preferences")
    .values({ user_id: viewerId, share_venue: enabled })
    .onConflict((conflict) =>
      conflict.column("user_id").doUpdateSet({ share_venue: enabled }),
    )
    .execute();
  await persistDatabase();
}
