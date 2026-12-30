import { sql } from "kysely";

// Use account IDs from the server session. Never take a public profile or request parameter.
export function artistWeek(userId: string) {
  return sql<{
    sets: number;
    prior_sets: number;
    fans: number;
    prior_fans: number;
    peak: number | null;
    reactions: number | null;
    measured: number;
  }>`
 with slots as (
 select public_id, starts_at >= now()-interval '7 days' as recent from performances
 where artist_user_id=${userId} and starts_at between now()-interval '14 days' and now()
 and status in ('scheduled','live','completed','interrupted')
 ), fan_counts as (
 select count(*) filter(where created_at>=now()-interval '7 days')::int fans,
 count(*) filter(where created_at<now()-interval '7 days')::int prior_fans
 from artist_follows where artist_user_id=${userId}
 and created_at between now()-interval '14 days' and now()
 )
 select count(*) filter(where s.recent)::int sets, count(*) filter(where not s.recent)::int prior_sets,
 (select fans from fan_counts) fans,(select prior_fans from fan_counts) prior_fans,
 max(m.peak) peak,sum(m.reactions)::int reactions,count(m.performance_id)::int measured
 from slots s left join showcase_metrics m on s.recent and m.performance_id=s.public_id`;
}
