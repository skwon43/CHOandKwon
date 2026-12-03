import { randomUUID } from "node:crypto";
import { readdir, readFile } from "node:fs/promises";
import { afterAll, afterEach, beforeEach, expect, test, vi } from "vitest";
import { database } from "../src/db/database";
import {
  executeShowcaseScheduleCommand,
  listPublicShowcaseEditions,
} from "../src/showcase/editions";
import {
  canBroadcastLivePerformance,
  getLivePerformanceAudio,
  getPerformanceHistory,
  getShowcaseSession,
  queueTrackForShowcase,
} from "../src/showcase/repository";
import { reservationPolicy } from "../src/showcase/reservation-policy";
import {
  cancelPerformanceReservation,
  listMyReservations,
  movePerformanceReservation,
  reservePerformanceSlot,
} from "../src/showcase/reservations";
import { deleteTrack, getOwnedTrackAudio, updateTrack } from "../src/tracks/repository";

vi.mock("server-only", () => ({}));
vi.mock("../src/db/database", async () => {
  const { PGlite } = await import("@electric-sql/pglite");
  const { Kysely, PGliteDialect } = await import("kysely");
  const pglite = new PGlite();
  const directory = "src/db/migrations";
  const migrations = (await readdir(directory)).filter((name) => name.endsWith(".sql"));
  for (const file of migrations.sort())
    await pglite.exec(await readFile(`${directory}/${file}`, "utf8"));

  return {
    database: new Kysely({ dialect: new PGliteDialect({ pglite }) }),
    persistDatabase: async () => {},
  };
});

const base = Date.parse("2031-06-01T12:00:00.000Z");
const at = (seconds: number) => new Date(base + seconds * 1_000);
const setClock = (seconds: number) => vi.setSystemTime(at(seconds));

beforeEach(async () => {
  vi.useFakeTimers({ toFake: ["Date"] });
  setClock(0);
  await database.deleteFrom("performance_reservations").execute();
  await database.deleteFrom("showcase_operation_audit").execute();
  await database.deleteFrom("performance_slots").execute();
  await database.deleteFrom("showcase_editions").execute();
  await database.deleteFrom("performances").execute();
  await database.deleteFrom("user").execute();
});
afterEach(() => vi.useRealTimers());
afterAll(() => database.destroy());

async function artist(
  trackSeconds = 30,
  flags: { active?: boolean; rights?: boolean } = {},
) {
  const id = randomUUID();
  const trackId = randomUUID();
  const trackPublicId = randomUUID();
  await database
    .insertInto("user")
    .values({
      id,
      name: "Fixture artist",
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
      public_id: randomUUID(),
      display_name: "Fixture artist",
      time_zone: "UTC",
      preferred_locale: "en",
    })
    .execute();
  await database
    .insertInto("tracks")
    .values({
      id: trackId,
      user_id: id,
      public_id: trackPublicId,
      title: "Fixture track",
      original_filename: "private-fixture.wav",
      storage_key: `${trackId}.wav`,
      mime_type: "audio/wav",
      file_size: 1024,
      duration_seconds: trackSeconds,
      content_type: "human",
      rights_confirmed: flags.rights ?? true,
      active: flags.active ?? true,
    })
    .execute();
  return { id, trackId, trackPublicId };
}

type FixtureSlot = {
  start: number;
  end: number;
  bookable?: boolean;
  turnoverSeconds?: number;
};

async function createEdition(
  slots: [FixtureSlot, ...FixtureSlot[]],
  status: "draft" | "published" = "published",
) {
  const editionId = randomUUID();
  const operator = await artist();
  await database
    .insertInto("showcase_operators")
    .values({ user_id: operator.id })
    .execute();
  await database
    .insertInto("showcase_editions")
    .values({
      id: editionId,
      showcase_id: "community",
      title: "Fixture scheduled showcase",
      description: null,
      starts_at: at(slots[0].start),
      ends_at: at(slots[slots.length - 1].end),
      time_zone: "UTC",
      status,
      published_at: status === "published" ? at(0) : null,
    })
    .execute();

  const slotIds = slots.map(() => randomUUID());
  await database
    .insertInto("performance_slots")
    .values(
      slots.map((slot, i) => ({
        id: slotIds[i],
        edition_id: editionId,
        starts_at: at(slot.start),
        ends_at: at(slot.end),
        bookable: slot.bookable ?? true,
        turnover_seconds: slot.turnoverSeconds ?? 0,
      })),
    )
    .execute();
  return { editionId, slotIds, operatorId: operator.id };
}

