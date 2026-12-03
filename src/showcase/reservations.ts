import "server-only";

import { createHash, randomUUID } from "node:crypto";
import type { InferResult, Kysely } from "kysely";
import { database, persistDatabase } from "../db/database";
import type { Database } from "../db/types";
import { publicTrackRows } from "../tracks/public-query";
import {
  COMMUNITY_SHOWCASE_ID,
  completeElapsedCommunityPerformances,
  lockCommunityShowcase,
  nextCommunityPerformancePosition,
} from "./lifecycle";
import { getPerformanceState } from "./performance-state";
import {
  getSlotReservationAvailability,
  reservationPolicy,
  type SlotReservationAvailability,
} from "./reservation-policy";

export type Reservation = {
  id: string;
  editionId: string;
  editionTitle: string;
  slotId: string;
  slotEndsAt: string;
  performancePublicId: string;
  trackPublicId: string | null;
  trackTitle: string | null;
  status:
    | "confirmed"
    | "live"
    | "completed"
    | "cancelled"
    | "interrupted"
    | "rescheduled";
  reservedAt: string;
  startsAt: string;
  endsAt: string;
  cancelledAt: string | null;
  interruptedAt: string | null;
  replacementReservationId: string | null;
  policyVersion: string;
};

export type ReservationError =
  | "slot-unavailable"
  | "slot-occupied"
  | "outside-window"
  | "booking-closed"
  | "active-request"
  | "track-unavailable"
  | "track-too-long"
  | "request-conflict"
  | "not-found"
  | "already-started"
  | "same-slot"
  | "reservation-inactive";

type ReservationResult =
  | { ok: true; reservation: Reservation; replayed: boolean }
  | { ok: false; error: ReservationError };

type ReservationRequest = { slotId: string; trackPublicId: string; requestId: string };
type MoveRequest = ReservationRequest & { reservationId: string };

const availabilityErrors = {
  unavailable: "slot-unavailable",
  occupied: "slot-occupied",
  closed: "booking-closed",
  "outside-window": "outside-window",
} as const satisfies Record<
  Exclude<SlotReservationAvailability, "open">,
  ReservationError
>;

const MAX_LISTED_RESERVATIONS = 100;

function ownedReservationRows(connection: Kysely<Database>, userId: string) {
  return connection
    .selectFrom("performance_reservations as reservation")
    .innerJoin("showcase_editions as edition", "edition.id", "reservation.edition_id")
    .innerJoin("performance_slots as slot", "slot.id", "reservation.slot_id")
    .innerJoin(
      "performances as performance",
      "performance.id",
      "reservation.performance_id",
    )
    .leftJoin("tracks as track", (join) =>
      join
        .onRef("track.id", "=", "reservation.track_id")
        .onRef("track.user_id", "=", "reservation.user_id"),
    )
    .leftJoin(
      "performance_reservations as replacement",
      "replacement.id",
      "reservation.replaced_by_reservation_id",
    )
    .select([
      "reservation.public_id as id",
      "edition.id as editionId",
      "edition.title as editionTitle",
      "slot.id as slotId",
      "slot.ends_at as slotEndsAt",
      "performance.public_id as performancePublicId",
      "performance.status as performanceStatus",
      "performance.interrupted_at as interruptedAt",
      "replacement.public_id as replacementReservationId",
      "track.public_id as trackPublicId",
      "track.title as trackTitle",
      "reservation.status",
      "reservation.reserved_at as reservedAt",
      "reservation.starts_at as startsAt",
      "reservation.ends_at as endsAt",
      "reservation.cancelled_at as cancelledAt",
      "reservation.policy_version as policyVersion",
    ])
    .where("reservation.user_id", "=", userId);
}

type ReservationRow = InferResult<ReturnType<typeof ownedReservationRows>>[number];

