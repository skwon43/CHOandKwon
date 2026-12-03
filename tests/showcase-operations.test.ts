import { randomUUID } from "node:crypto";
import { readdir, readFile } from "node:fs/promises";
import { afterAll, afterEach, beforeEach, expect, test, vi } from "vitest";
import { database } from "../src/db/database";
import { listPublicShowcaseEditions } from "../src/showcase/editions";
import { lockCommunityShowcase } from "../src/showcase/lifecycle";
import {
  type ControlCommand,
  executeShowcaseControl,
  getShowcaseControlPanel,
} from "../src/showcase/operations";
import {
  canBroadcastLivePerformance,
  getLivePerformanceAudio,
  getPerformanceHistory,
  getShowcaseSession,
  queueTrackForShowcase,
} from "../src/showcase/repository";
import {
  listMyReservations,
  reservePerformanceSlot,
} from "../src/showcase/reservations";
import { getOwnedTrackAudio, getPublicTrack } from "../src/tracks/repository";

vi.mock("server-only", () => ({}));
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

const base = Date.parse("2032-06-01T12:00:00.000Z");
const at = (seconds: number) => new Date(base + seconds * 1_000);
const setClock = (seconds: number) => vi.setSystemTime(at(seconds));

beforeEach(async () => {
  vi.useFakeTimers({ toFake: ["Date"] });
  setClock(0);
  await database.deleteFrom("showcase_control_actions").execute();
  await database.deleteFrom("performance_reservations").execute();
  await database.deleteFrom("showcase_operation_audit").execute();
  await database.deleteFrom("performance_slots").execute();
  await database.deleteFrom("showcase_editions").execute();
  await database.deleteFrom("performances").execute();
  await database.deleteFrom("user").execute();
});
afterEach(() => vi.useRealTimers());
afterAll(() => database.destroy());

async function artist(role?: "stage" | "content", seconds = 30) {
  const id = randomUUID();
  const trackId = randomUUID();
  const trackPublicId = randomUUID();
  await database
    .insertInto("user")
    .values({
      id,
      name: "Control fixture",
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
      display_name: "Control fixture",
      time_zone: "UTC",
      preferred_locale: "en",
    })
    .execute();
  await database
    .insertInto("tracks")
    .values({
      id: trackId,
      public_id: trackPublicId,
      user_id: id,
      title: "Fixture Audio",
      original_filename: "private-fixture.wav",
      storage_key: `fixture/${trackId}.wav`,
      mime_type: "audio/wav",
      file_size: 1024,
      duration_seconds: seconds,
      content_type: "human",
      rights_confirmed: true,
      active: true,
    })
    .execute();
  if (role)
    await database
      .insertInto(
        role === "content" ? "showcase_content_operators" : "showcase_operators",
      )
      .values({ user_id: id })
      .execute();
  return { id, trackId, trackPublicId };
}

async function publishedEdition(firstStart: number, ...nextStarts: number[]) {
  const id = randomUUID();
  const slotStarts = [firstStart, ...nextStarts];
  const endsAt = (slotStarts[slotStarts.length - 1] ?? firstStart) + 50;
  await database
    .insertInto("showcase_editions")
    .values({
      id,
      title: "Published control fixture",
      time_zone: "UTC",
      showcase_id: "community",
      starts_at: at(firstStart),
      ends_at: at(endsAt),
      status: "published",
      published_at: at(0),
    })
    .execute();
  const slots = slotStarts.map((start) => ({ id: randomUUID(), start }));
  await database
    .insertInto("performance_slots")
    .values(
      slots.map(({ id: slotId, start }) => ({
        id: slotId,
        edition_id: id,
        starts_at: at(start),
        ends_at: at(start + 50),
        bookable: true,
      })),
    )
    .execute();
  return { id, slots };
}

async function reserve(
  slot: { id: string },
  owner: Awaited<ReturnType<typeof artist>>,
) {
  const result = await reservePerformanceSlot(owner.id, {
    slotId: slot.id,
    trackPublicId: owner.trackPublicId,
    requestId: randomUUID(),
  });
  if (!result.ok) throw new Error(result.error);
  return result.reservation;
}