function request(slotId: string, trackPublicId: string, requestId = randomUUID()) {
  return { slotId, trackPublicId, requestId };
}

test("moves a pending booking atomically and preserves its original assignment and replay receipt", async () => {
  const {
    slotIds: [oldSlot, newSlot],
  } = await createEdition([
    { start: 370, end: 430 },
    { start: 510, end: 580 },
  ]);
  const performer = await artist();
  const competitor = await artist();
  const previous = await reservePerformanceSlot(
    performer.id,
    request(oldSlot, performer.trackPublicId),
  );
  if (!previous.ok) throw new Error(previous.error);
  const proposed = {
    ...request(newSlot, performer.trackPublicId),
    reservationId: previous.reservation.id,
  };
  expect(await movePerformanceReservation(competitor.id, proposed)).toEqual({
    ok: false,
    error: "not-found",
  });
  expect(
    await movePerformanceReservation(performer.id, { ...proposed, slotId: oldSlot }),
  ).toEqual({ ok: false, error: "same-slot" });
  const moved = await movePerformanceReservation(performer.id, proposed);
  if (!moved.ok) throw new Error(moved.error);
  expect(moved.reservation).toMatchObject({
    slotId: newSlot,
    startsAt: at(510).toISOString(),
    status: "confirmed",
  });
  expect(moved.reservation.performancePublicId).not.toBe(
    previous.reservation.performancePublicId,
  );
  expect(await movePerformanceReservation(performer.id, proposed)).toEqual({
    ...moved,
    replayed: true,
  });
  expect(await reservePerformanceSlot(performer.id, proposed)).toEqual({
    ok: false,
    error: "request-conflict",
  });
  expect((await listMyReservations(performer.id)).reservations).toEqual([
    moved.reservation,
    {
      ...previous.reservation,
      status: "rescheduled",
      cancelledAt: at(0).toISOString(),
      replacementReservationId: moved.reservation.id,
    },
  ]);
  expect(
    await getPerformanceHistory(previous.reservation.performancePublicId),
  ).toMatchObject({
    status: "cancelled",
    startsAt: previous.reservation.startsAt,
    endsAt: previous.reservation.endsAt,
  });
  expect(
    await reservePerformanceSlot(
      competitor.id,
      request(oldSlot, competitor.trackPublicId),
    ),
  ).toMatchObject({ ok: true });
});

test("a move competing for an occupied slot rolls back without releasing its original booking", async () => {
  const {
    slotIds: [oldSlot, contestedSlot],
  } = await createEdition([
    { start: 390, end: 450 },
    { start: 510, end: 580 },
  ]);
  const performer = await artist();
  const competitor = await artist();
  const previous = await reservePerformanceSlot(
    performer.id,
    request(oldSlot, performer.trackPublicId),
  );
  if (!previous.ok) throw new Error(previous.error);
  const [take, move] = await Promise.all([
    reservePerformanceSlot(
      competitor.id,
      request(contestedSlot, competitor.trackPublicId),
    ),
    movePerformanceReservation(performer.id, {
      ...request(contestedSlot, performer.trackPublicId),
      reservationId: previous.reservation.id,
    }),
  ]);
  expect(Number(take.ok) + Number(move.ok)).toBe(1);
  if (!move.ok) {
    expect(move.error).toBe("slot-occupied");
    expect((await listMyReservations(performer.id)).reservations).toEqual([
      previous.reservation,
    ]);
  } else {
    expect(take).toEqual({ ok: false, error: "slot-occupied" });
    expect((await listMyReservations(performer.id)).reservations.at(-1)).toMatchObject({
      status: "rescheduled",
      replacementReservationId: move.reservation.id,
    });
  }
  expect(
    await movePerformanceReservation(performer.id, {
      ...request("00000000-0000-4000-8000-000000000001", performer.trackPublicId),
      reservationId: move.ok ? move.reservation.id : previous.reservation.id,
    }),
  ).toEqual({ ok: false, error: "slot-unavailable" });
});