function reservationView(row: ReservationRow, now: Date): Reservation {
  const startsAt = new Date(row.startsAt);
  const endsAt = new Date(row.endsAt);
  const state = getPerformanceState(
    {
      status: row.status === "cancelled" ? "cancelled" : row.performanceStatus,
      startsAt,
      endsAt,
      replacementReservationId: row.replacementReservationId,
    },
    now,
  );

  return {
    id: row.id,
    editionId: row.editionId,
    editionTitle: row.editionTitle,
    slotId: row.slotId,
    slotEndsAt: new Date(row.slotEndsAt).toISOString(),
    performancePublicId: row.performancePublicId,
    trackPublicId: row.trackPublicId,
    trackTitle: row.trackTitle,
    status: state === "scheduled" ? "confirmed" : state,
    reservedAt: new Date(row.reservedAt).toISOString(),
    startsAt: startsAt.toISOString(),
    endsAt: endsAt.toISOString(),
    cancelledAt: row.cancelledAt ? new Date(row.cancelledAt).toISOString() : null,
    interruptedAt: row.interruptedAt ? new Date(row.interruptedAt).toISOString() : null,
    replacementReservationId: row.replacementReservationId,
    policyVersion: row.policyVersion,
  };
}

export async function listMyReservations(
  userId: string,
  now = new Date(),
  focusedPublicId?: string,
) {
  const owned = ownedReservationRows(database, userId);
  const [rows, eligibleTracks, focused] = await Promise.all([
    owned
      .orderBy("reservation.starts_at", "desc")
      .orderBy("reservation.public_id")
      .limit(MAX_LISTED_RESERVATIONS)
      .execute(),
    publicTrackRows(database)
      .select([
        "tracks.public_id as publicId",
        "tracks.title",
        "tracks.duration_seconds as durationSeconds",
      ])
      .where("tracks.user_id", "=", userId)
      .orderBy("tracks.created_at", "desc")
      .orderBy("tracks.public_id")
      .execute(),
    focusedPublicId
      ? owned.where("reservation.public_id", "=", focusedPublicId).executeTakeFirst()
      : undefined,
  ]);
  const visible =
    focused && !rows.some(({ id }) => id === focused.id)
      ? [focused, ...rows.slice(0, MAX_LISTED_RESERVATIONS - 1)]
      : rows;
  return {
    reservations: visible.map((row) => reservationView(row, now)),
    eligibleTracks,
  };
}

export async function reservePerformanceSlot(
  userId: string,
  input: ReservationRequest,
): Promise<ReservationResult> {
  return assignPerformanceSlot(userId, input);
}

export async function movePerformanceReservation(
  userId: string,
  input: MoveRequest,
): Promise<ReservationResult> {
  return assignPerformanceSlot(userId, input, input.reservationId);
}

