import { randomUUID } from "node:crypto";
import { readdir, readFile } from "node:fs/promises";
import { afterAll, afterEach, beforeEach, expect, test, vi } from "vitest";
import { GET as myPerformances } from "../src/app/api/showcase/my-performances/route";
import { GET as schedule } from "../src/app/api/showcase/schedule/route";
import { database } from "../src/db/database";
import type { PerformanceTable } from "../src/db/types";
import { listMyPerformances } from "../src/showcase/artist-performances";
import { listPublicShowcaseEditions } from "../src/showcase/editions";
import {
  getPublicEdition,
  getPublicPerformance,
  listPublicPerformances,
} from "../src/showcase/public-schedule";
import {
  getLivePerformanceAudio,
  getShowcaseSession,
} from "../src/showcase/repository";

vi.mock("server-only", () => ({}));
vi.mock("../src/auth/server", () => ({
  getSession: async (headers: Headers) => {
    const id = headers.get("x-fixture-user");
    return id ? { user: { id } } : undefined;
  },
}));
vi.mock("../src/db/database", async () => {
  const { PGlite } = await import("@electric-sql/pglite");
  const { Kysely, PGliteDialect } = await import("kysely");
  const pglite = new PGlite();
  const directory = "src/db/migrations";
  for (const file of (await readdir(directory))
    .filter((name) => name.endsWith(".sql"))
    .sort())
    await pglite.exec(await readFile(`${directory}/${file}`, "utf8"));
  return {
    database: new Kysely({ dialect: new PGliteDialect({ pglite }) }),
    persistDatabase: async () => {},
  };
});

const epoch = Date.parse("2033-06-02T00:00:00.000Z");
const at = (seconds: number) => new Date(epoch + seconds * 1_000);
const day = 86_400;
let position = 0;

beforeEach(async () => {
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.setSystemTime(at(0));
  position = 0;
  await database.deleteFrom("performance_reservations").execute();
  await database.deleteFrom("performance_slots").execute();
  await database.deleteFrom("showcase_editions").execute();
  await database.deleteFrom("performances").execute();
  await database.deleteFrom("user").execute();
});
afterEach(() => vi.useRealTimers());
afterAll(() => database.destroy());

async function seedArtist(
  name = "Fixture Artist",
  trackTitle = "Fixture Song",
  active = true,
) {
  const id = randomUUID();
  const publicId = randomUUID();
  const trackId = randomUUID();
  const trackPublicId = randomUUID();
  await database
    .insertInto("user")
    .values({
      id,
      name,
      email: `${id}@example.test`,
      emailVerified: false,
      createdAt: at(0),
      updatedAt: at(0),
    })
    .execute();
  await database
    .insertInto("profiles")
    .values({
      user_id: id,
      public_id: publicId,
      display_name: name,
      time_zone: "America/New_York",
      preferred_locale: "en",
    })
    .execute();
  await database
    .insertInto("tracks")
    .values({
      id: trackId,
      user_id: id,
      public_id: trackPublicId,
      title: trackTitle,
      original_filename: "private-fixture.wav",
      storage_key: `private/${trackId}.wav`,
      mime_type: "audio/wav",
      file_size: 1024,
      duration_seconds: 30,
      content_type: "human",
      rights_confirmed: true,
      active,
    })
    .execute();
  await database
    .insertInto("media_assets")
    .values({
      kind: "track-cover",
      owner_user_id: id,
      profile_user_id: null,
      track_id: trackId,
      storage_key: `private/${trackId}.webp`,
      storage_backend: "local",
      mime_type: "image/webp",
      width: 1024,
      height: 1024,
      byte_size: 1024,
      rights_confirmed: true,
    })
    .execute();
  return { id, publicId, trackId, trackPublicId };
}

async function seedEdition(
  start: number,
  end: number,
  status: "draft" | "published" | "cancelled" = "published",
) {
  const id = randomUUID();
  await database
    .insertInto("showcase_editions")
    .values({
      id,
      showcase_id: "community",
      title: "Fixture Showcase",
      description: null,
      starts_at: at(start),
      ends_at: at(end),
      time_zone: "Asia/Seoul",
      status,
      published_at: status === "draft" ? null : at(start - day),
      cancelled_at: status === "cancelled" ? at(start - 60) : null,
    })
    .execute();
  return id;
}

