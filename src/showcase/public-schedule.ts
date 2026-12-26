import "server-only";

import { type InferResult, sql } from "kysely";
import { jsonArrayFrom, jsonObjectFrom } from "kysely/helpers/postgres";
import { database } from "../db/database";
import { isPublicId } from "../discovery/query";
import { publicArtworkHref } from "../media/public-artwork";
import { publicTrackRows } from "../tracks/public-query";
import { getPublicShowcaseEdition } from "./editions";
import { COMMUNITY_SHOWCASE_ID } from "./lifecycle";
import {
  boundedPerformancePage,
  DAY_MS,
  PERFORMANCE_MAX_PAGE,
  PERFORMANCE_PAGE_SIZE,
  type PerformanceKind,
  performancePage,
} from "./performance-pages";
import { getPerformanceState, type PerformanceState } from "./performance-state";

export const PUBLIC_SCHEDULE_MAX_PAGE = PERFORMANCE_MAX_PAGE;
export const PUBLIC_SCHEDULE_DAYS = 30;
export const PUBLIC_TERMINAL_NOTICE_DAYS = 2;

export type PublicPerformance = {
  id: string;
  editionId: string | null;
  kind: PerformanceKind;
  status: Exclude<PerformanceState, "completed">;
  startsAt: string;
  endsAt: string;
  canEnter: boolean;
  artistPublicId: string | null;
  artistName: string | null;
  artistAvatarUrl?: string;
  trackPublicId: string | null;
  title: string | null;
  durationSeconds: number | null;
  coverUrl?: string;
};

type PublicFilters = {
  artistPublicId?: string;
  followingUserId?: string;
  editionId?: string;
};

function scheduledRows(now: Date, filters: PublicFilters = {}) {
  const cutoff = new Date(now.getTime() - PUBLIC_TERMINAL_NOTICE_DAYS * DAY_MS);
  const horizon = new Date(now.getTime() + PUBLIC_SCHEDULE_DAYS * DAY_MS);
  let query = database
    .selectFrom("performances as performance")
    .innerJoin("profiles as profile", "profile.user_id", "performance.artist_user_id")
    .leftJoin("artist_profiles as artist", "artist.user_id", "profile.user_id")
    .leftJoin("performance_reservations as booking", (join) =>
      join
        .onRef("booking.performance_id", "=", "performance.id")
        .onRef("booking.user_id", "=", "performance.artist_user_id"),
    )
    .leftJoin("showcase_editions as edition", "edition.id", "booking.edition_id")
    .leftJoin("tracks as track", (join) =>
      join
        .onRef("track.id", "=", "performance.track_id")
        .on("track.active", "=", true)
        .on("track.rights_confirmed", "=", true),
    )
    .leftJoin("media_assets as cover", (join) =>
      join
        .onRef("cover.track_id", "=", "track.id")
        .on("cover.kind", "=", "track-cover")
        .on("cover.rights_confirmed", "=", true),
    )
    .leftJoin("media_assets as avatar", (join) =>
      join
        .onRef("avatar.profile_user_id", "=", "profile.user_id")
        .on("avatar.kind", "=", "artist-avatar")
        .on("avatar.rights_confirmed", "=", true),
    )
    .select([
      "performance.public_id as id",
      "performance.status",
      "performance.starts_at as startsAt",
      "performance.ends_at as endsAt",
      "edition.id as editionId",
      "booking.replaced_by_reservation_id as replacementReservationId",
      "profile.public_id as artistPublicId",
      "profile.display_name as displayName",
      "artist.artist_name as artistName",
      "track.public_id as trackPublicId",
      "track.title",
      "track.duration_seconds as durationSeconds",
    ])
    .select(({ eb, or, exists }) => [
      eb("cover.track_id", "is not", null).as("hasCover"),
      eb("avatar.profile_user_id", "is not", null).as("hasAvatar"),
      or([
        eb("artist.artist_name", "is not", null),
        eb("track.id", "is not", null),
        exists(
          publicTrackRows(database)
            .select("tracks.id")
            .where("tracks.user_id", "=", eb.ref("profile.user_id")),
        ),
      ]).as("artistDiscoverable"),
    ])
    .where("performance.showcase_id", "=", COMMUNITY_SHOWCASE_ID)
    .where("performance.starts_at", "<=", horizon)
    .where(({ and, or, eb }) =>
      or([
        and([
          eb("performance.status", "in", ["scheduled", "live"]),
          eb("performance.ends_at", ">", now),
          eb("track.id", "is not", null),
          or([
            eb("booking.id", "is", null),
            and([
              eb("edition.published_at", "is not", null),
              or([
                eb("edition.status", "=", "published"),
                and([
                  eb("edition.status", "=", "cancelled"),
                  eb("performance.starts_at", "<=", now),
                ]),
              ]),
            ]),
          ]),
        ]),
        and([
          eb("performance.status", "in", ["cancelled", "interrupted"]),
          eb("performance.ends_at", ">", cutoff),
          or([
            // An Open Stage assignment is published on the shared lineup immediately.
            eb("booking.id", "is", null),
            and([
              eb("edition.published_at", "is not", null),
              eb("edition.status", "in", ["published", "cancelled"]),
            ]),
          ]),
        ]),
      ]),
    );
  if (filters.artistPublicId)
    query = query.where("profile.public_id", "=", filters.artistPublicId);
  if (filters.followingUserId) {
    const followingUserId = filters.followingUserId;
    query = query.where(({ exists, selectFrom }) =>
      exists(
        selectFrom("artist_follows")
          .select("artist_user_id")
          .whereRef("artist_user_id", "=", "profile.user_id")
          .where("follower_user_id", "=", followingUserId),
      ),
    );
  }
  if (filters.editionId) query = query.where("edition.id", "=", filters.editionId);
  return query;
}

