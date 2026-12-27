import "server-only";

import { createHash, randomUUID } from "node:crypto";
import { database, persistDatabase } from "../db/database";
import { publicArtworkHref } from "../media/public-artwork";
import { publicTrackRows } from "../tracks/public-query";
import type { TrackOwner } from "../tracks/repository";
import { findProtectedShowcaseSlotEnd } from "./editions";
import {
  COMMUNITY_SHOWCASE_ID,
  completeElapsedCommunityPerformances,
  lockCommunityShowcase,
  nextCommunityPerformancePosition,
  refreshCommunityPerformanceTimeline,
} from "./lifecycle";
import { getPerformanceState } from "./performance-state";
import type {
  ShowcasePerformanceHistory,
  ShowcasePerformanceView,
  ShowcaseSession,
} from "./types";

const SESSION_LINEUP_LIMIT = 30;

type QueueTrackResult =
  | { status: "queued"; performanceId: string }
  | { status: "already-queued" }
  | { status: "idempotency-conflict" }
  | { status: "protected-slot"; protectedUntil: string }
  | { status: "not-found" };

export async function queueTrackForShowcase(
  user: TrackOwner,
  trackPublicId: string,
  requestId?: string,
): Promise<QueueTrackResult> {
  const inputHash = requestId
    ? createHash("sha256").update(trackPublicId.toLowerCase()).digest("hex")
    : null;
  const result = await database.transaction().execute(async (transaction) => {
    await lockCommunityShowcase(transaction);
    if (requestId) {
      const previous = await transaction
        .selectFrom("performances")
        .select(["id", "queue_input_hash"])
        .where("artist_user_id", "=", user.id)
        .where("queue_request_id", "=", requestId)
        .executeTakeFirst();
      if (previous) {
        return previous.queue_input_hash === inputHash
          ? ({ status: "queued", performanceId: previous.id } as const)
          : ({ status: "idempotency-conflict" } as const);
      }
    }
    const track = await transaction
      .selectFrom("tracks")
      .select(["id", "duration_seconds as durationSeconds"])
      .where("public_id", "=", trackPublicId)
      .where("user_id", "=", user.id)
      .where("active", "=", true)
      .where("rights_confirmed", "=", true)
      .forUpdate()
      .executeTakeFirst();
    if (!track) return { status: "not-found" } as const;

    const now = new Date();
    const existing = await transaction
      .selectFrom("performances")
      .select("id")
      .where("showcase_id", "=", COMMUNITY_SHOWCASE_ID)
      .where("artist_user_id", "=", user.id)
      .where("status", "in", ["scheduled", "live"])
      .where("ends_at", ">", now)
      .executeTakeFirst();
    if (existing) return { status: "already-queued" } as const;

    const lastPerformance = await transaction
      .selectFrom("performances")
      .select("ends_at as endsAt")
      .where("showcase_id", "=", COMMUNITY_SHOWCASE_ID)
      .where("status", "in", ["scheduled", "live"])
      .where("ends_at", ">", now)
      .where(({ not, exists, selectFrom, or, and, eb }) =>
        or([
          not(
            exists(
              selectFrom("performance_reservations")
                .select("performance_id")
                .whereRef("performance_id", "=", "performances.id"),
            ),
          ),
          // Cancelling an edition can release its slots while this recording finishes.
          and([
            eb("performances.starts_at", "<=", now),
            exists(
              selectFrom("performance_reservations as booking")
                .innerJoin(
                  "showcase_editions as edition",
                  "edition.id",
                  "booking.edition_id",
                )
                .select("booking.performance_id")
                .whereRef("booking.performance_id", "=", "performances.id")
                .where("edition.status", "=", "cancelled"),
            ),
          ]),
        ]),
      )
      .orderBy("ends_at", "desc")
      .limit(1)
      .executeTakeFirst();

    const startsAt =
      lastPerformance && new Date(lastPerformance.endsAt) > now
        ? new Date(lastPerformance.endsAt)
        : now;
    const endsAt = new Date(
      startsAt.getTime() + Math.ceil(Number(track.durationSeconds) * 1_000),
    );
    const protectedUntil = await findProtectedShowcaseSlotEnd(
      transaction,
      startsAt,
      endsAt,
    );
    if (protectedUntil) return { status: "protected-slot", protectedUntil } as const;

    await completeElapsedCommunityPerformances(transaction, now);
    const position = await nextCommunityPerformancePosition(transaction);
    const performanceId = randomUUID();

    await transaction
      .insertInto("performances")
      .values({
        id: performanceId,
        public_id: randomUUID(),
        showcase_id: COMMUNITY_SHOWCASE_ID,
        track_id: track.id,
        artist_user_id: user.id,
        position,
        starts_at: startsAt,
        ends_at: endsAt,
        status: startsAt <= now ? "live" : "scheduled",
        queue_request_id: requestId ?? null,
        queue_input_hash: inputHash,
      })
      .executeTakeFirstOrThrow();

    return { status: "queued", performanceId } as const;
  });

  if (result.status === "queued") await persistDatabase();
  return result;
}

