import "server-only";

import { type Kysely, sql } from "kysely";
import { z } from "zod";
import { database, persistDatabase } from "../db/database";
import type { Database } from "../db/types";
import {
  WORLD_CHAT_MAX_LENGTH,
  type WorldChatMessage,
  type WorldChatPage,
  worldChatTextLength,
} from "./world-chat-contract";
import { worldBlockedPeerIds } from "./world-social-privacy";

const pageSize = 30;
const rateWindowMs = 10_000;
const rateLimit = 5;
const minimumIntervalMs = 1_000;

export type WorldChatTiming = (stage: string, duration: number) => void;

export const worldChatInput = z.strictObject({
  clientId: z.uuid(),
  text: z
    .string()
    .transform((text) => text.replace(/\r\n?/g, "\n").trim())
    .refine((text) => {
      if (
        text.length === 0 ||
        !text.isWellFormed() ||
        worldChatTextLength(text) > WORLD_CHAT_MAX_LENGTH
      ) {
        return false;
      }
      for (const character of text) {
        const code = character.charCodeAt(0);
        if (character !== "\n" && character !== "\t" && (code < 32 || code === 127)) {
          return false;
        }
      }
      return true;
    }),
});

type ChatCursor = { direction: "after" | "before"; id: number } | null;

export function parseWorldChatCursor(params: URLSearchParams): ChatCursor | false {
  const after = params.getAll("after");
  const before = params.getAll("before");
  if (after.length + before.length === 0) return null;
  if (after.length + before.length !== 1) return false;
  const raw = after[0] ?? before[0];
  if (!/^(0|[1-9][0-9]{0,9})$/.test(raw)) return false;
  const id = Number(raw);
  if (id > 2_147_483_647 || (before.length && id === 0)) return false;
  return { direction: after.length ? "after" : "before", id };
}

type ChatAccess = {
  roomKey: string;
  userId: string;
  publicId: string;
  displayName: string;
  connectionId: string;
};

type ChatLease = { connectionId: string; expiresAt: number };

export async function hasActiveWorldChatLease(
  db: Kysely<Database>,
  access: Pick<ChatAccess, "roomKey" | "publicId" | "connectionId">,
  lock = false,
) {
  const room = db
    .selectFrom("world_preview_rooms")
    .where("room_key", "=", access.roomKey)
    .select(
      sql<ChatLease | null>`state->'members'->${access.publicId}::text`.as("lease"),
    );
  const entry = await (lock ? room.forShare() : room).executeTakeFirst();
  return (
    entry?.lease?.connectionId === access.connectionId &&
    entry.lease.expiresAt > Date.now()
  );
}

const messageColumns = [
  "id",
  "sender_public_id as senderId",
  "sender_display_name as displayName",
  "body as text",
  "sent_at as sentAt",
  "client_id as clientId",
] as const;

function serializeMessage(
  { sentAt, clientId, ...row }: Omit<WorldChatMessage, "sentAt"> & { sentAt: Date },
  own: boolean,
): WorldChatMessage {
  return { ...row, sentAt: sentAt.getTime(), ...(own ? { clientId } : {}) };
}

export async function readWorldChatPage(
  access: ChatAccess,
  cursor: ChatCursor,
  record?: WorldChatTiming,
): Promise<WorldChatPage | null> {
  const leaseStart = record ? performance.now() : 0;
  const active = await hasActiveWorldChatLease(database, access);
  record?.("lease", performance.now() - leaseStart);
  if (!active) return null;
  let query = database
    .selectFrom("world_chat_messages")
    .select(messageColumns)
    .select(sql<Date>`clock_timestamp()`.as("serverTime"))
    .where("room_key", "=", access.roomKey)
    .where("sent_at", ">", sql<Date>`now() - interval '24 hours'`)
    .where("sender_user_id", "not in", worldBlockedPeerIds(database, access.userId));
  const forward = cursor?.direction === "after";
  if (cursor) query = query.where("id", forward ? ">" : "<", cursor.id);
  const queryStart = record ? performance.now() : 0;
  const rows = await query
    .orderBy("id", forward ? "asc" : "desc")
    .limit(pageSize + 1)
    .execute();
  record?.("query", performance.now() - queryStart);
  const messages = rows
    .slice(0, pageSize)
    .map(({ serverTime: _serverTime, ...row }) =>
      serializeMessage(row, row.senderId === access.publicId),
    );
  if (!forward) messages.reverse();
  return {
    messages,
    hasMore: rows.length > pageSize,
    serverTime: rows.at(-1)?.serverTime.getTime() ?? Date.now(),
  };
}