function performanceAction(
  performanceId: string,
  action: "cancel-performance" | "interrupt-performance" = "cancel-performance",
): ControlCommand {
  return { action, performanceId, reason: "technical-issue", requestId: randomUUID() };
}

function editionAction(
  editionId: string,
  livePerformanceId: string | null = null,
  liveAction: "leave-live" | "interrupt-live" = "leave-live",
): ControlCommand {
  return {
    action: "cancel-edition",
    editionId,
    livePerformanceId,
    liveAction,
    reason: "schedule-change",
    requestId: randomUUID(),
  };
}

function withdrawal(trackPublicId: string): ControlCommand {
  return {
    action: "withdraw-rights",
    trackPublicId,
    reason: "rights-withdrawal",
    requestId: randomUUID(),
  };
}

function slotReady(slot: { id: string }, owner: Awaited<ReturnType<typeof artist>>) {
  return reservePerformanceSlot(owner.id, {
    slotId: slot.id,
    trackPublicId: owner.trackPublicId,
    requestId: randomUUID(),
  });
}

test("separates permission scopes; rejects unauthorised stage, content, and non-owner operations", async () => {
  const stage = await artist("stage");
  const content = await artist("content");
  const owner = await artist();
  const edition = await publishedEdition(360);
  const reservation = await reserve(edition.slots[0], owner);
  const stageCommand = performanceAction(reservation.performancePublicId);
  const contentCommand = {
    action: "block-content",
    trackPublicId: owner.trackPublicId,
    reason: "rights-claim",
    requestId: randomUUID(),
  } as const;
  expect(await executeShowcaseControl(owner.id, stageCommand)).toEqual({
    ok: false,
    error: "forbidden",
  });
  expect(await executeShowcaseControl(content.id, stageCommand)).toEqual({
    ok: false,
    error: "forbidden",
  });
  expect(await executeShowcaseControl(stage.id, contentCommand)).toEqual({
    ok: false,
    error: "forbidden",
  });
  expect(
    await executeShowcaseControl(stage.id, withdrawal(owner.trackPublicId)),
  ).toEqual({ ok: false, error: "not-found" });
  expect(
    await executeShowcaseControl(content.id, {
      ...contentCommand,
      reason: "schedule-change",
    }),
  ).toEqual({ ok: false, error: "invalid-reason" });
  expect(await getShowcaseControlPanel(owner.id)).toBeNull();
  expect(await getShowcaseControlPanel(stage.id)).toMatchObject({
    permissions: { stage: true, content: false },
    tracks: [],
    performances: [{ id: reservation.performancePublicId, status: "scheduled" }],
    editions: [
      {
        id: edition.id,
        slots: [{ id: edition.slots[0].id }],
        performances: [{ id: reservation.performancePublicId }],
      },
    ],
  });
  expect(await getShowcaseControlPanel(content.id, owner.trackPublicId)).toMatchObject({
    permissions: { stage: false, content: true },
    performances: [],
    editions: [],
    tracks: [
      {
        id: owner.trackPublicId,
        state: "available",
        performances: [{ id: reservation.performancePublicId }],
      },
    ],
  });
  expect(
    await database.selectFrom("showcase_control_actions").select("id").execute(),
  ).toEqual([]);
});