export async function getShowcaseSession(now = new Date()): Promise<ShowcaseSession> {
  await refreshCommunityPerformanceTimeline(now);

  const showcase = await database
    .selectFrom("showcases")
    .select("title")
    .where("id", "=", COMMUNITY_SHOWCASE_ID)
    .executeTakeFirstOrThrow();
  const rows = await database
    .selectFrom("performances")
    .innerJoin("tracks", "tracks.id", "performances.track_id")
    .innerJoin("profiles", "profiles.user_id", "performances.artist_user_id")
    .leftJoin(
      "artist_profiles",
      "artist_profiles.user_id",
      "performances.artist_user_id",
    )
    .leftJoin("media_assets as cover", (join) =>
      join
        .onRef("cover.track_id", "=", "tracks.id")
        .on("cover.kind", "=", "track-cover")
        .on("cover.rights_confirmed", "=", true)
        .on("tracks.active", "=", true)
        .on("tracks.rights_confirmed", "=", true),
    )
    .leftJoin("media_assets as avatar", (join) =>
      join
        .onRef("avatar.profile_user_id", "=", "profiles.user_id")
        .on("avatar.kind", "=", "artist-avatar")
        .on("avatar.rights_confirmed", "=", true),
    )
    .select([
      "performances.public_id as id",
      "tracks.title",
      "tracks.public_id as trackPublicId",
      "tracks.duration_seconds as durationSeconds",
      "performances.starts_at as startsAt",
      "performances.ends_at as endsAt",
      "performances.status",
      "profiles.display_name as displayName",
      "profiles.public_id as artistPublicId",
      "artist_profiles.artist_name as artistName",
    ])
    .select(({ eb, and, or, exists }) => [
      eb("cover.track_id", "is not", null).as("hasTrackCover"),
      and([
        eb("avatar.profile_user_id", "is not", null),
        or([
          eb("artist_profiles.artist_name", "is not", null),
          exists(
            publicTrackRows(database)
              .select("tracks.id")
              .where("tracks.user_id", "=", eb.ref("profiles.user_id")),
          ),
        ]),
      ]).as("hasArtistAvatar"),
    ])
    .where("performances.showcase_id", "=", COMMUNITY_SHOWCASE_ID)
    .where("performances.status", "in", ["scheduled", "live"])
    .where("performances.ends_at", ">", now)
    .where("tracks.active", "=", true)
    .where("tracks.rights_confirmed", "=", true)
    .orderBy("performances.starts_at", "asc")
    .orderBy("performances.position", "asc")
    .limit(SESSION_LINEUP_LIMIT)
    .execute();

  const schedule: ShowcasePerformanceView[] = rows.flatMap((row) => {
    const status = getPerformanceState(row, now);
    if (status !== "live" && status !== "scheduled") return [];
    return [
      {
        id: row.id,
        title: row.title,
        artistName: row.artistName ?? row.displayName,
        artistPublicId: row.artistPublicId,
        ...(row.hasTrackCover
          ? { coverUrl: publicArtworkHref("track-cover", row.trackPublicId) }
          : {}),
        ...(row.hasArtistAvatar
          ? { artistAvatarUrl: publicArtworkHref("artist-avatar", row.artistPublicId) }
          : {}),
        durationSeconds: Number(row.durationSeconds),
        startsAt: new Date(row.startsAt).toISOString(),
        endsAt: new Date(row.endsAt).toISOString(),
        status,
      },
    ];
  });
  const current = schedule.find((performance) => performance.status === "live");

  return {
    title: showcase.title,
    track: current
      ? {
          id: current.id,
          title: current.title,
          src: `/api/showcase/performances/${current.id}/audio`,
          durationSeconds: current.durationSeconds,
        }
      : null,
    startedAtMs: current ? Date.parse(current.startsAt) : null,
    serverTimeMs: now.getTime(),
    loop: false,
    schedule,
  };
}