async function assignPerformanceSlot(
  userId: string,
  input: ReservationRequest,
  replacingReservationId?: string,
): Promise<ReservationResult> {
  const requestParts = [input.slotId.toLowerCase(), input.trackPublicId.toLowerCase()];
  if (replacingReservationId)
    requestParts.push("move", replacingReservationId.toLowerCase());
  const requestHash = createHash("sha256")
    .update(JSON.stringify(requestParts))
    .digest("hex");

  const result = await database
    .transaction()
    .execute(async (transaction): Promise<ReservationResult> => {
      await lockCommunityShowcase(transaction);

      const previous = await ownedReservationRows(transaction, userId)
        .select("reservation.request_hash as requestHash")
        .where("reservation.request_id", "=", input.requestId)
        .executeTakeFirst();
      if (previous) {
        return previous.requestHash === requestHash
          ? {
              ok: true,
              reservation: reservationView(previous, new Date()),
              replayed: true,
            }
          : { ok: false, error: "request-conflict" };
      }

      const replaced = replacingReservationId
        ? await ownedReservationRows(transaction, userId)
            .select([
              "reservation.id as internalId",
              "reservation.performance_id as internalPerformanceId",
            ])
            .where("reservation.public_id", "=", replacingReservationId)
            .executeTakeFirst()
        : undefined;
      if (replacingReservationId && !replaced) return { ok: false, error: "not-found" };
      if (replaced) {
        if (
          replaced.status !== "confirmed" ||
          replaced.performanceStatus === "interrupted"
        )
          return { ok: false, error: "reservation-inactive" };
        if (new Date(replaced.startsAt) <= new Date())
          return { ok: false, error: "already-started" };
        if (replaced.performanceStatus !== "scheduled")
          return { ok: false, error: "reservation-inactive" };
        if (input.slotId === replaced.slotId) return { ok: false, error: "same-slot" };
      }

      const slot = await transaction
        .selectFrom("performance_slots as slot")
        .innerJoin("showcase_editions as edition", "edition.id", "slot.edition_id")
        .leftJoin("performance_reservations as existing", (join) =>
          join
            .onRef("existing.slot_id", "=", "slot.id")
            .on("existing.status", "=", "confirmed"),
        )
        .select([
          "slot.id",
          "slot.edition_id as editionId",
          "slot.starts_at as startsAt",
          "slot.ends_at as endsAt",
          "slot.bookable",
          "slot.turnover_seconds as turnoverSeconds",
          "existing.id as occupiedId",
        ])
        .where("slot.id", "=", input.slotId)
        .where("edition.showcase_id", "=", COMMUNITY_SHOWCASE_ID)
        .where("edition.status", "=", "published")
        .executeTakeFirst();
      if (!slot) return { ok: false, error: "slot-unavailable" };

      const startsAt = new Date(slot.startsAt);
      const now = new Date();
      const reservationSlot = {
        startsAt,
        bookable: slot.bookable,
        occupied: slot.occupiedId !== null,
      };
      const availability = getSlotReservationAvailability(reservationSlot, now);
      if (availability !== "open")
        return { ok: false, error: availabilityErrors[availability] };

      let active = transaction
        .selectFrom("performances")
        .select("id")
        .where("showcase_id", "=", COMMUNITY_SHOWCASE_ID)
        .where("artist_user_id", "=", userId)
        .where("status", "in", ["scheduled", "live"])
        .where("ends_at", ">", now)
        .limit(reservationPolicy.maxActiveRequests);
      if (replaced) active = active.where("id", "!=", replaced.internalPerformanceId);
      if ((await active.execute()).length >= reservationPolicy.maxActiveRequests)
        return { ok: false, error: "active-request" };

      const track = await publicTrackRows(transaction)
        .select(["tracks.id", "tracks.duration_seconds as durationSeconds"])
        .where("tracks.public_id", "=", input.trackPublicId)
        .where("tracks.user_id", "=", userId)
        .forUpdate()
        .executeTakeFirst();
      if (!track) return { ok: false, error: "track-unavailable" };

      const durationMs = Math.ceil(track.durationSeconds * 1_000);
      if (!Number.isFinite(durationMs) || durationMs <= 0)
        return { ok: false, error: "track-unavailable" };

      const endsAt = new Date(startsAt.getTime() + durationMs);
      const stageEndsAt =
        new Date(slot.endsAt).getTime() - slot.turnoverSeconds * 1_000;
      if (endsAt.getTime() > stageEndsAt) return { ok: false, error: "track-too-long" };

      // The slot already excludes new Open Stage overlaps; also protect existing assignments.
      const overlap = await transaction
        .selectFrom("performances")
        .select("id")
        .where("showcase_id", "=", COMMUNITY_SHOWCASE_ID)
        .where("status", "in", ["scheduled", "live"])
        .where("starts_at", "<", endsAt)
        .where("ends_at", ">", startsAt)
        .executeTakeFirst();
      if (overlap) return { ok: false, error: "slot-occupied" };

      const reservedAt = new Date();
      const finalAvailability = getSlotReservationAvailability(
        reservationSlot,
        reservedAt,
      );
      if (finalAvailability !== "open")
        return { ok: false, error: availabilityErrors[finalAvailability] };
      if (replaced && new Date(replaced.startsAt) <= reservedAt)
        return { ok: false, error: "already-started" };

      await completeElapsedCommunityPerformances(transaction, reservedAt);
      const position = await nextCommunityPerformancePosition(transaction);
      if (replaced) {
        await transaction
          .updateTable("performances")
          .set({
            status: "cancelled",
            cancelled_at: reservedAt,
            updated_at: reservedAt,
          })
          .where("id", "=", replaced.internalPerformanceId)
          .executeTakeFirstOrThrow();
        await transaction
          .updateTable("performance_reservations")
          .set({ status: "cancelled", cancelled_at: reservedAt })
          .where("id", "=", replaced.internalId)
          .executeTakeFirstOrThrow();
      }
      const performanceId = randomUUID();
      await transaction
        .insertInto("performances")
        .values({
          id: performanceId,
          public_id: randomUUID(),
          showcase_id: COMMUNITY_SHOWCASE_ID,
          artist_user_id: userId,
          track_id: track.id,
          position,
          starts_at: startsAt,
          ends_at: endsAt,
          status: "scheduled",
          queue_request_id: null,
          queue_input_hash: null,
        })
        .executeTakeFirstOrThrow();

      const publicId = randomUUID();
      const reservationId = randomUUID();
      await transaction
        .insertInto("performance_reservations")
        .values({
          id: reservationId,
          public_id: publicId,
          edition_id: slot.editionId,
          slot_id: slot.id,
          user_id: userId,
          track_id: track.id,
          performance_id: performanceId,
          status: "confirmed",
          reserved_at: reservedAt,
          starts_at: startsAt,
          ends_at: endsAt,
          cancelled_at: null,
          request_id: input.requestId,
          request_hash: requestHash,
          policy_version: reservationPolicy.version,
        })
        .executeTakeFirstOrThrow();
      if (replaced) {
        await transaction
          .updateTable("performance_reservations")
          .set({ replaced_by_reservation_id: reservationId })
          .where("id", "=", replaced.internalId)
          .executeTakeFirstOrThrow();
      }

      const row = await ownedReservationRows(transaction, userId)
        .where("reservation.public_id", "=", publicId)
        .executeTakeFirstOrThrow();
      return {
        ok: true,
        reservation: reservationView(row, reservedAt),
        replayed: false,
      };
    });

  if (result.ok) await persistDatabase();
  return result;
}