test("cancellation before cutoff releases its booking, preserves identity, and returns the same audited receipt", async () => {
  const stage = await artist("stage");
  const content = await artist("content");
  const owner = await artist();
  const next = await artist();
  const edition = await publishedEdition(380);
  const first = await reserve(edition.slots[0], owner);
  const command = performanceAction(first.performancePublicId);
  const result = await executeShowcaseControl(stage.id, command);
  if (!result.ok) throw new Error(result.error);
  expect(result.transitions).toEqual([
    {
      entity: "performance",
      id: first.performancePublicId,
      from: "scheduled",
      to: "cancelled",
    },
    { entity: "reservation", id: first.id, from: "confirmed", to: "cancelled" },
  ]);
  expect(await executeShowcaseControl(stage.id, command)).toEqual({
    ...result,
    replayed: true,
  });
  expect(
    await executeShowcaseControl(stage.id, { ...command, reason: "safety" }),
  ).toEqual({ ok: false, error: "request-conflict" });
  expect(
    await executeShowcaseControl(
      stage.id,
      performanceAction(first.performancePublicId),
    ),
  ).toEqual({ ok: false, error: "wrong-state" });
  expect((await listMyReservations(owner.id)).reservations).toEqual([
    { ...first, status: "cancelled", cancelledAt: at(0).toISOString() },
  ]);
  expect(await getPerformanceHistory(first.performancePublicId)).toMatchObject({
    status: "cancelled",
    startsAt: first.startsAt,
    endsAt: first.endsAt,
    participationEvidence: "unknown",
  });
  expect(await slotReady(edition.slots[0], next)).toMatchObject({ ok: true });
  const audit = (await getShowcaseControlPanel(stage.id))?.audit;
  expect(audit).toEqual([
    {
      id: result.id,
      action: command.action,
      reason: command.reason,
      targetId: first.performancePublicId,
      at: at(0).toISOString(),
      transitions: result.transitions,
    },
  ]);
  expect((await getShowcaseControlPanel(content.id))?.audit).toEqual([]);
  expect(
    await database
      .selectFrom("showcase_control_actions")
      .select(["actor_user_id", "request_id"])
      .execute(),
  ).toEqual([{ actor_user_id: stage.id, request_id: command.requestId }]);
});

test("cancellation at the booking cutoff keeps the empty slot closed and protected", async () => {
  const stage = await artist("stage");
  const owner = await artist();
  const long = await artist(undefined, 400);
  const edition = await publishedEdition(360);
  const reservation = await reserve(edition.slots[0], owner);
  setClock(60);
  expect(
    await executeShowcaseControl(
      stage.id,
      performanceAction(reservation.performancePublicId),
    ),
  ).toMatchObject({ ok: true });
  expect(await slotReady(edition.slots[0], long)).toEqual({
    ok: false,
    error: "booking-closed",
  });
  expect(await queueTrackForShowcase(long, long.trackPublicId)).toEqual({
    status: "protected-slot",
    protectedUntil: at(410).toISOString(),
  });
});

test("interrupts only actual playback, removes live audio and mic permission, and leaves the next time fixed", async () => {
  const stage = await artist("stage");
  const owner = await artist();
  const follower = await artist();
  const edition = await publishedEdition(360, 440);
  const reservation = await reserve(edition.slots[0], owner);
  const next = await reserve(edition.slots[1], follower);
  expect(
    await executeShowcaseControl(
      stage.id,
      performanceAction(reservation.performancePublicId, "interrupt-performance"),
    ),
  ).toEqual({ ok: false, error: "wrong-state" });
  setClock(360);
  expect((await getShowcaseSession()).track?.id).toBe(reservation.performancePublicId);
  expect(await getLivePerformanceAudio(reservation.performancePublicId)).toBeTruthy();
  expect(
    await canBroadcastLivePerformance(reservation.performancePublicId, owner.id),
  ).toBe(true);
  expect(
    await executeShowcaseControl(
      stage.id,
      performanceAction(reservation.performancePublicId),
    ),
  ).toEqual({ ok: false, error: "wrong-state" });
  expect(
    await executeShowcaseControl(
      owner.id,
      performanceAction(reservation.performancePublicId, "interrupt-performance"),
    ),
  ).toEqual({ ok: false, error: "forbidden" });
  const command = performanceAction(
    reservation.performancePublicId,
    "interrupt-performance",
  );
  const stopped = await executeShowcaseControl(stage.id, command);
  expect(stopped).toMatchObject({
    ok: true,
    transitions: [{ to: "interrupted" }, { to: "interrupted" }],
  });
  expect(await executeShowcaseControl(stage.id, command)).toEqual({
    ...stopped,
    replayed: true,
  });
  expect(
    await getLivePerformanceAudio(reservation.performancePublicId),
  ).toBeUndefined();
  expect(
    await canBroadcastLivePerformance(reservation.performancePublicId, owner.id),
  ).toBe(false);
  expect(await getShowcaseSession()).toMatchObject({
    track: null,
    schedule: [{ id: next.performancePublicId, startsAt: next.startsAt }],
  });
  expect(await getPerformanceHistory(reservation.performancePublicId)).toMatchObject({
    status: "interrupted",
    startsAt: reservation.startsAt,
    endsAt: reservation.endsAt,
    interruptedAt: at(360).toISOString(),
    participationEvidence: "unknown",
  });
  expect((await listMyReservations(owner.id)).reservations).toEqual([
    { ...reservation, status: "interrupted", interruptedAt: at(360).toISOString() },
  ]);
  setClock(470);
  expect((await getShowcaseSession()).track).toBeNull();
  expect(
    await executeShowcaseControl(
      stage.id,
      performanceAction(next.performancePublicId, "interrupt-performance"),
    ),
  ).toEqual({ ok: false, error: "wrong-state" });
  expect(await getPerformanceHistory(next.performancePublicId)).toMatchObject({
    status: "completed",
  });
});

