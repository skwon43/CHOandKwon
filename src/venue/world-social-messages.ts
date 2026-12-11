import "server-only";

import { type Kysely, sql } from "kysely";
import { z } from "zod";
import { database, persistDatabase } from "../db/database";
import type { Database } from "../db/types";
import type { WorldSocialViewer } from "./world-social-access";
import {
  WORLD_SOCIAL_MESSAGE_MAX_LENGTH,
  type WorldSocialMessage,
  type WorldSocialMessagePage,
  worldSocialMessageLength,
} from "./world-social-contract";
import { worldSocialPairQuery, worldSocialPeer } from "./world-social-peer";
import { worldSocialRelationFor } from "./world-social-privacy";

const pageSize = 30;
const maxMessageId = 2_147_483_647;
const minimumIntervalMs = 400;
const sendWindowMs = 10_000;
const sendWindowLimit = 8;

export const worldSocialMessageInput = z.discriminatedUnion("action", [
  z.strictObject({
    action: z.literal("send"),
    peerId: z.uuid().transform((id) => id.toLowerCase()),
    clientId: z.uuid(),
    text: z
      .string()
      .transform((text) => text.replace(/\r\n?/g, "\n").trim())
      .refine(
        (text) =>
          text.length > 0 &&
          text.isWellFormed() &&
          worldSocialMessageLength(text) <= WORLD_SOCIAL_MESSAGE_MAX_LENGTH &&
          !Array.from(text).some((character) => {
            if (character === "\n" || character === "\t") return false;
            const value = character.charCodeAt(0);
            return value < 32 || value === 127;
          }),
      ),
  }),
  z.strictObject({
    action: z.literal("read"),
    peerId: z.uuid().transform((id) => id.toLowerCase()),
    throughId: z.number().int().min(1).max(maxMessageId),
  }),
]);

type DirectMessageInput = z.infer<typeof worldSocialMessageInput>;
type SendInput = Extract<DirectMessageInput, { action: "send" }>;
type ReadInput = Extract<DirectMessageInput, { action: "read" }>;
type Cursor = { direction: "after" | "before"; id: number } | null;

export function parseWorldSocialMessageCursor(params: URLSearchParams): Cursor | false {
  const after = params.getAll("after");
  const before = params.getAll("before");
  if (after.length + before.length === 0) return null;
  if (after.length + before.length !== 1) return false;
  const value = after[0] ?? before[0];
  if (!/^(0|[1-9][0-9]{0,9})$/.test(value)) return false;
  const id = Number(value);
  if (id > maxMessageId || (before.length > 0 && id === 0)) return false;
  return { direction: after.length ? "after" : "before", id };
}

async function lockConversation(
  db: Kysely<Database>,
  viewer: WorldSocialViewer,
  peerId: string,
  forWrite: boolean,
) {
  const peer = await worldSocialPeer(db, viewer, peerId);
  if (!peer) return null;
  const query = worldSocialPairQuery(db, viewer.userId, peer.userId).selectAll();
  const pair = await (forWrite
    ? query.forUpdate()
    : query.forShare()
  ).executeTakeFirst();
  if (!pair || worldSocialRelationFor(pair, viewer.userId) !== "friends") return null;
  return {
    peer,
    pair,
    records: db
      .selectFrom("world_social_messages")
      .where("low_user_id", "=", pair.low_user_id)
      .where("high_user_id", "=", pair.high_user_id),
  };
}

const messageColumns = [
  "id",
  "sender_user_id as senderAccountId",
  "body as text",
  "sent_at as sentAt",
  "client_id as clientId",
] as const;

type MessageRow = {
  id: number;
  senderAccountId: string;
  text: string;
  sentAt: Date;
  clientId: string;
};

function showMessage(
  row: MessageRow,
  viewer: WorldSocialViewer,
  peerId: string,
): WorldSocialMessage {
  const own = row.senderAccountId === viewer.userId;
  return {
    id: row.id,
    senderId: own ? viewer.identity.publicId : peerId,
    text: row.text,
    sentAt: row.sentAt.getTime(),
    ...(own ? { clientId: row.clientId } : {}),
  };
}

