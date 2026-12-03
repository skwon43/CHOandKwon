import { randomUUID } from "node:crypto";
import { readdir, readFile } from "node:fs/promises";
import { afterAll, beforeEach, expect, test, vi } from "vitest";
import {
  GET as getPerformanceAudio,
  HEAD as headPerformanceAudio,
} from "../src/app/api/showcase/performances/[publicId]/audio/route";
import { database } from "../src/db/database";
import type { PerformanceTable } from "../src/db/types";
import {
  canBroadcastLivePerformance,
  getPerformanceHistory,
  getShowcaseSession,
  queueTrackForShowcase,
} from "../src/showcase/repository";
import { serveTrackAudio } from "../src/tracks/audio-response";
import { deleteTrack, updateTrack } from "../src/tracks/repository";

vi.mock("server-only", () => ({}));

vi.mock("../src/db/database", async () => {
  const { PGlite } = await import("@electric-sql/pglite");
  const { Kysely, PGliteDialect } = await import("kysely");
  const pglite = new PGlite();
  const directory = "src/db/migrations";
  const files = (await readdir(directory))
    .filter((name) => name.endsWith(".sql"))
    .sort();
  for (const file of files)
    await pglite.exec(await readFile(`${directory}/${file}`, "utf8"));
  return {
    database: new Kysely({ dialect: new PGliteDialect({ pglite }) }),
    persistDatabase: async () => {},
  };
});

vi.mock("../src/tracks/audio-response", () => ({
  serveTrackAudio: vi.fn(() => new Response(null, { status: 206 })),
}));

const past = new Date("2026-01-01T12:00:00.000Z");
const pastEnd = new Date("2026-01-01T12:01:00.000Z");
const metadata = {
  title: "Renamed track",
  contentType: "human",
  rightsConfirmed: true,
} as const;

beforeEach(async () => {
  await database.deleteFrom("performances").execute();
  vi.mocked(serveTrackAudio).mockClear();
});

afterAll(() => database.destroy());

async function seedTrack() {
  const user = { id: randomUUID() };
  const track = { id: randomUUID(), publicId: randomUUID() };
  const now = new Date();
  await database
    .insertInto("user")
    .values({
      id: user.id,
      name: "Account name",
      email: `${user.id}@example.test`,
      emailVerified: false,
      image: null,
      createdAt: now,
      updatedAt: now,
    })
    .execute();
  await database
    .insertInto("profiles")
    .values({
      user_id: user.id,
      public_id: randomUUID(),
      display_name: "Public name",
      location: null,
      time_zone: "UTC",
      preferred_locale: "en",
    })
    .execute();
  await database
    .insertInto("artist_profiles")
    .values({ user_id: user.id, artist_name: "Original artist name", bio: null })
    .execute();
  await database
    .insertInto("tracks")
    .values({
      id: track.id,
      public_id: track.publicId,
      user_id: user.id,
      title: "Original track title",
      description: null,
      original_filename: "private-fixture.wav",
      storage_key: `${track.id}.wav`,
      mime_type: "audio/wav",
      file_size: 1_024,
      duration_seconds: 600,
      content_type: "human",
      rights_confirmed: true,
      active: true,
    })
    .execute();
  return { user, track };
}

async function seedPerformance({
  userId,
  trackId,
  status,
  position = 1,
  startsAt = past,
  endsAt = pastEnd,
}: {
  userId: string;
  trackId: string;
  status: PerformanceTable["status"];
  position?: number;
  startsAt?: Date;
  endsAt?: Date;
}) {
  const id = randomUUID();
  const publicId = randomUUID();
  await database
    .insertInto("performances")
    .values({
      id,
      public_id: publicId,
      showcase_id: "community",
      track_id: trackId,
      artist_user_id: userId,
      position,
      starts_at: startsAt,
      ends_at: endsAt,
      status,
    })
    .execute();
  return { id, publicId, startsAt, endsAt };
}

function history(
  performance: Awaited<ReturnType<typeof seedPerformance>>,
  status: "completed" | "cancelled",
) {
  return {
    id: performance.publicId,
    showcaseId: "community",
    startsAt: performance.startsAt.toISOString(),
    endsAt: performance.endsAt.toISOString(),
    status,
    participationEvidence: "unknown",
  };
}

function audioCall(id: string, method: "GET" | "HEAD" = "GET") {
  const request = new Request(
    `http://localhost/api/showcase/performances/${id}/audio`,
    {
      method,
    },
  );
  const route = method === "GET" ? getPerformanceAudio : headPerformanceAudio;
  return route(request, { params: Promise.resolve({ publicId: id }) });
}