/** A minimal server-side history view. Publication and participation tracking are separate. */
export async function getPerformanceHistory(
  performancePublicId: string,
  now = new Date(),
): Promise<ShowcasePerformanceHistory | undefined> {
  const row = await database
    .selectFrom("performances")
    .select([
      "public_id",
      "showcase_id",
      "starts_at",
      "ends_at",
      "status",
      "interrupted_at",
    ])
    .where("public_id", "=", performancePublicId)
    .executeTakeFirst();
  if (!row) return undefined;

  const endsAt = new Date(row.ends_at);
  const status = getPerformanceState(
    { status: row.status, startsAt: row.starts_at, endsAt },
    now,
  );
  if (status !== "completed" && status !== "cancelled" && status !== "interrupted")
    return undefined;

  return {
    id: row.public_id,
    showcaseId: row.showcase_id,
    startsAt: new Date(row.starts_at).toISOString(),
    endsAt: endsAt.toISOString(),
    status,
    participationEvidence: "unknown",
    ...(row.interrupted_at
      ? { interruptedAt: new Date(row.interrupted_at).toISOString() }
      : {}),
  };
}

function livePerformanceTracks(now: Date, db = database) {
  return db
    .selectFrom("performances")
    .innerJoin("tracks", "tracks.id", "performances.track_id")
    .where("performances.showcase_id", "=", COMMUNITY_SHOWCASE_ID)
    .where("performances.status", "in", ["scheduled", "live"])
    .where("performances.starts_at", "<=", now)
    .where("performances.ends_at", ">", now)
    .where("tracks.active", "=", true)
    .where("tracks.rights_confirmed", "=", true);
}

export async function currentWorldShow(db: typeof database, userId: string, now: Date) {
  const row = await livePerformanceTracks(now, db)
    .innerJoin(
      "profiles as artistProfile",
      "artistProfile.user_id",
      "performances.artist_user_id",
    )
    .select([
      "artistProfile.public_id as artistId",
      "performances.public_id",
      "performances.artist_user_id",
      "performances.starts_at",
      "performances.ends_at",
    ])
    .orderBy("performances.starts_at", "asc")
    .executeTakeFirst();
  return {
    performanceId: row?.public_id,
    artistId: row?.artistId,
    showStart: row ? new Date(row.starts_at).getTime() : undefined,
    showEnd: row ? new Date(row.ends_at).getTime() : undefined,
    performer: row?.artist_user_id === userId,
  };
}

export async function isCurrentVenuePerformer(userId: string, now: Date) {
  return Boolean(
    await livePerformanceTracks(now)
      .select("performances.id")
      .where("performances.artist_user_id", "=", userId)
      .executeTakeFirst(),
  );
}

// The live endpoint only needs the current artist for its server-side role
// check. Never put this identifier in a client payload.
export async function liveSignalArtist(id: string, now = new Date()) {
  return livePerformanceTracks(now)
    .where("performances.public_id", "=", id)
    .select("performances.artist_user_id")
    .executeTakeFirst();
}

export async function canBroadcastLivePerformance(
  performancePublicId: string,
  userId: string,
  now = new Date(),
) {
  const performance = await livePerformanceTracks(now)
    .select("performances.id")
    .where("performances.public_id", "=", performancePublicId)
    .where("performances.artist_user_id", "=", userId)
    .executeTakeFirst();
  return Boolean(performance);
}

export async function getLivePerformanceAudio(
  performancePublicId: string,
  now = new Date(),
) {
  return livePerformanceTracks(now)
    .where("performances.public_id", "=", performancePublicId)
    .select([
      "tracks.public_id as publicId",
      "tracks.storage_key as storageKey",
      "tracks.mime_type as mimeType",
      "tracks.file_size as fileSize",
    ])
    .executeTakeFirst();
}