test("a cancelled edition remains visible and does not allow immediate playback over a recording allowed to finish", async () => {
  const {
    editionId,
    slotIds: [slotId],
  } = await createEdition([{ start: 360, end: 450 }]);
  const performer = await artist();
  const other = await artist();
  const reserved = await reservePerformanceSlot(
    performer.id,
    request(slotId, performer.trackPublicId),
  );
  if (!reserved.ok) throw new Error(reserved.error);
  setClock(366);
  await database
    .updateTable("showcase_editions")
    .set({ status: "cancelled", cancelled_at: at(366) })
    .where("id", "=", editionId)
    .executeTakeFirstOrThrow();
  const [publicEdition] = await listPublicShowcaseEditions();
  expect(publicEdition).toMatchObject({
    id: editionId,
    cancelledAt: at(366).toISOString(),
    slots: [{ id: slotId, bookable: false, reservationAvailability: "unavailable" }],
  });
  expect(await queueTrackForShowcase(other, other.trackPublicId)).toMatchObject({
    status: "queued",
  });
  const session = await getShowcaseSession();
  expect(session.track?.id).toBe(reserved.reservation.performancePublicId);
  expect(session.schedule.at(-1)?.startsAt).toBe(reserved.reservation.endsAt);
});

test("a rights operation blocks owned playback and ordinary reactivation while retaining file metadata", async () => {
  const performer = await artist();
  const update = {
    title: "Changed title",
    contentType: "human" as const,
    rightsConfirmed: true,
  };
  expect(await getOwnedTrackAudio(performer, performer.trackPublicId)).toBeTruthy();
  await database
    .updateTable("tracks")
    .set({ rights_confirmed: false, active: false, rights_withdrawn_at: at(0) })
    .where("id", "=", performer.trackId)
    .executeTakeFirstOrThrow();
  expect(await getOwnedTrackAudio(performer, performer.trackPublicId)).toBeUndefined();
  expect(await updateTrack(performer, performer.trackPublicId, update)).toEqual({
    status: "rights-restricted",
  });
  expect(
    await updateTrack(performer, performer.trackPublicId, {
      ...update,
      rightsConfirmed: false,
    }),
  ).toMatchObject({ status: "updated" });
  expect(
    await database
      .selectFrom("tracks")
      .select("storage_key")
      .where("id", "=", performer.trackId)
      .executeTakeFirst(),
  ).toEqual({ storage_key: `${performer.trackId}.wav` });
});

test("confirmation links one immutable assignment and returns only owner-facing public data", async () => {
  const {
    editionId,
    slotIds: [slotId],
  } = await createEdition([{ start: 360, end: 450 }]);
  const { id, trackId, trackPublicId } = await artist(30.25);
  const other = await artist();

  const result = await reservePerformanceSlot(id, request(slotId, trackPublicId));
  if (!result.ok) throw new Error(result.error);
  expect(result.replayed).toBe(false);
  expect(result.reservation).toMatchObject({
    editionId,
    slotId,
    trackPublicId,
    status: "confirmed",
    policyVersion: reservationPolicy.version,
    reservedAt: at(0).toISOString(),
    startsAt: at(360).toISOString(),
    endsAt: at(390.25).toISOString(),
    slotEndsAt: at(450).toISOString(),
    cancelledAt: null,
  });
  const owned = await listMyReservations(id);
  expect(owned.reservations).toEqual([result.reservation]);
  expect(owned.eligibleTracks).toEqual([
    { publicId: trackPublicId, title: "Fixture track", durationSeconds: 30.25 },
  ]);
  expect(JSON.stringify(owned)).not.toContain(trackId);
  expect(JSON.stringify(owned)).not.toContain(id);
  expect(JSON.stringify(owned)).not.toContain("private-fixture.wav");
  expect((await listMyReservations(other.id)).reservations).toEqual([]);

  expect((await listPublicShowcaseEditions())[0].slots[0]).toMatchObject({
    occupied: true,
    reservationAvailability: "occupied",
  });
  expect(JSON.stringify(await listPublicShowcaseEditions())).not.toContain(
    result.reservation.id,
  );
  const dbResult = await database
    .selectFrom("performances")
    .select(["track_id", "artist_user_id", "status"])
    .where("public_id", "=", result.reservation.performancePublicId)
    .executeTakeFirst();
  expect(dbResult).toEqual({
    track_id: trackId,
    artist_user_id: id,
    status: "scheduled",
  });
});