async function seedPerformance(
  artist: Awaited<ReturnType<typeof seedArtist>>,
  start: number,
  {
    rawStatus = "scheduled",
    editionId,
    replacementId,
  }: {
    rawStatus?: PerformanceTable["status"];
    editionId?: string;
    replacementId?: string;
  } = {},
) {
  const id = randomUUID();
  const publicId = randomUUID();
  await database
    .insertInto("performances")
    .values({
      id,
      public_id: publicId,
      showcase_id: "community",
      track_id: artist.trackId,
      artist_user_id: artist.id,
      position: ++position,
      starts_at: at(start),
      ends_at: at(start + 30),
      status: rawStatus,
      cancelled_at: rawStatus === "cancelled" ? at(start - 600) : null,
      interrupted_at: rawStatus === "interrupted" ? at(start + 5) : null,
      queue_request_id: null,
      queue_input_hash: null,
    })
    .execute();

  const bookingId = editionId ? randomUUID() : null;
  const bookingPublicId = editionId ? randomUUID() : null;
  if (editionId && bookingId && bookingPublicId) {
    const slotId = randomUUID();
    await database
      .insertInto("performance_slots")
      .values({
        id: slotId,
        edition_id: editionId,
        starts_at: at(start),
        ends_at: at(start + 35),
      })
      .execute();
    await database
      .insertInto("performance_reservations")
      .values({
        id: bookingId,
        public_id: bookingPublicId,
        edition_id: editionId,
        slot_id: slotId,
        user_id: artist.id,
        track_id: artist.trackId,
        performance_id: id,
        status: rawStatus === "cancelled" ? "cancelled" : "confirmed",
        reserved_at: at(start - 1_200),
        starts_at: at(start),
        ends_at: at(start + 30),
        cancelled_at: rawStatus === "cancelled" ? at(start - 600) : null,
        request_id: randomUUID(),
        request_hash: "a".repeat(64),
        policy_version: "fixture",
        replaced_by_reservation_id: replacementId ?? null,
      })
      .execute();
  }
  return { publicId, bookingId, bookingPublicId };
}

test("the public schedule uses the live UTC boundary and shares performance IDs with playback", async () => {
  const liveArtist = await seedArtist("Midnight artist", "Live song");
  const futureArtist = await seedArtist("Tomorrow artist", "Future song");
  const finishedArtist = await seedArtist();
  const hiddenArtist = await seedArtist(
    "Unavailable artist",
    "Unavailable track",
    false,
  );
  const live = await seedPerformance(liveArtist, 0);
  const future = await seedPerformance(futureArtist, 120);
  const finished = await seedPerformance(finishedArtist, -30, { rawStatus: "live" });
  const hidden = await seedPerformance(hiddenArtist, 160);

  expect((await listPublicPerformances()).items).toMatchObject([
    {
      id: live.publicId,
      startsAt: at(0).toISOString(),
      status: "live",
      canEnter: true,
      artistPublicId: liveArtist.publicId,
      title: "Live song",
      coverUrl: `/api/media/track-cover/${liveArtist.trackPublicId}`,
    },
    { id: future.publicId, status: "scheduled", canEnter: false, title: "Future song" },
  ]);
  expect((await getShowcaseSession(at(0))).track?.id).toBe(live.publicId);
  expect(await listPublicPerformances({ page: 2 })).toMatchObject({
    items: [],
    live: { id: live.publicId, status: "live" },
  });
  expect(await getPublicPerformance(finished.publicId)).toBeUndefined();
  expect(await getPublicPerformance(hidden.publicId)).toBeUndefined();
  expect(await getPublicPerformance(live.publicId, at(-1))).toMatchObject({
    status: "scheduled",
    canEnter: false,
  });
  expect(await getPublicPerformance(live.publicId, at(30))).toBeUndefined();
  expect(await getPublicPerformance("invalid")).toBeUndefined();
});