test.each(["scheduled", "live"] as const)(
  "interprets elapsed %s data without a prior session poll and preserves its IDs on track deletion",
  async (status) => {
    const { user, track } = await seedTrack();
    const performance = await seedPerformance({
      userId: user.id,
      trackId: track.id,
      status,
    });
    const cancelled = await seedPerformance({
      userId: user.id,
      trackId: track.id,
      status: "cancelled",
      position: 2,
    });
    expect(
      await getPerformanceHistory(
        performance.publicId,
        new Date(pastEnd.getTime() - 1),
      ),
    ).toBeUndefined();
    expect(await getPerformanceHistory(performance.publicId, pastEnd)).toEqual(
      history(performance, "completed"),
    );
    expect(await getPerformanceHistory(cancelled.publicId, pastEnd)).toEqual(
      history(cancelled, "cancelled"),
    );
    expect((await audioCall(performance.publicId)).status).toBe(404);
    expect(serveTrackAudio).not.toHaveBeenCalled();

    expect(await updateTrack(user, track.publicId, metadata)).toMatchObject({
      status: "updated",
    });
    await database
      .updateTable("artist_profiles")
      .set({ artist_name: "Renamed artist" })
      .where("user_id", "=", user.id)
      .execute();
    expect(await getPerformanceHistory(performance.publicId)).toEqual(
      history(performance, "completed"),
    );

    expect(await deleteTrack(user, track.publicId)).toMatchObject({
      status: "deleted",
    });
    const after = await database
      .selectFrom("performances")
      .select(["id", "public_id", "track_id", "status"])
      .orderBy("position")
      .execute();
    expect(after).toEqual([
      {
        id: performance.id,
        public_id: performance.publicId,
        track_id: null,
        status: "completed",
      },
      {
        id: cancelled.id,
        public_id: cancelled.publicId,
        track_id: null,
        status: "cancelled",
      },
    ]);
    expect(await getPerformanceHistory(performance.publicId)).toEqual(
      history(performance, "completed"),
    );
    expect(await getPerformanceHistory(cancelled.publicId)).toEqual(
      history(cancelled, "cancelled"),
    );
    expect((await audioCall(performance.publicId, "HEAD")).status).toBe(404);
    expect(await canBroadcastLivePerformance(performance.publicId, user.id)).toBe(
      false,
    );
    expect(serveTrackAudio).not.toHaveBeenCalled();
  },
);

test.each(["scheduled", "live"] as const)(
  "preserves normal deletion and withdrawal restrictions on a %s performance",
  async (status) => {
    const { user, track } = await seedTrack();
    const startsAt = new Date(Date.now() + (status === "live" ? -20_000 : 20_000));
    const performance = await seedPerformance({
      userId: user.id,
      trackId: track.id,
      status,
      startsAt,
      endsAt: new Date(startsAt.getTime() + 600_000),
    });
    expect(await getPerformanceHistory(performance.publicId)).toBeUndefined();
    expect(await deleteTrack(user, track.publicId)).toEqual({ status: "in-showcase" });
    expect(
      await updateTrack(user, track.publicId, { ...metadata, rightsConfirmed: false }),
    ).toEqual({ status: "in-showcase" });
    expect((await audioCall(performance.publicId)).status).toBe(
      status === "live" ? 206 : 404,
    );
    expect(await canBroadcastLivePerformance(performance.publicId, user.id)).toBe(
      status === "live",
    );
    expect(await canBroadcastLivePerformance(performance.publicId, randomUUID())).toBe(
      false,
    );
  },
);

test.each(["queue-first", "delete-first"] as const)(
  "keeps history consistent during simultaneous queue, delete and session activity (%s)",
  async (order) => {
    const { user, track } = await seedTrack();
    const old = await seedPerformance({
      userId: user.id,
      trackId: track.id,
      status: "live",
    });
    const queue = () => queueTrackForShowcase(user, track.publicId);
    const remove = () => deleteTrack(user, track.publicId);
    const actions = { queue, remove };
    const operations =
      order === "queue-first"
        ? (["queue", "queue", "remove"] as const)
        : (["remove", "queue", "queue"] as const);
    const [first, second, third] = await Promise.all([
      ...operations.map((operation) => actions[operation]()),
      getShowcaseSession(),
    ]);
    const rows = await database
      .selectFrom("performances")
      .select(["id", "track_id", "status", "public_id", "position"])
      .orderBy("position")
      .execute();
    expect(rows[0]).toMatchObject({
      id: old.id,
      public_id: old.publicId,
      status: "completed",
    });
    expect(await getPerformanceHistory(old.publicId)).toEqual(
      history(old, "completed"),
    );
    if (order === "queue-first") {
      expect(first).toMatchObject({ status: "queued" });
      expect(second).toEqual({ status: "already-queued" });
      expect(third).toEqual({ status: "in-showcase" });
      expect(rows).toHaveLength(2);
      expect(rows[1]).toMatchObject({
        track_id: track.id,
        status: "live",
        position: 2,
      });
      expect(rows[1].public_id).not.toBe(old.publicId);
    } else {
      expect(first).toMatchObject({ status: "deleted" });
      expect(second).toEqual({ status: "not-found" });
      expect(third).toEqual({ status: "not-found" });
      expect(rows).toHaveLength(1);
      expect(rows[0].track_id).toBeNull();
    }
  },
);