test("draft, non-bookable, past and cutoff-inclusive slots cannot be reserved", async () => {
  const { slotIds } = await createEdition([
    { start: 360, end: 420, bookable: false },
    { start: 420, end: 480 },
  ]);
  const draft = await createEdition([{ start: 540, end: 600 }], "draft");
  const { id, trackPublicId } = await artist();

  for (const slotId of [randomUUID(), slotIds[0], draft.slotIds[0]]) {
    expect(await reservePerformanceSlot(id, request(slotId, trackPublicId))).toEqual({
      ok: false,
      error: "slot-unavailable",
    });
  }
  setClock(120);
  expect(await reservePerformanceSlot(id, request(slotIds[1], trackPublicId))).toEqual({
    ok: false,
    error: "booking-closed",
  });
  setClock(500);
  expect(await reservePerformanceSlot(id, request(slotIds[1], trackPublicId))).toEqual({
    ok: false,
    error: "booking-closed",
  });
});

test("the seven-day opening instant and the last millisecond before cutoff are allowed", async () => {
  const opensAt = reservationPolicy.openingWindowMs / 1_000;
  const {
    slotIds: [first, second],
  } = await createEdition([
    { start: opensAt, end: opensAt + 60 },
    { start: opensAt + 60, end: opensAt + 120 },
  ]);
  const firstOwner = await artist();
  const secondOwner = await artist();
  expect(
    await reservePerformanceSlot(
      secondOwner.id,
      request(second, secondOwner.trackPublicId),
    ),
  ).toEqual({ ok: false, error: "outside-window" });
  expect(
    await reservePerformanceSlot(
      firstOwner.id,
      request(first, firstOwner.trackPublicId),
    ),
  ).toMatchObject({ ok: true });
  setClock(opensAt + 60 - (reservationPolicy.cutoffMs + 1) / 1_000);
  expect(
    await reservePerformanceSlot(
      secondOwner.id,
      request(second, secondOwner.trackPublicId),
    ),
  ).toMatchObject({ ok: true });
});

test("selecting foreign, inactive, revoked or oversized audio does not allocate a slot", async () => {
  const {
    slotIds: [slotId],
  } = await createEdition([{ start: 360, end: 420, turnoverSeconds: 10 }]);
  const foreign = await artist();
  const inactive = await artist(30, { active: false });
  const unconfirmed = await artist(30, { rights: false });
  const oversized = await artist(50.001);
  const exact = await artist(50);

  for (const [actor, track] of [
    [exact, foreign.trackPublicId],
    [inactive, inactive.trackPublicId],
    [unconfirmed, unconfirmed.trackPublicId],
  ] as const) {
    expect(await reservePerformanceSlot(actor.id, request(slotId, track))).toEqual({
      ok: false,
      error: "track-unavailable",
    });
  }
  expect((await listMyReservations(inactive.id)).eligibleTracks).toEqual([]);
  expect((await listMyReservations(unconfirmed.id)).eligibleTracks).toEqual([]);
  expect(
    await reservePerformanceSlot(
      oversized.id,
      request(slotId, oversized.trackPublicId),
    ),
  ).toEqual({ ok: false, error: "track-too-long" });
  expect(await database.selectFrom("performances").select("id").execute()).toEqual([]);
  expect(
    await reservePerformanceSlot(exact.id, request(slotId, exact.trackPublicId)),
  ).toMatchObject({ ok: true, reservation: { endsAt: at(410).toISOString() } });
});

