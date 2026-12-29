import "server-only";

import { sql } from "kysely";
import { database, persistLocalMetrics } from "../db/database";
import type { LiveSignal } from "./live-signals";
import { reactionBin } from "./reaction-bins";
import { metricsEnabled, recordSet } from "./set-metrics";

const expiredBefore = sql<Date>`clock_timestamp() - interval '30 seconds'`;

export async function publishLiveSignal(message: LiveSignal, artist: boolean) {
  const result = await database.transaction().execute(async (tx) => {
    // Serializing inserts per performance keeps committed IDs in cursor order.
    const performance = await tx
      .selectFrom("performances")
      .select(["public_id", "starts_at", "ends_at"])
      .where("public_id", "=", message.performanceId)
      .where("status", "in", ["scheduled", "live"])
      .where("starts_at", "<=", sql<Date>`clock_timestamp()`)
      .where("ends_at", ">", sql<Date>`clock_timestamp()`)
      .forUpdate()
      .executeTakeFirst();
    if (!performance) return { status: "ended" } as const;
    await tx
      .deleteFrom("showcase_live_signals")
      .where("performance_id", "=", message.performanceId)
      .where("sent_at", "<=", expiredBefore)
      .execute();
    const recent = await tx
      .selectFrom("showcase_live_signals")
      .select("id")
      .where("performance_id", "=", message.performanceId)
      .where("sender_id", "=", message.senderId)
      .where("sent_at", ">", sql<Date>`clock_timestamp() - interval '1 second'`)
      .limit(artist ? 60 : 8)
      .execute();
    if (recent.length >= (artist ? 60 : 8)) return { status: "limited" } as const;
    const entry = await tx
      .insertInto("showcase_live_signals")
      .values({
        performance_id: message.performanceId,
        sender_id: message.senderId,
        target_id: "targetId" in message ? message.targetId : null,
        message: JSON.stringify(message),
      })
      .returning(["id", "sent_at"])
      .executeTakeFirstOrThrow();
    if (message.type === "reaction" && !artist)
      await recordSet(
        tx,
        message.performanceId,
        { reactions: 1 },
        reactionBin(performance.starts_at, performance.ends_at, entry.sent_at),
      );
    if (message.type === "offer")
      await recordSet(tx, message.performanceId, { offers: 1 });
    if (message.type === "answer")
      await recordSet(tx, message.performanceId, { answers: 1 });
    return { status: "published", sequence: entry.id } as const;
  });
  if (
    metricsEnabled() &&
    result.status === "published" &&
    message.type === "reaction" &&
    !artist
  )
    persistLocalMetrics();
  return result;
}

export async function purgeExpiredLiveSignals() {
  await database
    .deleteFrom("showcase_live_signals")
    .where("sent_at", "<=", expiredBefore)
    .execute();
}

export async function readLiveSignals(
  performanceId: string,
  connectionId: string,
  after: number,
) {
  const rows = await database
    .selectFrom("showcase_live_signals")
    .select(["id", "message"])
    .where("performance_id", "=", performanceId)
    .where("id", ">", after)
    .where("sent_at", ">", expiredBefore)
    .where("sender_id", "!=", connectionId)
    .where((eb) =>
      eb.or([eb("target_id", "is", null), eb("target_id", "=", connectionId)]),
    )
    .orderBy("id")
    .limit(100)
    .execute();
  return {
    cursor: rows.at(-1)?.id ?? after,
    messages: rows.map(({ message }) => message),
  };
}