test("public terminal notices use the original end and omit track details after cancellation or rights withdrawal", async () => {
  const owner = await seedArtist("Private after withdrawal", "Withdrawn song");
  const published = await seedEdition(-3 * day, day);
  const draft = await seedEdition(day, 2 * day, "draft");
  const alreadyExpired = await seedPerformance(owner, -2 * day - 30, {
    rawStatus: "cancelled",
    editionId: published,
  });
  const interrupted = await seedPerformance(owner, -180, {
    rawStatus: "interrupted",
    editionId: published,
  });
  const present = await seedPerformance(owner, 600, {
    rawStatus: "cancelled",
    editionId: published,
  });
  const inDraft = await seedPerformance(owner, day + 500, {
    rawStatus: "cancelled",
    editionId: draft,
  });
  const cancelledOpenStage = await seedPerformance(owner, 800, {
    rawStatus: "cancelled",
  });
  const successor = await seedPerformance(owner, 900, { editionId: published });
  if (!successor.bookingId) throw new Error("Missing fixture reservation.");
  const prior = await seedPerformance(owner, 700, {
    rawStatus: "cancelled",
    editionId: published,
    replacementId: successor.bookingId,
  });
  await database
    .updateTable("tracks")
    .set({ active: false, rights_confirmed: false, rights_withdrawn_at: at(0) })
    .where("id", "=", owner.trackId)
    .execute();

  expect(
    (await listPublicPerformances()).items.map(({ id, status }) => ({ id, status })),
  ).toEqual([
    { id: interrupted.publicId, status: "interrupted" },
    { id: present.publicId, status: "cancelled" },
    { id: prior.publicId, status: "rescheduled" },
    { id: cancelledOpenStage.publicId, status: "cancelled" },
  ]);
  for (const id of [alreadyExpired.publicId, inDraft.publicId, successor.publicId])
    expect(await getPublicPerformance(id)).toBeUndefined();
  expect(await getPublicPerformance(cancelledOpenStage.publicId)).toMatchObject({
    kind: "open-stage",
    status: "cancelled",
    canEnter: false,
    trackPublicId: null,
  });
  expect(
    await getPublicPerformance(cancelledOpenStage.publicId, at(830 + 2 * day)),
  ).toBeUndefined();
  const receipt = await getPublicPerformance(present.publicId);
  expect(receipt).toMatchObject({
    artistPublicId: null,
    title: null,
    trackPublicId: null,
    canEnter: false,
  });
  for (const restricted of [
    owner.id,
    owner.trackId,
    owner.trackPublicId,
    "Withdrawn song",
    "storage",
    "reservationId",
  ])
    expect(JSON.stringify(receipt)).not.toContain(restricted);
  expect(await getLivePerformanceAudio(present.publicId, at(605))).toBeUndefined();
});

test("stable public edition links work beyond the bounded overview and retain recent cancellation only", async () => {
  await database
    .insertInto("showcase_editions")
    .values(
      Array.from({ length: 50 }, (_, index) => ({
        id: randomUUID(),
        showcase_id: "community",
        title: "Fixture Schedule",
        description: null,
        starts_at: at(index * 60 + 600),
        ends_at: at(index * 60 + 650),
        time_zone: "UTC",
        status: "published" as const,
        published_at: at(-100),
      })),
    )
    .execute();
  const later = await seedEdition(day, day + 90);
  const draft = await seedEdition(day + 200, day + 290, "draft");
  const cancelled = await seedEdition(-180, -90, "cancelled");
  const expired = await seedEdition(-3 * day, -2 * day, "cancelled");
  expect(await listPublicShowcaseEditions()).toHaveLength(50);
  expect((await listPublicShowcaseEditions()).some(({ id }) => id === later)).toBe(
    false,
  );
  expect(await getPublicEdition(later)).toMatchObject({
    edition: { id: later },
    performances: { items: [], page: 1 },
  });
  expect(await getPublicEdition(cancelled)).toMatchObject({
    edition: { id: cancelled, cancelledAt: at(-240).toISOString() },
  });
  expect(await getPublicEdition(draft)).toBeUndefined();
  expect(await getPublicEdition(expired)).toBeUndefined();
});

test("artist and following filters reuse the public projection and never expose another audience member's follows", async () => {
  const followed = await seedArtist("Followed");
  const unrelated = await seedArtist("Unrelated");
  const audience = await seedArtist("Audience");
  const anonymous = await seedArtist("Unrelated audience");
  const first = await seedPerformance(followed, 650);
  const second = await seedPerformance(unrelated, 950);
  await database
    .insertInto("artist_follows")
    .values({ follower_user_id: audience.id, artist_user_id: followed.id })
    .execute();
  expect(
    (await listPublicPerformances({ followingUserId: audience.id })).items.map(
      ({ id }) => id,
    ),
  ).toEqual([first.publicId]);
  expect(
    (await listPublicPerformances({ followingUserId: anonymous.id })).items,
  ).toEqual([]);
  expect(
    (await listPublicPerformances({ artistPublicId: unrelated.publicId })).items.map(
      ({ id }) => id,
    ),
  ).toEqual([second.publicId]);
  const response = await schedule(
    new Request(
      `http://localhost/api/showcase/schedule?followingUserId=${audience.id}`,
    ),
  );
  expect((await response.json()).items.map(({ id }: { id: string }) => id)).toEqual([
    first.publicId,
    second.publicId,
  ]);
  expect(
    (
      await schedule(
        new Request("http://localhost/api/showcase/schedule?page=1&page=2"),
      )
    ).status,
  ).toBe(400);
});

