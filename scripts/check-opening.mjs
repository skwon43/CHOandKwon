// Opt-in pre-show checks. No accounts, reports or message bodies leave the DB.
export async function checkOpening(client, pass, fail) {
  const {
    rows: [row],
  } = await client.query(`
    with active_content as (
      select expires_at from public.showcase_content_operators
      where granted_at <= statement_timestamp() and (expires_at is null or expires_at > statement_timestamp())
    )
    select
      exists(select 1 from public.showcase_operators where granted_at <= statement_timestamp()
        and (expires_at is null or expires_at > statement_timestamp())) as stage,
      exists(select 1 from active_content) as moderator,
      exists(select 1 from active_content where expires_at is null or expires_at > statement_timestamp() + interval '1 hour') as covered,
      exists(select 1 from public.venue_retention_status where trigger_kind='scheduled'
        and completed_at between statement_timestamp()-interval '26 hours' and statement_timestamp()
        and not batch_limit_reached) as cleaned,
      not exists(select 1 from public.world_chat_messages where sent_at <= statement_timestamp()-interval '48 hours') as fresh,
      count(*) filter(where status='received')::int as waiting,
      count(*) filter(where status='reviewing')::int as reviewing
    from public.world_venue_reports where status in ('received','reviewing')`);
  if (row.stage) pass("stage access", "active grant found");
  else fail("stage access", "assign a stage operator before opening");
  const backlog = `${row.waiting} waiting, ${row.reviewing} under review`;
  if (!row.moderator) fail("report access", `no active content grant (${backlog})`);
  else if (!row.covered)
    fail("report access", `review access ends within one hour (${backlog})`);
  else
    pass(
      "report access",
      `one-hour grant present (${backlog}). Confirm human availability.`,
    );
  if (!row.cleaned)
    fail("scheduled cleanup", "verify the last 26 hours and the batch limit");
  else pass("scheduled cleanup", "uncapped run within 26 hours");
  if (!row.fresh) fail("public chat", "messages remain after 48 hours");
  else pass("public chat", "no messages older than 48 hours");
}
