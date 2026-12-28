import "server-only";

import { sql } from "kysely";
import { database, persistDatabase } from "../db/database";

export async function purgeExpiredWorldChat(scheduled: boolean) {
  let removed = 0;
  for (let batch = 0; batch < 10; batch++) {
    const result = await database
      .deleteFrom("world_chat_messages")
      .where(
        "id",
        "in",
        database
          .selectFrom("world_chat_messages")
          .select("id")
          .where("sent_at", "<=", sql<Date>`now() - interval '24 hours'`)
          .orderBy("id")
          .limit(5000),
      )
      .executeTakeFirst();
    const count = Number(result.numDeletedRows);
    removed += count;
    if (count < 5000) break;
  }
  const batchLimitReached = removed === 50000;
  const status = {
    completed_at: sql<Date>`statement_timestamp()`,
    removed,
    batch_limit_reached: batchLimitReached,
  };
  await database
    .insertInto("venue_retention_status")
    .values({ trigger_kind: scheduled ? "scheduled" : "manual", ...status })
    .onConflict((conflict) => conflict.column("trigger_kind").doUpdateSet(status))
    .execute();
  await persistDatabase();
  return { removed, batchLimitReached };
}
