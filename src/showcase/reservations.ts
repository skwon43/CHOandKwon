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
  status: "confirmed" | "live" | "completed" | "cancelled";
  reservedAt: string;
  startsAt: string;
  endsAt: string;
  cancelledAt: string | null;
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
  | "already-started";

type ReservationResult =
  | { ok: true; reservation: Reservation; replayed: boolean }
  | { ok: false; error: ReservationError };

type ReservationRequest = { slotId: string; trackPublicId: string; requestId: string };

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
    .select([
      "reservation.public_id as id",
      "edition.id as editionId",
      "edition.title as editionTitle",
      "slot.id as slotId",
      "slot.ends_at as slotEndsAt",
      "performance.public_id as performancePublicId",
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
  let status: Reservation["status"] = row.status;
  if (status === "confirmed" && startsAt <= now)
    status = endsAt <= now ? "completed" : "live";

  return {
    id: row.id,
    editionId: row.editionId,
    editionTitle: row.editionTitle,
    slotId: row.slotId,
    slotEndsAt: new Date(row.slotEndsAt).toISOString(),
    performancePublicId: row.performancePublicId,
    trackPublicId: row.trackPublicId,
    trackTitle: row.trackTitle,
    status,
    reservedAt: new Date(row.reservedAt).toISOString(),
    startsAt: startsAt.toISOString(),
    endsAt: endsAt.toISOString(),
    cancelledAt: row.cancelledAt ? new Date(row.cancelledAt).toISOString() : null,
    policyVersion: row.policyVersion,
  };
}

export async function listMyReservations(userId: string, now = new Date()) {
  const [rows, eligibleTracks] = await Promise.all([
    ownedReservationRows(database, userId)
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
  ]);
  return {
    reservations: rows.map((row) => reservationView(row, now)),
    eligibleTracks,
  };
}

export async function reservePerformanceSlot(
  userId: string,
  input: ReservationRequest,
): Promise<ReservationResult> {
  const requestHash = createHash("sha256")
    .update(
      JSON.stringify([input.slotId.toLowerCase(), input.trackPublicId.toLowerCase()]),
    )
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

      const active = await transaction
        .selectFrom("performances")
        .select("id")
        .where("showcase_id", "=", COMMUNITY_SHOWCASE_ID)
        .where("artist_user_id", "=", userId)
        .where("status", "in", ["scheduled", "live"])
        .where("ends_at", ">", now)
        .limit(reservationPolicy.maxActiveRequests)
        .execute();
      if (active.length >= reservationPolicy.maxActiveRequests)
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

      await completeElapsedCommunityPerformances(transaction, reservedAt);
      const position = await nextCommunityPerformancePosition(transaction);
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
      await transaction
        .insertInto("performance_reservations")
        .values({
          id: randomUUID(),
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

      await transaction
        .updateTable("performances")
        .set({ status: "cancelled", updated_at: now })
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