test("simultaneous requests for one slot commit only one reservation and one performance", async () => {
  const {
    slotIds: [slotId],
  } = await createEdition([{ start: 360, end: 420 }]);
  const artists = await Promise.all([artist(), artist()]);
  const results = await Promise.all(
    artists.map((artist) =>
      reservePerformanceSlot(artist.id, request(slotId, artist.trackPublicId)),
    ),
  );
  expect(results.filter((result) => result.ok)).toHaveLength(1);
  expect(results).toContainEqual({ ok: false, error: "slot-occupied" });
  expect(await database.selectFrom("performances").select("id").execute()).toHaveLength(
    1,
  );
  expect(
    await database.selectFrom("performance_reservations").select("id").execute(),
  ).toHaveLength(1);
});

test("the same artist has one active request across reserved slots and Open Stage", async () => {
  const {
    slotIds: [firstSlot, secondSlot],
  } = await createEdition([
    { start: 360, end: 420 },
    { start: 430, end: 490 },
  ]);
  const primary = await artist();
  const secondary = await artist();
  const competingSlots = await Promise.all([
    reservePerformanceSlot(primary.id, request(firstSlot, primary.trackPublicId)),
    reservePerformanceSlot(primary.id, request(secondSlot, primary.trackPublicId)),
  ]);
  const accepted = competingSlots.find((result) => result.ok);
  if (!accepted?.ok) throw new Error("expected one accepted reservation");
  expect(competingSlots).toContainEqual({ ok: false, error: "active-request" });
  expect(await queueTrackForShowcase(primary, primary.trackPublicId)).toEqual({
    status: "already-queued",
  });

  const emptySlot = accepted.reservation.slotId === firstSlot ? secondSlot : firstSlot;
  const [reserved, queued] = await Promise.all([
    reservePerformanceSlot(secondary.id, request(emptySlot, secondary.trackPublicId)),
    queueTrackForShowcase(secondary, secondary.trackPublicId),
  ]);
  if (reserved.ok) expect(queued).toEqual({ status: "already-queued" });
  else {
    expect(reserved).toEqual({ ok: false, error: "active-request" });
    expect(queued.status).toBe("queued");
  }
  expect(
    await database
      .selectFrom("performances")
      .where("artist_user_id", "=", secondary.id)
      .select("id")
      .execute(),
  ).toHaveLength(1);
});

test("response-loss retry is scoped to account and payload and never recreates a cancelled reservation", async () => {
  const {
    slotIds: [firstSlot, secondSlot],
  } = await createEdition([
    { start: 360, end: 420 },
    { start: 430, end: 490 },
  ]);
  const first = await artist();
  const second = await artist();
  const input = request(firstSlot, first.trackPublicId);
  const results = await Promise.all([
    reservePerformanceSlot(first.id, input),
    reservePerformanceSlot(first.id, input),
  ]);
  const [initial, replayed] = results
    .filter((result) => result.ok)
    .sort((a, b) => Number(a.replayed) - Number(b.replayed));
  expect(initial.replayed).toBe(false);
  expect(replayed).toEqual({ ...initial, replayed: true });
  expect(
    await reservePerformanceSlot(first.id, { ...input, slotId: secondSlot }),
  ).toEqual({ ok: false, error: "request-conflict" });
  expect(await cancelPerformanceReservation(second.id, initial.reservation.id)).toEqual(
    {
      ok: false,
      error: "not-found",
    },
  );
  const cancelled = await cancelPerformanceReservation(
    first.id,
    initial.reservation.id,
  );
  expect(cancelled).toMatchObject({
    ok: true,
    replayed: false,
    reservation: { status: "cancelled" },
  });
  expect(await cancelPerformanceReservation(first.id, initial.reservation.id)).toEqual({
    ...cancelled,
    replayed: true,
  });
  const replacement = await reservePerformanceSlot(second.id, {
    ...input,
    trackPublicId: second.trackPublicId,
  });
  expect(replacement).toMatchObject({ ok: true, replayed: false });
  expect(await reservePerformanceSlot(first.id, input)).toEqual({
    ...cancelled,
    replayed: true,
  });

  const state = await database
    .selectFrom("performances")
    .select("status")
    .orderBy("position")
    .execute();
  expect(state).toEqual([{ status: "cancelled" }, { status: "scheduled" }]);
});