test("Studio counts stable performance IDs once and keeps deleted-track history without metadata", async () => {
  const owner = await seedArtist("Owner", "Deleted title");
  const other = await seedArtist("Other", "Other title");
  const published = await seedEdition(-day, 2 * day);
  const completed = await seedPerformance(owner, -800, {
    rawStatus: "completed",
    editionId: published,
  });
  if (!completed.bookingId) throw new Error("Missing fixture reservation.");
  const replaced = await seedPerformance(owner, -1_000, {
    rawStatus: "cancelled",
    editionId: published,
    replacementId: completed.bookingId,
  });
  const cancelled = await seedPerformance(owner, -1_500, { rawStatus: "cancelled" });
  const interrupted = await seedPerformance(owner, -2_000, {
    rawStatus: "interrupted",
  });
  await seedPerformance(owner, -(91 * day), { rawStatus: "completed" });
  const future = await seedPerformance(owner, 20);
  const otherHistory = await seedPerformance(other, -280, { rawStatus: "completed" });
  await database.deleteFrom("tracks").where("id", "=", owner.trackId).execute();

  const privateView = await listMyPerformances(owner.id);
  expect(privateView.counts).toEqual({
    scheduled: 1,
    live: 0,
    completed: 1,
    cancelled: 1,
    interrupted: 1,
    rescheduled: 1,
  });
  expect(
    privateView.items.map(({ id, kind, status }) => ({ id, kind, status })),
  ).toEqual([
    { id: future.publicId, kind: "open-stage", status: "scheduled" },
    { id: completed.publicId, kind: "scheduled-showcase", status: "completed" },
    { id: replaced.publicId, kind: "scheduled-showcase", status: "rescheduled" },
    { id: cancelled.publicId, kind: "open-stage", status: "cancelled" },
    { id: interrupted.publicId, kind: "open-stage", status: "interrupted" },
  ]);
  expect(
    privateView.items.every(
      (row) =>
        row.trackPublicId === null &&
        row.title === null &&
        !row.coverUrl &&
        row.participationEvidence === "unknown",
    ),
  ).toBe(true);
  expect(
    privateView.items.find(({ id }) => id === replaced.publicId)
      ?.replacementReservationId,
  ).toBe(completed.bookingPublicId);
  for (const instant of [0, 20, 50]) {
    const view = await listMyPerformances(
      owner.id,
      { kind: "open-stage" },
      at(instant),
    );
    expect(view.counts).toEqual({
      scheduled: Number(instant === 0),
      live: Number(instant === 20),
      completed: Number(instant === 50),
      cancelled: 1,
      interrupted: 1,
      rescheduled: 0,
    });
  }
  expect((await listMyPerformances(other.id)).items.map(({ id }) => id)).toEqual([
    otherHistory.publicId,
  ]);
  for (const key of [
    "audienceCount",
    "listeningTime",
    "original_filename",
    "storage_key",
    owner.id,
    "Deleted title",
  ])
    expect(JSON.stringify(privateView)).not.toContain(key);
});

test("public and private lists page stably and private counts persist on an empty page", async () => {
  const artist = await seedArtist();
  const editionId = await seedEdition(500, 4_000);
  for (let index = 0; index < 22; index++)
    await seedPerformance(artist, 600 + index * 50, {
      rawStatus: "cancelled",
      editionId,
    });
  const first = await listPublicPerformances({ page: 1 });
  const second = await listPublicPerformances({ page: 2 });
  expect(first.items).toHaveLength(20);
  expect(first.hasNextPage).toBe(true);
  expect(second.items).toHaveLength(2);
  expect(second.hasNextPage).toBe(false);
  expect(new Set([...first.items, ...second.items].map(({ id }) => id)).size).toBe(22);
  expect((await getPublicEdition(editionId, at(0), 2))?.performances.items).toEqual(
    second.items,
  );
  const empty = await listMyPerformances(artist.id, { page: 3 });
  expect(empty).toMatchObject({
    items: [],
    counts: { cancelled: 22 },
    hasNextPage: false,
  });
  expect(
    (await listMyPerformances(artist.id, { kind: "open-stage" })).counts.cancelled,
  ).toBe(0);
});

test("the private route derives ownership from the same-origin session", async () => {
  const owner = await seedArtist("First account");
  const stranger = await seedArtist("Second account");
  const own = await seedPerformance(owner, 600);
  await seedPerformance(stranger, 900);
  const url = "http://localhost/api/showcase/my-performances";
  expect((await myPerformances(new Request(url))).status).toBe(401);
  expect(
    (
      await myPerformances(
        new Request(url, {
          headers: {
            origin: "https://unrelated.example.test",
            "x-fixture-user": owner.id,
          },
        }),
      )
    ).status,
  ).toBe(403);
  const headers = { "x-fixture-user": owner.id };
  expect(
    (await myPerformances(new Request(`${url}?owner=${stranger.id}`, { headers })))
      .status,
  ).toBe(400);
  const response = await myPerformances(
    new Request(`${url}?kind=open-stage`, { headers }),
  );
  expect(response.headers.get("cache-control")).toBe("private, no-store");
  expect(await response.json()).toMatchObject({
    items: [{ id: own.publicId }],
    counts: { scheduled: 1 },
  });
});
