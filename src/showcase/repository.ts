import "server-only";

import { randomUUID } from "node:crypto";
import { database, persistDatabase } from "../db/database";
import type { TrackOwner } from "../tracks/repository";
import type { ShowcasePerformanceView, ShowcaseSession } from "./types";

const COMMUNITY_SHOWCASE_ID = "community";

type QueueTrackResult =
  | { status: "queued"; performanceId: string }
  | { status: "already-queued" }
  | { status: "not-found" };

export async function queueTrackForShowcase(
  user: TrackOwner,
  trackPublicId: string,
): Promise<QueueTrackResult> {
  const result = await database.transaction().execute(async (transaction) => {
    await transaction
      .selectFrom("showcases")
      .select("id")
      .where("id", "=", COMMUNITY_SHOWCASE_ID)
      .forUpdate()
      .executeTakeFirstOrThrow();

    const now = new Date();
    await transaction
      .updateTable("performances")
      .set({ status: "completed", updated_at: now })
      .where("showcase_id", "=", COMMUNITY_SHOWCASE_ID)
      .where("status", "in", ["scheduled", "live"])
      .where("ends_at", "<=", now)
      .execute();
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

    const existing = await transaction
      .selectFrom("performances")
      .select("id")
      .where("showcase_id", "=", COMMUNITY_SHOWCASE_ID)
      .where("artist_user_id", "=", user.id)
      .where("status", "in", ["scheduled", "live"])
      .executeTakeFirst();
    if (existing) return { status: "already-queued" } as const;

    const lastPerformance = await transaction
      .selectFrom("performances")
      .select("ends_at as endsAt")
      .where("showcase_id", "=", COMMUNITY_SHOWCASE_ID)
      .where("status", "in", ["scheduled", "live"])
      .orderBy("ends_at", "desc")
      .limit(1)
      .executeTakeFirst();
    const lastPosition = await transaction
      .selectFrom("performances")
      .select("position")
      .where("showcase_id", "=", COMMUNITY_SHOWCASE_ID)
      .orderBy("position", "desc")
      .limit(1)
      .executeTakeFirst();

    const startsAt =
      lastPerformance && new Date(lastPerformance.endsAt) > now
        ? new Date(lastPerformance.endsAt)
        : now;
    const endsAt = new Date(
      startsAt.getTime() + Math.ceil(Number(track.durationSeconds) * 1_000),
    );
    const performanceId = randomUUID();

    await transaction
      .insertInto("performances")
      .values({
        id: performanceId,
        public_id: randomUUID(),
        showcase_id: COMMUNITY_SHOWCASE_ID,
        track_id: track.id,
        artist_user_id: user.id,
        position: (lastPosition?.position ?? 0) + 1,
        starts_at: startsAt,
        ends_at: endsAt,
        status: startsAt <= now ? "live" : "scheduled",
      })
      .executeTakeFirstOrThrow();

    return { status: "queued", performanceId } as const;
  });

  if (result.status === "queued") await persistDatabase();
  return result;
}

export async function getShowcaseSession(now = new Date()): Promise<ShowcaseSession> {
  const completed = await database
    .updateTable("performances")
    .set({ status: "completed", updated_at: now })
    .where("showcase_id", "=", COMMUNITY_SHOWCASE_ID)
    .where("status", "in", ["scheduled", "live"])
    .where("ends_at", "<=", now)
    .execute();

  const started = await database
    .updateTable("performances")
    .set({ status: "live", updated_at: now })
    .where("showcase_id", "=", COMMUNITY_SHOWCASE_ID)
    .where("status", "=", "scheduled")
    .where("starts_at", "<=", now)
    .where("ends_at", ">", now)
    .execute();

  if (
    completed.some((entry) => Number(entry.numUpdatedRows) > 0) ||
    started.some((entry) => Number(entry.numUpdatedRows) > 0)
  ) {
    await persistDatabase();
  }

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
    .select([
      "performances.public_id as id",
      "tracks.title",
      "tracks.duration_seconds as durationSeconds",
      "performances.starts_at as startsAt",
      "performances.ends_at as endsAt",
      "performances.status",
      "profiles.display_name as displayName",
      "profiles.public_id as artistPublicId",
      "artist_profiles.artist_name as artistName",
    ])
    .where("performances.showcase_id", "=", COMMUNITY_SHOWCASE_ID)
    .where("performances.status", "in", ["scheduled", "live"])
    .where("performances.ends_at", ">", now)
    .orderBy("performances.position", "asc")
    .execute();

  const schedule: ShowcasePerformanceView[] = rows.map((row) => ({
    id: row.id,
    title: row.title,
    artistName: row.artistName ?? row.displayName,
    artistPublicId: row.artistPublicId,
    durationSeconds: Number(row.durationSeconds),
    startsAt: new Date(row.startsAt).toISOString(),
    endsAt: new Date(row.endsAt).toISOString(),
    status: row.status === "live" ? "live" : "scheduled",
  }));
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

export async function canBroadcastLivePerformance(
  performancePublicId: string,
  userId: string,
  now = new Date(),
) {
  const performance = await database
    .selectFrom("performances")
    .select("id")
    .where("public_id", "=", performancePublicId)
    .where("showcase_id", "=", COMMUNITY_SHOWCASE_ID)
    .where("artist_user_id", "=", userId)
    .where("status", "in", ["scheduled", "live"])
    .where("starts_at", "<=", now)
    .where("ends_at", ">", now)
    .executeTakeFirst();
  return Boolean(performance);
}

export async function getLivePerformanceAudio(
  performancePublicId: string,
  now = new Date(),
) {
  return database
    .selectFrom("performances")
    .innerJoin("tracks", "tracks.id", "performances.track_id")
    .select([
      "tracks.public_id as publicId",
      "tracks.storage_key as storageKey",
      "tracks.mime_type as mimeType",
      "tracks.file_size as fileSize",
    ])
    .where("performances.public_id", "=", performancePublicId)
    .where("performances.showcase_id", "=", COMMUNITY_SHOWCASE_ID)
    .where("performances.status", "in", ["scheduled", "live"])
    .where("performances.starts_at", "<=", now)
    .where("performances.ends_at", ">", now)
    .where("tracks.active", "=", true)
    .where("tracks.rights_confirmed", "=", true)
    .executeTakeFirst();
}