test("an active reservation blocks edition withdrawal, and a cancelled slot stays protected after cutoff", async () => {
  const {
    editionId,
    slotIds: [first, second],
    operatorId,
  } = await createEdition([
    { start: 360, end: 420 },
    { start: 420, end: 480 },
  ]);
  const primary = await artist();
  const other = await artist();
  const booked = await reservePerformanceSlot(
    primary.id,
    request(first, primary.trackPublicId),
  );
  if (!booked.ok) throw new Error(booked.error);

  const withdraw = () =>
    executeShowcaseScheduleCommand(operatorId, {
      action: "withdraw-edition",
      requestId: randomUUID(),
      editionId,
    });
  expect(await withdraw()).toMatchObject({ status: "conflict" });
  setClock(300);
  expect(
    await cancelPerformanceReservation(primary.id, booked.reservation.id),
  ).toMatchObject({ ok: true, reservation: { status: "cancelled" } });
  expect(
    await reservePerformanceSlot(other.id, request(first, other.trackPublicId)),
  ).toEqual({ ok: false, error: "booking-closed" });
  setClock(350);
  expect(await queueTrackForShowcase(other, other.trackPublicId)).toMatchObject({
    status: "protected-slot",
    protectedUntil: at(420).toISOString(),
  });
  expect(
    (await listPublicShowcaseEditions())[0].slots.map(({ id, occupied }) => [
      id,
      occupied,
    ]),
  ).toEqual([
    [first, false],
    [second, false],
  ]);
  expect(await withdraw()).toMatchObject({ status: "ok" });
});

test("Open Stage remains ordered by time before reservations without consuming their positions", async () => {
  const {
    slotIds: [slotId],
  } = await createEdition([{ start: 360, end: 420 }]);
  const featured = await artist();
  const first = await artist(40);
  const second = await artist(25);
  const reserved = await reservePerformanceSlot(
    featured.id,
    request(slotId, featured.trackPublicId),
  );
  if (!reserved.ok) throw new Error(reserved.error);

  expect(await queueTrackForShowcase(first, first.trackPublicId)).toMatchObject({
    status: "queued",
  });
  expect(await queueTrackForShowcase(second, second.trackPublicId)).toMatchObject({
    status: "queued",
  });
  const lineup = await getShowcaseSession();
  expect(lineup.schedule.map(({ startsAt, endsAt }) => [startsAt, endsAt])).toEqual([
    [at(0).toISOString(), at(40).toISOString()],
    [at(40).toISOString(), at(65).toISOString()],
    [at(360).toISOString(), at(390).toISOString()],
  ]);
  expect(lineup.schedule.at(-1)?.id).toBe(reserved.reservation.performancePublicId);
  expect(lineup.track?.id).toBe(lineup.schedule[0].id);
});