export async function cancelPerformanceReservation(
  userId: string,
  reservationId: string,
): Promise<ReservationResult> {
  const result = await database
    .transaction()
    .execute(async (transaction): Promise<ReservationResult> => {
      await lockCommunityShowcase(transaction);
      const row = await ownedReservationRows(transaction, userId)
        .select([
          "reservation.id as internalId",
          "reservation.performance_id as performanceId",
        ])
        .where("reservation.public_id", "=", reservationId)
        .executeTakeFirst();
      if (!row) return { ok: false, error: "not-found" };

      const now = new Date();
      if (row.status === "cancelled")
        return { ok: true, reservation: reservationView(row, now), replayed: true };
      if (new Date(row.startsAt) <= now) return { ok: false, error: "already-started" };
      if (row.performanceStatus !== "scheduled")
        return { ok: false, error: "reservation-inactive" };

      await transaction
        .updateTable("performances")
        .set({ status: "cancelled", cancelled_at: now, updated_at: now })
        .where("id", "=", row.performanceId)
        .executeTakeFirstOrThrow();
      await transaction
        .updateTable("performance_reservations")
        .set({ status: "cancelled", cancelled_at: now })
        .where("id", "=", row.internalId)
        .executeTakeFirstOrThrow();
      return {
        ok: true,
        reservation: reservationView(
          { ...row, status: "cancelled", cancelledAt: now },
          now,
        ),
        replayed: false,
      };
    });

  if (result.ok) await persistDatabase();
  return result;
}