export async function sendWorldChatMessage(
  access: ChatAccess,
  input: z.infer<typeof worldChatInput>,
  record?: WorldChatTiming,
) {
  const transactionStart = record ? performance.now() : 0;
  const result = await database
    .transaction()
    .setIsolationLevel("read committed")
    .execute(async (transaction) => {
      // A room cursor may advance only after its earlier inserts become visible.
      const advisoryStart = record ? performance.now() : 0;
      await sql`SELECT pg_advisory_xact_lock(hashtextextended(${`world-chat:${access.roomKey}`}, 0))`.execute(
        transaction,
      );
      record?.("advisory", performance.now() - advisoryStart);
      const leaseStart = record ? performance.now() : 0;
      const active = await hasActiveWorldChatLease(transaction, access, true);
      record?.("lease", performance.now() - leaseStart);
      if (!active) {
        return { status: "inactive" } as const;
      }
      const { now } = await transaction
        .selectNoFrom(sql<Date>`clock_timestamp()`.as("now"))
        .executeTakeFirstOrThrow();
      const accountMessages = transaction
        .selectFrom("world_chat_messages")
        .where("room_key", "=", access.roomKey)
        .where("sender_user_id", "=", access.userId);

      const existing = await accountMessages
        .select(messageColumns)
        .where("client_id", "=", input.clientId)
        .executeTakeFirst();
      if (existing) {
        if (
          existing.text !== input.text ||
          now.getTime() - existing.sentAt.getTime() >= 86400000
        )
          return { status: "conflict" } as const;
        return {
          status: "ok",
          message: serializeMessage(existing, true),
          serverTime: now.getTime(),
        } as const;
      }

      const recent = await accountMessages
        .select("sent_at")
        .where("sent_at", ">", new Date(now.getTime() - rateWindowMs))
        .orderBy("sent_at", "desc")
        .limit(rateLimit)
        .execute();
      const last = recent.at(0)?.sent_at.getTime() ?? -Infinity;
      const earliestAtLimit = recent.at(rateLimit - 1)?.sent_at.getTime() ?? -Infinity;
      const wait =
        Math.max(last + minimumIntervalMs, earliestAtLimit + rateWindowMs) -
        now.getTime();
      if (wait > 0)
        return { status: "limited", retrySeconds: Math.ceil(wait / 1000) } as const;

      const insertStart = record ? performance.now() : 0;
      const saved = await transaction
        .insertInto("world_chat_messages")
        .values({
          room_key: access.roomKey,
          sender_user_id: access.userId,
          sender_public_id: access.publicId,
          sender_display_name: access.displayName,
          client_id: input.clientId,
          body: input.text,
          sent_at: now,
        })
        .returning(messageColumns)
        .executeTakeFirstOrThrow();
      record?.("insert", performance.now() - insertStart);
      return {
        status: "ok",
        message: serializeMessage(saved, true),
        serverTime: now.getTime(),
      } as const;
    });
  record?.("transaction", performance.now() - transactionStart);
  if (result.status === "ok") {
    const snapshotStart = record ? performance.now() : 0;
    await persistDatabase(record);
    record?.("snapshot", performance.now() - snapshotStart);
  }
  return result;
}
