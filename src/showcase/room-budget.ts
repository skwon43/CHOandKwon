import { sql } from "kysely";

// The public listening player has no 3D room lease.
export function floorCount(key: string) {
  return sql<{ audience: number }>`
 select count(*)::int as audience
 from world_preview_rooms r cross join lateral jsonb_each(r.state::jsonb->'members') as m
 where r.room_key=${key} and (m.value->>'expiresAt')::bigint > extract(epoch from now())*1000
 and m.value->'guest'->>'role'='audience'`;
}

// Daily cleanup may legitimately leave 24–48h old rows waiting for the next run.
export const openingChecks = sql<{
  moderation: boolean;
  coverage: boolean;
  overdue: boolean;
}>`
 select count(*) > 0 as moderation,
 coalesce(bool_or(expires_at is null or expires_at > statement_timestamp() + interval '1 hour'), false) as coverage,
 exists (select 1 from world_chat_messages where sent_at<=now()-interval '48 hours') overdue
 from showcase_content_operators
 where granted_at <= statement_timestamp() and (expires_at is null or expires_at > statement_timestamp())`;
