import { sql } from "kysely";

// A retained relationship is one row per (fan, artist). Count it only once,
// including when sets overlap. A time match alone is not proof of attendance.
export const weeklyActivity = sql<{
  fans: number;
  priorFans: number;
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
    (select count(*)::int from artist_follows where created_at>=now()-interval '14 days' and created_at<now()-interval '7 days') as "priorFans",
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

export function percentOf(part: number, whole: number) {
  return whole > 0 && part >= 0 && part <= whole
    ? `${Math.round((1000 * part) / whole) / 10}%`
    : "—";
}

// Report only grouped outcomes for the same rolling signup cohort.
// Repeat performers use complete UTC-independent rolling seven-day windows.
export const weeklyActivation = sql<{
  signups: number;
  uploads: number;
  debut: number;
  connected: number;
  returning: number;
  previous: number;
}>`
 with cohort as (
   select id, "createdAt" as joined from "user"
   where "createdAt" between now()-interval '7 days' and now()
 ), artists as (
   select artist_user_id,
      bool_or(starts_at>=now()-interval '7 days') this_week,
      bool_or(starts_at<now()-interval '7 days') last_week
   from performances
   where starts_at between now()-interval '14 days' and now()
     and status in ('scheduled','live','completed','interrupted')
   group by artist_user_id
 ), actions as (
   select exists (select 1 from tracks t where t.user_id=c.id and t.created_at between c.joined and now()) uploaded,
    a.this_week played,
    exists(select 1 from artist_follows f where f.follower_user_id=c.id and f.created_at between c.joined and now()) followed
   from cohort c left join artists a on c.id=a.artist_user_id
 )
 select count(*)::int signups,
    count(*) filter(where uploaded)::int uploads,
    count(*) filter(where uploaded and played)::int debut,
    count(*) filter(where followed)::int connected,
    (select count(*)::int from artists where last_week and this_week) as "returning",
    (select count(*)::int from artists where last_week) previous
 from actions
`;
