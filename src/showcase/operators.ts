import "server-only";

import type { Kysely } from "kysely";
import type { Database } from "../db/types";

export async function isShowcaseOperator(database: Kysely<Database>, userId: string) {
  const operator = await database
    .selectFrom("showcase_operators")
    .select("user_id")
    .where("user_id", "=", userId)
    .executeTakeFirst();
  return operator !== undefined;
}