type SelectedScheduleRow = InferResult<ReturnType<typeof scheduledRows>>[number];
type ScheduleRow = Omit<SelectedScheduleRow, "startsAt" | "endsAt"> & {
  startsAt: Date | string;
  endsAt: Date | string;
};

function performanceView(row: ScheduleRow, now: Date): PublicPerformance | undefined {
  const status = getPerformanceState(row, now);
  if (status === "completed") return undefined;
  const playable = status === "scheduled" || status === "live";
  return {
    id: row.id,
    editionId: row.editionId,
    kind: row.editionId ? "scheduled-showcase" : "open-stage",
    status,
    startsAt: new Date(row.startsAt).toISOString(),
    endsAt: new Date(row.endsAt).toISOString(),
    canEnter: status === "live",
    artistPublicId: row.artistDiscoverable ? row.artistPublicId : null,
    artistName: row.artistDiscoverable ? (row.artistName ?? row.displayName) : null,
    ...(playable && row.hasAvatar
      ? { artistAvatarUrl: publicArtworkHref("artist-avatar", row.artistPublicId) }
      : {}),
    trackPublicId: playable ? row.trackPublicId : null,
    title: playable ? row.title : null,
    durationSeconds: playable ? row.durationSeconds : null,
    ...(playable && row.hasCover && row.trackPublicId
      ? { coverUrl: publicArtworkHref("track-cover", row.trackPublicId) }
      : {}),
  };
}

// Only a follow that predates the set should trigger a start notification.
export async function followedLiveSet(userId: string, now = new Date()) {
  const row = await scheduledRows(now)
    .innerJoin("artist_follows as follow", "follow.artist_user_id", "profile.user_id")
    .innerJoin("profiles as viewer", "viewer.user_id", "follow.follower_user_id")
    .where("follow.follower_user_id", "=", userId)
    .whereRef("follow.created_at", "<=", "performance.starts_at")
    .where("performance.status", "in", ["scheduled", "live"])
    .where("performance.starts_at", "<=", now)
    .select("viewer.public_id as viewerId")
    .executeTakeFirst();
  if (!row) return null;
  const item = performanceView(row, now);
  return item?.artistName && item.status === "live"
    ? {
        id: item.id,
        viewerId: row.viewerId,
        artist: item.artistName,
        remainingMs: Date.parse(item.endsAt) - now.getTime(),
      }
    : null;
}

export async function listPublicPerformances(
  { page: requestedPage = 1, ...filters }: PublicFilters & { page?: number } = {},
  now = new Date(),
) {
  const page = boundedPerformancePage(requestedPage);
  const source = scheduledRows(now, filters);
  const listing = source
    .orderBy(sql<number>`case
      when performance.status in ('cancelled', 'interrupted') then 2
      when performance.starts_at <= ${now} then 0
      else 1 end`)
    .orderBy("performance.starts_at")
    .orderBy("performance.public_id")
    .limit(PERFORMANCE_PAGE_SIZE + 1)
    .offset((page - 1) * PERFORMANCE_PAGE_SIZE);
  if (page === 1) {
    const items = (await listing.execute()).flatMap(
      (row) => performanceView(row, now) ?? [],
    );
    return {
      ...performancePage(items, page, now),
      live: items.find((item) => item.status === "live") ?? null,
    };
  }

  const current = source
    .where("performance.status", "in", ["scheduled", "live"])
    .where("performance.starts_at", "<=", now)
    .where("performance.ends_at", ">", now)
    .orderBy("performance.starts_at")
    .orderBy("performance.position")
    .limit(1);
  const result = await database
    .selectNoFrom([
      jsonArrayFrom(listing).as("rows"),
      jsonObjectFrom(current).as("current"),
    ])
    .executeTakeFirstOrThrow();
  return {
    ...performancePage(
      result.rows.flatMap((row) => performanceView(row, now) ?? []),
      page,
      now,
    ),
    live: result.current ? (performanceView(result.current, now) ?? null) : null,
  };
}

export async function getPublicPerformance(publicId: string, now = new Date()) {
  if (!isPublicId(publicId)) return undefined;
  const row = await scheduledRows(now)
    .where("performance.public_id", "=", publicId)
    .executeTakeFirst();
  return row ? performanceView(row, now) : undefined;
}

export async function getPublicEdition(publicId: string, now = new Date(), page = 1) {
  if (!isPublicId(publicId)) return undefined;
  const cutoff = new Date(now.getTime() - PUBLIC_TERMINAL_NOTICE_DAYS * DAY_MS);
  const edition = await getPublicShowcaseEdition(publicId, now, cutoff);
  if (!edition || (!edition.cancelledAt && Date.parse(edition.endsAt) <= now.getTime()))
    return undefined;
  return {
    edition,
    performances: await listPublicPerformances({ editionId: publicId, page }, now),
    serverTimeMs: now.getTime(),
  };
}