export async function readWorldSocialMessages(
  viewer: WorldSocialViewer,
  peerId: string,
  cursor: Cursor,
): Promise<WorldSocialMessagePage | null> {
  return database
    .transaction()
    .setIsolationLevel("read committed")
    .execute(async (tx) => {
      const room = await lockConversation(tx, viewer, peerId, false);
      if (!room) return null;
      const forward = cursor?.direction === "after";
      let query = room.records.select(messageColumns);
      if (cursor) query = query.where("id", forward ? ">" : "<", cursor.id);
      const rows = await query
        .orderBy("id", forward ? "asc" : "desc")
        .limit(pageSize + 1)
        .execute();
      const messages = rows
        .slice(0, pageSize)
        .map((row) => showMessage(row, viewer, room.peer.publicId));
      if (!forward) messages.reverse();
      return { messages, hasMore: rows.length > pageSize };
    });
}

export async function sendWorldSocialMessage(
  viewer: WorldSocialViewer,
  input: SendInput,
) {
  const result = await database
    .transaction()
    .setIsolationLevel("read committed")
    .execute(async (tx) => {
      const room = await lockConversation(tx, viewer, input.peerId, true);
      if (!room) return { status: "unavailable" } as const;
      const existing = await room.records
        .select(messageColumns)
        .where("sender_user_id", "=", viewer.userId)
        .where("client_id", "=", input.clientId)
        .executeTakeFirst();
      if (existing) {
        if (existing.text !== input.text) return { status: "conflict" } as const;
        return {
          status: "ok",
          inserted: false,
          message: showMessage(existing, viewer, room.peer.publicId),
        } as const;
      }

      // Multiple conversations share the same sender budget. Pair locks are always acquired first.
      await sql`SELECT pg_advisory_xact_lock(hashtextextended(${`world-social-send:${viewer.userId}`}, 0))`.execute(
        tx,
      );
      const { now } = await tx
        .selectNoFrom(sql<Date>`clock_timestamp()`.as("now"))
        .executeTakeFirstOrThrow();
      const recent = await tx
        .selectFrom("world_social_messages")
        .select("sent_at")
        .where("sender_user_id", "=", viewer.userId)
        .where("sent_at", ">", new Date(now.getTime() - sendWindowMs))
        .orderBy("sent_at", "desc")
        .limit(sendWindowLimit)
        .execute();
      const latest = recent.at(0)?.sent_at.getTime() ?? -Infinity;
      const earliestAtLimit =
        recent.at(sendWindowLimit - 1)?.sent_at.getTime() ?? -Infinity;
      const wait =
        Math.max(latest + minimumIntervalMs, earliestAtLimit + sendWindowMs) -
        now.getTime();
      if (wait > 0)
        return { status: "limited", retrySeconds: Math.ceil(wait / 1000) } as const;
      const inserted = await tx
        .insertInto("world_social_messages")
        .values({
          low_user_id: room.pair.low_user_id,
          high_user_id: room.pair.high_user_id,
          sender_user_id: viewer.userId,
          client_id: input.clientId,
          body: input.text,
          sent_at: now,
        })
        .returning(messageColumns)
        .executeTakeFirstOrThrow();
      return {
        status: "ok",
        inserted: true,
        message: showMessage(inserted, viewer, room.peer.publicId),
      } as const;
    });
  if (result.status === "ok" && result.inserted) await persistDatabase();
  return result;
}

export async function markWorldSocialMessagesRead(
  viewer: WorldSocialViewer,
  input: ReadInput,
) {
  const result = await database
    .transaction()
    .setIsolationLevel("read committed")
    .execute(async (tx) => {
      const room = await lockConversation(tx, viewer, input.peerId, true);
      if (!room) return { status: "unavailable" } as const;
      const message = await room.records
        .select("id")
        .where("id", "=", input.throughId)
        .executeTakeFirst();
      if (!message) return { status: "invalid" } as const;
      const ownRead =
        room.pair.low_user_id === viewer.userId
          ? "low_read_through"
          : "high_read_through";
      if (message.id <= room.pair[ownRead])
        return { status: "ok", changed: false } as const;
      await tx
        .updateTable("world_social_pairs")
        .set({ [ownRead]: message.id })
        .where("low_user_id", "=", room.pair.low_user_id)
        .where("high_user_id", "=", room.pair.high_user_id)
        .execute();
      return { status: "ok", changed: true } as const;
    });
  if (result.status === "ok" && result.changed) await persistDatabase();
  return result;
}
