import "server-only";

import { type Kysely, type SqlBool, sql } from "kysely";
import type { Database } from "../db/types";

// Use the database clock for both dashboard reads and mutations.
export const activeGrant = sql<SqlBool>`(granted_at <= statement_timestamp() and (expires_at is null or expires_at > statement_timestamp()))`;

export async function isShowcaseOperator(database: Kysely<Database>, userId: string) {
  const operator = await database
    .selectFrom("showcase_operators")
    .select("user_id")
    .where(activeGrant)
    .where("user_id", "=", userId)
    .executeTakeFirst();
  return operator !== undefined;
}