test("edition cancellation requires confirmation of the actual current performance and leaves other editions untouched", async () => {
  const stage = await artist("stage");
  const first = await artist();
  const second = await artist();
  const third = await artist();
  const independent = await artist();
  const edition = await publishedEdition(360, 430, 500);
  const another = await publishedEdition(600);
  const completed = await reserve(edition.slots[0], first);
  const current = await reserve(edition.slots[1], second);
  const pending = await reserve(edition.slots[2], third);
  const other = await reserve(another.slots[0], independent);
  setClock(431);
  expect(await getShowcaseSession()).toMatchObject({
    track: { id: current.performancePublicId },
  });
  expect(await executeShowcaseControl(stage.id, editionAction(edition.id))).toEqual({
    ok: false,
    error: "live-confirmation-required",
  });
  expect(await getShowcaseControlPanel(stage.id)).toMatchObject({
    editions: [
      {
        id: edition.id,
        slots: [{}, {}, {}],
        performances: [
          { id: current.performancePublicId, status: "live" },
          { id: pending.performancePublicId, status: "scheduled" },
        ],
      },
      { id: another.id },
    ],
  });
  expect(
    await executeShowcaseControl(
      stage.id,
      editionAction(edition.id, current.performancePublicId, "interrupt-live"),
    ),
  ).toMatchObject({ ok: true });
  expect(
    (await listPublicShowcaseEditions()).find(({ id }) => id === edition.id),
  ).toMatchObject({
    cancelledAt: at(431).toISOString(),
    slots: [{ bookable: false }, { bookable: false }, { bookable: false }],
  });
  expect(await getPerformanceHistory(completed.performancePublicId)).toMatchObject({
    status: "completed",
  });
  expect(await getPerformanceHistory(current.performancePublicId)).toMatchObject({
    status: "interrupted",
  });
  expect(await getPerformanceHistory(pending.performancePublicId)).toMatchObject({
    status: "cancelled",
  });
  expect(await getShowcaseSession()).toMatchObject({
    track: null,
    schedule: [{ id: other.performancePublicId, startsAt: other.startsAt }],
  });
  expect(await slotReady(edition.slots[2], third)).toEqual({
    ok: false,
    error: "slot-unavailable",
  });
});

test("edition cancellation may let explicitly confirmed audio finish and opens future unused intervals", async () => {
  const stage = await artist("stage");
  const owner = await artist();
  const incoming = await artist(undefined, 100);
  const edition = await publishedEdition(360, 430);
  const current = await reserve(edition.slots[0], owner);
  setClock(370);
  expect(
    await executeShowcaseControl(
      stage.id,
      editionAction(edition.id, current.performancePublicId),
    ),
  ).toMatchObject({
    ok: true,
    transitions: [
      { entity: "edition", id: edition.id, from: "published", to: "cancelled" },
    ],
  });
  expect(await queueTrackForShowcase(incoming, incoming.trackPublicId)).toMatchObject({
    status: "queued",
  });
  expect(await getShowcaseSession()).toMatchObject({
    track: { id: current.performancePublicId },
    schedule: [{ id: current.performancePublicId }, { startsAt: current.endsAt }],
  });
});

