import "server-only";

import { sql } from "kysely";
import { jsonArrayFrom } from "kysely/helpers/postgres";
import { database } from "../db/database";
import { publicArtworkHref } from "../media/public-artwork";
import { COMMUNITY_SHOWCASE_ID } from "./lifecycle";
import {
  boundedPerformancePage,
  DAY_MS,
  PERFORMANCE_PAGE_SIZE,
  type PerformanceKind,
  performancePage,
} from "./performance-pages";
import { getPerformanceState, type PerformanceState } from "./performance-state";

export const ARTIST_HISTORY_DAYS = 90;

export type ArtistPerformance = {
  id: string;
  editionId: string | null;
  editionTitle: string | null;
  kind: PerformanceKind;
  status: PerformanceState;
  startsAt: string;
  endsAt: string;
  trackPublicId: string | null;
  title: string | null;
  coverUrl?: string;
  reservationId: string | null;
  replacementReservationId: string | null;
  cancelledAt: string | null;
  interruptedAt: string | null;
  participationEvidence: "unknown";
};

function artistHistoryRows(userId: string, now: Date, kind?: PerformanceKind) {
  const cutoff = new Date(now.getTime() - ARTIST_HISTORY_DAYS * DAY_MS);
  let query = database
    .selectFrom("performances as performance")
    .leftJoin("performance_reservations as booking", (join) =>
      join
        .onRef("booking.performance_id", "=", "performance.id")
        .onRef("booking.user_id", "=", "performance.artist_user_id"),
    )
    .leftJoin("performance_reservations as replacement", (join) =>
      join
        .onRef("replacement.id", "=", "booking.replaced_by_reservation_id")
        .onRef("replacement.user_id", "=", "booking.user_id"),
    )
    .where("performance.showcase_id", "=", COMMUNITY_SHOWCASE_ID)
    .where("performance.artist_user_id", "=", userId)
    .where("performance.ends_at", ">", cutoff);
  if (kind)
    query = query.where("booking.id", kind === "open-stage" ? "is" : "is not", null);
  return query;
}

function iso(value: Date | string | null) {
  return value === null ? null : new Date(value).toISOString();
}

export async function listMyPerformances(
  userId: string,
  { page: requestedPage = 1, kind }: { page?: number; kind?: PerformanceKind } = {},
  now = new Date(),
) {
  const page = boundedPerformancePage(requestedPage);
  const history = artistHistoryRows(userId, now, kind);
  // Keep SQL rollups in the same order of precedence as getPerformanceState.
  const state = sql<PerformanceState>`case
    when performance.status = 'cancelled' and replacement.public_id is not null then 'rescheduled'
    when performance.status in ('cancelled', 'interrupted', 'completed') then performance.status
    when performance.ends_at <= ${now} then 'completed'
    when performance.starts_at <= ${now} then 'live'
    else 'scheduled'
  end`;
  const rows = history
    .leftJoin("showcase_editions as edition", "edition.id", "booking.edition_id")
    .leftJoin("tracks as track", (join) =>
      join
        .onRef("track.id", "=", "performance.track_id")
        .onRef("track.user_id", "=", "performance.artist_user_id"),
    )
    .leftJoin("media_assets as cover", (join) =>
      join
        .onRef("cover.track_id", "=", "track.id")
        .on("cover.kind", "=", "track-cover")
        .on("cover.rights_confirmed", "=", true)
        .on("track.active", "=", true)
        .on("track.rights_confirmed", "=", true),
    )
    .select([
      "performance.public_id as id",
      "performance.status",
      "performance.starts_at as startsAt",
      "performance.ends_at as endsAt",
      "performance.interrupted_at as interruptedAt",
      "edition.id as editionId",
      "edition.title as editionTitle",
      "track.public_id as trackPublicId",
      "track.title",
      "booking.public_id as reservationId",
      "replacement.public_id as replacementReservationId",
    ])
    .select(({ eb, fn }) => [
      eb("cover.track_id", "is not", null).as("hasCover"),
      fn.coalesce("booking.cancelled_at", "performance.cancelled_at").as("cancelledAt"),
    ])
    .orderBy(
      sql<number>`case ${state} when 'live' then 0 when 'scheduled' then 1 else 2 end`,
    )
    .orderBy(
      sql<Date | null>`case when ${state} = 'scheduled' then performance.starts_at end`,
      "asc",
    )
    .orderBy("performance.starts_at", "desc")
    .orderBy("performance.public_id")
    .limit(PERFORMANCE_PAGE_SIZE + 1)
    .offset((page - 1) * PERFORMANCE_PAGE_SIZE);
  const groups = history
    .select([state.as("state"), sql<number>`count(*)::integer`.as("total")])
    .groupBy("state");
  // Fetch the bounded page and counts in one snapshot, including when the page is empty.
  const payload = await database
    .selectNoFrom([jsonArrayFrom(rows).as("rows"), jsonArrayFrom(groups).as("groups")])
    .executeTakeFirstOrThrow();
  const items = payload.rows.map(
    (row): ArtistPerformance => ({
      id: row.id,
      editionId: row.editionId,
      editionTitle: row.editionTitle,
      kind: row.reservationId ? "scheduled-showcase" : "open-stage",
      status: getPerformanceState(row, now),
      startsAt: new Date(row.startsAt).toISOString(),
      endsAt: new Date(row.endsAt).toISOString(),
      trackPublicId: row.trackPublicId,
      title: row.title,
      ...(row.hasCover && row.trackPublicId
        ? { coverUrl: publicArtworkHref("track-cover", row.trackPublicId) }
        : {}),
      reservationId: row.reservationId,
      replacementReservationId: row.replacementReservationId,
      cancelledAt: iso(row.cancelledAt),
      interruptedAt: iso(row.interruptedAt),
      participationEvidence: "unknown",
    }),
  );
  const counts: Record<PerformanceState, number> = {
    scheduled: 0,
    live: 0,
    completed: 0,
    cancelled: 0,
    interrupted: 0,
    rescheduled: 0,
  };
  for (const group of payload.groups) counts[group.state] = group.total;
  return { ...performancePage(items, page, now), counts };
}
