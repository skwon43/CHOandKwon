import { sql } from "kysely";
import { database } from "../db/database";

// An older DB can still serve profile and discovery while the additive migration is pending.
let check: Promise<boolean> | undefined;
let expires = 0;
export function spotlightReady() {
  if (check && Date.now() < expires) return check;
  expires = Date.now() + 60000;
  check = sql<{ enabled: boolean }>`
 select count(*)=5 as enabled from pg_attribute
 where attrelid='artist_profiles'::regclass and not attisdropped
 and attname in ('featured_track_id','genre','instagram_handle','youtube_handle','soundcloud_handle')
 `
    .execute(database)
    .then((r) => r.rows[0]?.enabled === true)
    .catch((err) => {
      check = undefined;
      throw err;
    });
  return check;
}