test("owner withdrawal interrupts its live audio and content block cancels a separate future reservation", async () => {
  const stage = await artist("stage");
  const content = await artist("content");
  const performer = await artist();
  const waiting = await artist();
  const edition = await publishedEdition(360, 470);
  const live = await reserve(edition.slots[0], performer);
  const upcoming = await reserve(edition.slots[1], waiting);
  setClock(364);
  expect(await getOwnedTrackAudio(performer, performer.trackPublicId)).toBeTruthy();
  const withdrawalCommand = withdrawal(performer.trackPublicId);
  const withdrawn = await executeShowcaseControl(performer.id, withdrawalCommand);
  expect(withdrawn).toMatchObject({
    ok: true,
    transitions: [
      { entity: "track", to: "withdrawn" },
      { entity: "performance", to: "interrupted" },
      { entity: "reservation", to: "interrupted" },
    ],
  });
  expect(await executeShowcaseControl(performer.id, withdrawalCommand)).toEqual({
    ...withdrawn,
    replayed: true,
  });
  expect(await getPublicTrack(performer.trackPublicId)).toBeUndefined();
  expect(await getOwnedTrackAudio(performer, performer.trackPublicId)).toBeUndefined();
  expect(await getLivePerformanceAudio(live.performancePublicId)).toBeUndefined();
  expect(
    await canBroadcastLivePerformance(live.performancePublicId, performer.id),
  ).toBe(false);
  expect(await queueTrackForShowcase(performer, performer.trackPublicId)).toEqual({
    status: "not-found",
  });
  expect(await getPerformanceHistory(live.performancePublicId)).toMatchObject({
    status: "interrupted",
    startsAt: live.startsAt,
    endsAt: live.endsAt,
  });
  expect(
    await database
      .selectFrom("tracks")
      .select(["storage_key", "rights_withdrawn_at"])
      .where("id", "=", performer.trackId)
      .executeTakeFirst(),
  ).toEqual({
    storage_key: `fixture/${performer.trackId}.wav`,
    rights_withdrawn_at: at(364),
  });

  expect(
    await executeShowcaseControl(content.id, {
      action: "block-content",
      trackPublicId: waiting.trackPublicId,
      reason: "rights-claim",
      requestId: randomUUID(),
    }),
  ).toMatchObject({
    ok: true,
    transitions: [
      { entity: "track", to: "blocked" },
      { entity: "performance", to: "cancelled" },
      { entity: "reservation", to: "cancelled" },
    ],
  });
  expect(await getPerformanceHistory(upcoming.performancePublicId)).toMatchObject({
    status: "cancelled",
  });
  expect((await getShowcaseControlPanel(stage.id))?.audit).toEqual([]);
  expect(
    (await getShowcaseControlPanel(content.id, waiting.trackPublicId))?.audit,
  ).toHaveLength(2);
  expect(
    (await getShowcaseControlPanel(content.id, waiting.trackPublicId))?.tracks,
  ).toEqual([
    {
      id: waiting.trackPublicId,
      title: "Fixture Audio",
      state: "blocked",
      performances: [],
    },
  ]);
});

test("concurrent reservations and edition cancellation cannot leave an active booking in a cancelled edition", async () => {
  const stage = await artist("stage");
  const owner = await artist();
  const edition = await publishedEdition(400);
  const [booking, cancelled] = await Promise.all([
    slotReady(edition.slots[0], owner),
    executeShowcaseControl(stage.id, editionAction(edition.id)),
  ]);
  expect(cancelled.ok).toBe(true);
  expect((await listMyReservations(owner.id)).reservations).toEqual(
    booking.ok
      ? [
          {
            ...booking.reservation,
            status: "cancelled",
            cancelledAt: at(0).toISOString(),
          },
        ]
      : [],
  );
  if (!booking.ok) expect(booking.error).toBe("slot-unavailable");
  expect((await getShowcaseSession()).schedule).toEqual([]);
});

