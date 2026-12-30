import { sql } from "kysely";

// A retained relationship is one row per (fan, artist). Count it only once,
// including when sets overlap. A time match alone is not proof of attendance.
export const weeklyActivity = sql<{
  fans: number;
  listeners: number;
  reached: number;
  during: number;
  saves: number;
  sets: number;
  artists: number;
}>`
  with recent_sets as (
    select artist_user_id, starts_at, coalesce(interrupted_at,ends_at) as end_time
    from performances
    where starts_at <= now() and ends_at > now()-interval '7 days'
      and status in ('live','scheduled','completed','interrupted')
  ), recent_follows as (
    select follower_user_id,artist_user_id,created_at
    from artist_follows
    where created_at between now()-interval '7 days' and now()
  )
  select count(*)::int as fans,
    count(distinct f.follower_user_id)::int as listeners,
    count(distinct f.artist_user_id)::int as reached,
    count(*) filter(where exists (
      select 1 from recent_sets s where s.artist_user_id=f.artist_user_id
        and f.created_at>=s.starts_at and f.created_at<s.end_time
    ))::int as during,
    (select count(*)::int from saved_tracks where created_at between now()-interval '7 days' and now()) as saves,
    (select count(*)::int from recent_sets where starts_at>=now()-interval '7 days') as sets,
    (select count(distinct artist_user_id)::int from recent_sets where starts_at>=now()-interval '7 days') as artists
  from recent_follows f
`;
