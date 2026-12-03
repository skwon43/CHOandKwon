import "server-only";

import type { ExpressionBuilder, Transaction } from "kysely";
import { database, persistDatabase } from "../db/database";
import type { Database } from "../db/types";

export const COMMUNITY_SHOWCASE_ID = "community";

export async function lockCommunityShowcase(transaction: Transaction<Database>) {
  // Schedule writes lock the shared showcase before locking tracks or performances.
  await transaction
    .selectFrom("showcases")
    .select("id")
    .where("id", "=", COMMUNITY_SHOWCASE_ID)
    .forUpdate()
    .executeTakeFirstOrThrow();
}

function needsTimelineUpdate(
  eb: ExpressionBuilder<Database, "performances">,
  now: Date,
) {
  return eb.or([
    eb("ends_at", "<=", now),
    eb.and([
      eb("status", "=", "scheduled"),
      eb("track_id", "is not", null),
      eb("starts_at", "<=", now),
    ]),
  ]);
}

export async function refreshCommunityPerformanceTimeline(now: Date) {
  const pending = await database
    .selectFrom("performances")
    .select("id")
    .where("showcase_id", "=", COMMUNITY_SHOWCASE_ID)
    .where("status", "in", ["scheduled", "live"])
    .where((eb) => needsTimelineUpdate(eb, now))
    .executeTakeFirst();
  if (!pending) return;

  const changed = await database.transaction().execute(async (transaction) => {
    await lockCommunityShowcase(transaction);
    return transaction
      .updateTable("performances")
      .set((eb) => ({
        status: eb
          .case()
          .when("ends_at", "<=", now)
          .then("completed" as const)
          .else("live" as const)
          .end(),
        updated_at: now,
      }))
      .where("showcase_id", "=", COMMUNITY_SHOWCASE_ID)
      .where("status", "in", ["scheduled", "live"])
      .where((eb) => needsTimelineUpdate(eb, now))
      .executeTakeFirst();
  });

  if (changed.numUpdatedRows > 0n) await persistDatabase();
}