test("the timeline starts absent artists' recordings at the fixed instant and waits between reservations", async () => {
  const {
    slotIds: [firstSlot, secondSlot],
  } = await createEdition([
    { start: 360, end: 430 },
    { start: 450, end: 520 },
  ]);
  const primary = await artist();
  const other = await artist();
  const first = await reservePerformanceSlot(
    primary.id,
    request(firstSlot, primary.trackPublicId),
  );
  const second = await reservePerformanceSlot(
    other.id,
    request(secondSlot, other.trackPublicId),
  );
  if (!first.ok || !second.ok) throw new Error("expected both reservations");
  const firstId = first.reservation.performancePublicId;
  const secondId = second.reservation.performancePublicId;

  setClock(359);
  expect((await getShowcaseSession()).track).toBeNull();
  expect(await getLivePerformanceAudio(firstId)).toBeUndefined();
  // No artist presence or acknowledgement is added to either reservation.
  setClock(364);
  expect(await getShowcaseSession()).toMatchObject({
    track: { id: firstId, src: `/api/showcase/performances/${firstId}/audio` },
    startedAtMs: at(360).getTime(),
    serverTimeMs: at(364).getTime(),
  });
  expect(await getLivePerformanceAudio(firstId)).toMatchObject({
    publicId: primary.trackPublicId,
  });
  expect(await canBroadcastLivePerformance(firstId, primary.id)).toBe(true);
  expect(await canBroadcastLivePerformance(firstId, other.id)).toBe(false);
  expect(await cancelPerformanceReservation(primary.id, first.reservation.id)).toEqual({
    ok: false,
    error: "already-started",
  });
  expect((await listMyReservations(primary.id)).reservations[0].status).toBe("live");
  setClock(390);
  expect(await getShowcaseSession()).toMatchObject({
    track: null,
    startedAtMs: null,
    schedule: [{ id: secondId, status: "scheduled" }],
  });
  expect(await getLivePerformanceAudio(firstId)).toBeUndefined();
  expect(await getPerformanceHistory(firstId)).toMatchObject({
    id: firstId,
    status: "completed",
    participationEvidence: "unknown",
  });
  setClock(450);
  expect(await getShowcaseSession()).toMatchObject({
    track: { id: secondId },
    startedAtMs: at(450).getTime(),
  });
  expect((await listMyReservations(primary.id)).reservations[0].status).toBe(
    "completed",
  );
});

test("reserved performances protect deletion, and elapsed reuse and deletion retain historical IDs", async () => {
  const {
    slotIds: [firstSlot, secondSlot],
  } = await createEdition([
    { start: 360, end: 420 },
    { start: 720, end: 790 },
  ]);
  const owner = await artist();
  const firstRequest = request(firstSlot, owner.trackPublicId);
  const first = await reservePerformanceSlot(owner.id, firstRequest);
  if (!first.ok) throw new Error(first.error);
  expect(await deleteTrack(owner, owner.trackPublicId)).toMatchObject({
    status: "in-showcase",
  });

  setClock(360);
  await Promise.all([
    expect(
      cancelPerformanceReservation(owner.id, first.reservation.id),
    ).resolves.toEqual({ ok: false, error: "already-started" }),
    expect(getShowcaseSession()).resolves.toMatchObject({
      track: { id: first.reservation.performancePublicId },
    }),
  ]);
  setClock(391);
  const second = await reservePerformanceSlot(
    owner.id,
    request(secondSlot, owner.trackPublicId),
  );
  if (!second.ok) throw new Error(second.error);
  expect(second.reservation.performancePublicId).not.toBe(
    first.reservation.performancePublicId,
  );
  expect(
    await updateTrack(owner, owner.trackPublicId, {
      title: "Updated fixture",
      contentType: "human",
      rightsConfirmed: true,
    }),
  ).toMatchObject({ status: "updated" });
  expect(
    (await listMyReservations(owner.id)).reservations.map(
      ({ trackTitle }) => trackTitle,
    ),
  ).toEqual(["Updated fixture", "Updated fixture"]);
  setClock(750);
  expect(await deleteTrack(owner, owner.trackPublicId)).toMatchObject({
    status: "deleted",
  });
  const persisted = (await listMyReservations(owner.id)).reservations;
  expect(persisted).toMatchObject([
    {
      id: second.reservation.id,
      performancePublicId: second.reservation.performancePublicId,
      trackPublicId: null,
      trackTitle: null,
      status: "completed",
    },
    {
      id: first.reservation.id,
      performancePublicId: first.reservation.performancePublicId,
      trackPublicId: null,
      trackTitle: null,
      status: "completed",
    },
  ]);
  expect(await reservePerformanceSlot(owner.id, firstRequest)).toEqual({
    ok: true,
    reservation: persisted[1],
    replayed: true,
  });
});