test("a new booking racing an operator cancellation never shares a slot with the original", async () => {
  const stage = await artist("stage");
  const original = await artist();
  const contender = await artist();
  const edition = await publishedEdition(400);
  const slot = edition.slots[0];
  const booked = await reserve(slot, original);
  const [replacement, cancelled] = await Promise.all([
    slotReady(slot, contender),
    executeShowcaseControl(stage.id, performanceAction(booked.performancePublicId)),
  ]);
  expect(cancelled.ok).toBe(true);
  if (!replacement.ok) {
    expect(replacement.error).toBe("slot-occupied");
    expect(await slotReady(slot, contender)).toMatchObject({ ok: true });
  }
  expect(await getPerformanceHistory(booked.performancePublicId)).toMatchObject({
    status: "cancelled",
    startsAt: booked.startsAt,
    endsAt: booked.endsAt,
  });
  expect(
    await database
      .selectFrom("performance_reservations")
      .select("user_id")
      .where("slot_id", "=", slot.id)
      .where("status", "=", "confirmed")
      .execute(),
  ).toEqual([{ user_id: contender.id }]);
});

test("waiting for the shared lock cannot carry stale cancellation or interruption authority across a time boundary", async () => {
  const stage = await artist("stage");
  const owner = await artist();
  const edition = await publishedEdition(360);
  const booked = await reserve(edition.slots[0], owner);

  for (const [action, boundary] of [
    ["cancel-performance", booked.startsAt],
    ["interrupt-performance", booked.endsAt],
  ] as const) {
    vi.setSystemTime(Date.parse(boundary) - 1);
    const entered = Promise.withResolvers<void>();
    const release = Promise.withResolvers<void>();
    const held = database.transaction().execute(async (transaction) => {
      await lockCommunityShowcase(transaction);
      entered.resolve();
      await release.promise;
    });
    await entered.promise;
    const queued = executeShowcaseControl(
      stage.id,
      performanceAction(booked.performancePublicId, action),
    );
    vi.setSystemTime(new Date(boundary));
    release.resolve();
    await held;
    expect(await queued).toEqual({ ok: false, error: "wrong-state" });
  }

  expect(await getPerformanceHistory(booked.performancePublicId)).toMatchObject({
    status: "completed",
  });
  expect((await getShowcaseControlPanel(stage.id))?.audit).toEqual([]);
});

test("concurrent withdrawal leaves no new active request and closes later audio authorization", async () => {
  const owner = await artist();
  const edition = await publishedEdition(400);
  const [booking, withdrawn] = await Promise.all([
    slotReady(edition.slots[0], owner),
    executeShowcaseControl(owner.id, withdrawal(owner.trackPublicId)),
  ]);
  expect(withdrawn.ok).toBe(true);
  if (booking.ok) {
    expect((await listMyReservations(owner.id)).reservations).toEqual([
      { ...booking.reservation, status: "cancelled", cancelledAt: at(0).toISOString() },
    ]);
    expect(
      await getLivePerformanceAudio(booking.reservation.performancePublicId, at(400)),
    ).toBeUndefined();
  } else expect(booking.error).toBe("track-unavailable");
  expect(await slotReady(edition.slots[0], owner)).toEqual({
    ok: false,
    error: "track-unavailable",
  });
});

test("permission revoked while a control is queued blocks the change before target lookup and audit", async () => {
  const stage = await artist("stage");
  const owner = await artist();
  const edition = await publishedEdition(390);
  const reservation = await reserve(edition.slots[0], owner);
  const entered = Promise.withResolvers<void>();
  const release = Promise.withResolvers<void>();
  const revoked = database.transaction().execute(async (transaction) => {
    await lockCommunityShowcase(transaction);
    await transaction
      .deleteFrom("showcase_operators")
      .where("user_id", "=", stage.id)
      .execute();
    entered.resolve();
    await release.promise;
  });
  await entered.promise;
  const pending = executeShowcaseControl(
    stage.id,
    performanceAction(reservation.performancePublicId),
  );
  release.resolve();
  await revoked;
  expect(await pending).toEqual({ ok: false, error: "forbidden" });
  expect(await getShowcaseControlPanel(stage.id)).toBeNull();
  expect((await listMyReservations(owner.id)).reservations).toEqual([reservation]);
  expect(
    await database.selectFrom("showcase_control_actions").select("id").execute(),
  ).toEqual([]);
});
