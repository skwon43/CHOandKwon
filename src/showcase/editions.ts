import { activeGrant } from "./operators";
import "server-only";

import { createHash, randomUUID } from "node:crypto";
import type { Selectable, Transaction } from "kysely";
import { database, persistDatabase } from "../db/database";
import type { Database, ShowcaseEditionTable } from "../db/types";
import { COMMUNITY_SHOWCASE_ID, lockCommunityShowcase } from "./lifecycle";
import { isShowcaseOperator } from "./operators";
import {
  getReservationCloseTime,
  getSlotReservationAvailability,
} from "./reservation-policy";
import {
  DEFAULT_SLOT_SECONDS,
  parseScheduleInstant,
  type ShowcaseScheduleCommand,
} from "./schedule-input";

type ShowcaseSlot = {
  id: string;
  startsAt: string;
  endsAt: string;
  bookable: boolean;
  stageSeconds: number;
  turnoverSeconds: number;
  occupied: boolean;
  reservationAvailability: ReturnType<typeof getSlotReservationAvailability>;
  reservationClosesAt: string;
};

type EditionSchedule = {
  id: string;
  title: string;
  description: string | null;
  startsAt: string;
  endsAt: string;
  timeZone: string;
  slots: ShowcaseSlot[];
};

export type PublicShowcaseEdition = EditionSchedule & {
  publishedAt: string;
  cancelledAt?: string;
};
export type ManagedShowcaseEdition = EditionSchedule & {
  status: "draft" | "published" | "cancelled";
  createdAt: string;
  updatedAt: string;
  publishedAt: string | null;
  cancelledAt?: string;
};

const MAX_LISTED_EDITIONS = 50;

async function readEditionSchedules(
  operatorId?: string,
  now = new Date(),
  publicId?: string,
  publicCutoff = now,
): Promise<ManagedShowcaseEdition[]> {
  let editions = database
    .selectFrom("showcase_editions")
    .selectAll()
    .where("showcase_id", "=", COMMUNITY_SHOWCASE_ID);

  if (operatorId) {
    editions = editions
      .where(({ exists, selectFrom }) =>
        exists(
          selectFrom("showcase_operators")
            .select("user_id")
            .where(activeGrant)
            .where("user_id", "=", operatorId),
        ),
      )
      .orderBy("starts_at", "desc");
  } else {
    editions = editions
      .where("status", "in", ["published", "cancelled"])
      .where("published_at", "is not", null)
      .where("ends_at", ">", publicCutoff)
      .orderBy("starts_at", "asc");
    if (publicId) editions = editions.where("id", "=", publicId);
  }

  const rows = await database
    .selectFrom(editions.orderBy("id").limit(MAX_LISTED_EDITIONS).as("edition"))
    .leftJoin("performance_slots as slot", "slot.edition_id", "edition.id")
    .leftJoin("performance_reservations as reservation", (join) =>
      join
        .onRef("reservation.slot_id", "=", "slot.id")
        .on("reservation.status", "=", "confirmed"),
    )
    .selectAll("edition")
    .select([
      "slot.id as slotId",
      "slot.starts_at as slotStartsAt",
      "slot.ends_at as slotEndsAt",
      "slot.bookable as slotBookable",
      "slot.turnover_seconds as turnoverSeconds",
    ])
    .select((eb) => eb("reservation.slot_id", "is not", null).as("slotOccupied"))
    .orderBy("edition.starts_at", operatorId ? "desc" : "asc")
    .orderBy("edition.id")
    .orderBy("slot.starts_at")
    .execute();

  const grouped = new Map<string, ManagedShowcaseEdition>();
  for (const row of rows) {
    let edition = grouped.get(row.id);
    if (!edition) {
      edition = {
        id: row.id,
        title: row.title,
        description: row.description,
        startsAt: new Date(row.starts_at).toISOString(),
        endsAt: new Date(row.ends_at).toISOString(),
        timeZone: row.time_zone,
        status: row.status,
        createdAt: new Date(row.created_at).toISOString(),
        updatedAt: new Date(row.updated_at).toISOString(),
        publishedAt: row.published_at ? new Date(row.published_at).toISOString() : null,
        ...(row.cancelled_at
          ? { cancelledAt: new Date(row.cancelled_at).toISOString() }
          : {}),
        slots: [],
      };
      grouped.set(row.id, edition);
    }
    if (
      row.slotId &&
      row.slotStartsAt &&
      row.slotEndsAt &&
      row.slotBookable !== null &&
      row.turnoverSeconds !== null
    ) {
      const startsAt = new Date(row.slotStartsAt);
      const endsAt = new Date(row.slotEndsAt);
      edition.slots.push({
        id: row.slotId,
        startsAt: startsAt.toISOString(),
        endsAt: endsAt.toISOString(),
        bookable: row.slotBookable && row.status !== "cancelled",
        stageSeconds:
          Math.floor((endsAt.getTime() - startsAt.getTime()) / 1_000) -
          row.turnoverSeconds,
        turnoverSeconds: row.turnoverSeconds,
        occupied: Boolean(row.slotOccupied),
        reservationAvailability: getSlotReservationAvailability(
          {
            startsAt,
            bookable: row.slotBookable && row.status === "published",
            occupied: Boolean(row.slotOccupied),
          },
          now,
        ),
        reservationClosesAt: getReservationCloseTime(startsAt).toISOString(),
      });
    }
  }
  return [...grouped.values()];
}

function publicEdition(
  edition: ManagedShowcaseEdition,
): PublicShowcaseEdition | undefined {
  if (!edition.publishedAt) return undefined;
  return {
    id: edition.id,
    title: edition.title,
    description: edition.description,
    startsAt: edition.startsAt,
    endsAt: edition.endsAt,
    timeZone: edition.timeZone,
    publishedAt: edition.publishedAt,
    ...(edition.cancelledAt ? { cancelledAt: edition.cancelledAt } : {}),
    slots: edition.slots,
  };
}

export async function listPublicShowcaseEditions(
  now = new Date(),
): Promise<PublicShowcaseEdition[]> {
  return (await readEditionSchedules(undefined, now)).flatMap(
    (edition) => publicEdition(edition) ?? [],
  );
}

export async function getPublicShowcaseEdition(
  publicId: string,
  now = new Date(),
  publicCutoff = now,
) {
  const [edition] = await readEditionSchedules(undefined, now, publicId, publicCutoff);
  return edition ? publicEdition(edition) : undefined;
}

export async function listManagedShowcaseEditions(userId: string) {
  if (!(await isShowcaseOperator(database, userId))) return null;
  return readEditionSchedules(userId);
}

export async function findProtectedShowcaseSlotEnd(
  transaction: Transaction<Database>,
  startsAt: Date,
  endsAt: Date,
) {
  const slot = await transaction
    .selectFrom("performance_slots as slot")
    .innerJoin("showcase_editions as edition", "edition.id", "slot.edition_id")
    .select("slot.ends_at")
    .where("edition.showcase_id", "=", COMMUNITY_SHOWCASE_ID)
    .where("edition.status", "=", "published")
    .where("slot.starts_at", "<", endsAt)
    .where("slot.ends_at", ">", startsAt)
    .orderBy("slot.ends_at", "desc")
    .limit(1)
    .executeTakeFirst();
  return slot ? new Date(slot.ends_at).toISOString() : null;
}

type Rejection = {
  status: "not-found" | "forbidden" | "conflict" | "invalid";
  code: string;
};
type Applied = { status: "applied"; editionId: string; slotId?: string };
type ScheduleOutcome = Rejection | { status: "ok"; id: string; replayed: boolean };

type CreateEdition = Extract<ShowcaseScheduleCommand, { action: "create-edition" }>;
type AddSlot = Extract<ShowcaseScheduleCommand, { action: "add-slot" }>;

async function createEdition(
  transaction: Transaction<Database>,
  command: CreateEdition,
): Promise<Applied | Rejection> {
  const startsAt = parseScheduleInstant(command.startsAt, command.timeZone);
  const endsAt = parseScheduleInstant(command.endsAt, command.timeZone);
  if (!startsAt || !endsAt || endsAt <= startsAt)
    return { status: "invalid", code: "invalid-time" };

  const editionId = randomUUID();
  await transaction
    .insertInto("showcase_editions")
    .values({
      id: editionId,
      showcase_id: COMMUNITY_SHOWCASE_ID,
      title: command.title,
      description: command.description || null,
      starts_at: startsAt,
      ends_at: endsAt,
      time_zone: command.timeZone,
    })
    .executeTakeFirstOrThrow();
  return { status: "applied", editionId };
}

async function addSlot(
  transaction: Transaction<Database>,
  command: AddSlot,
  edition: Selectable<ShowcaseEditionTable>,
  now: Date,
): Promise<Applied | Rejection> {
  if (edition.status !== "draft")
    return { status: "conflict", code: "edition-not-draft" };
  const startsAt = parseScheduleInstant(command.startsAt, edition.time_zone);
  if (!startsAt) return { status: "invalid", code: "invalid-time" };
  const endsAt = command.endsAt
    ? parseScheduleInstant(command.endsAt, edition.time_zone)
    : new Date(startsAt.getTime() + DEFAULT_SLOT_SECONDS * 1_000);
  if (!endsAt || endsAt <= startsAt) return { status: "invalid", code: "invalid-time" };
  if (startsAt < new Date(edition.starts_at) || endsAt > new Date(edition.ends_at)) {
    return { status: "invalid", code: "outside-edition" };
  }

  const turnoverSeconds = command.turnoverSeconds ?? 0;
  if (endsAt.getTime() - startsAt.getTime() < (turnoverSeconds + 1) * 1_000) {
    return { status: "invalid", code: "invalid-turnover" };
  }

  const overlap = await transaction
    .selectFrom("performance_slots")
    .select("id")
    .where("edition_id", "=", edition.id)
    .where("starts_at", "<", endsAt)
    .where("ends_at", ">", startsAt)
    .limit(1)
    .executeTakeFirst();
  if (overlap) return { status: "conflict", code: "slot-overlap" };

  const slotId = randomUUID();
  await transaction
    .insertInto("performance_slots")
    .values({
      id: slotId,
      edition_id: edition.id,
      starts_at: startsAt,
      ends_at: endsAt,
      bookable: command.bookable ?? true,
      turnover_seconds: turnoverSeconds,
    })
    .executeTakeFirstOrThrow();
  await transaction
    .updateTable("showcase_editions")
    .set({ updated_at: now })
    .where("id", "=", edition.id)
    .executeTakeFirstOrThrow();
  return { status: "applied", editionId: edition.id, slotId };
}

async function publishEdition(
  transaction: Transaction<Database>,
  edition: Selectable<ShowcaseEditionTable>,
  now: Date,
): Promise<Applied | Rejection> {
  if (edition.status !== "draft")
    return { status: "conflict", code: "edition-not-draft" };
  if (new Date(edition.starts_at) <= now)
    return { status: "conflict", code: "edition-started" };

  const firstSlot = await transaction
    .selectFrom("performance_slots")
    .select("id")
    .where("edition_id", "=", edition.id)
    .limit(1)
    .executeTakeFirst();
  if (!firstSlot) return { status: "conflict", code: "edition-empty" };

  // Published slots stay within their immutable edition. Checking the edition envelope protects both.
  const editionOverlap = await transaction
    .selectFrom("showcase_editions")
    .select("id")
    .where("showcase_id", "=", COMMUNITY_SHOWCASE_ID)
    .where("status", "=", "published")
    .where("starts_at", "<", edition.ends_at)
    .where("ends_at", ">", edition.starts_at)
    .limit(1)
    .executeTakeFirst();
  if (editionOverlap) return { status: "conflict", code: "edition-overlap" };

  const performanceOverlap = await transaction
    .selectFrom("performances as performance")
    .innerJoin("performance_slots as slot", (join) =>
      join
        .onRef("performance.starts_at", "<", "slot.ends_at")
        .onRef("performance.ends_at", ">", "slot.starts_at"),
    )
    .select("performance.id")
    .where("slot.edition_id", "=", edition.id)
    .where("performance.showcase_id", "=", COMMUNITY_SHOWCASE_ID)
    .where("performance.status", "in", ["scheduled", "live"])
    .limit(1)
    .executeTakeFirst();
  if (performanceOverlap) return { status: "conflict", code: "performance-overlap" };

  await transaction
    .updateTable("showcase_editions")
    .set({ status: "published", published_at: now, updated_at: now })
    .where("id", "=", edition.id)
    .executeTakeFirstOrThrow();
  return { status: "applied", editionId: edition.id };
}

async function applyScheduleCommand(
  transaction: Transaction<Database>,
  command: ShowcaseScheduleCommand,
): Promise<Applied | Rejection> {
  if (command.action === "create-edition") return createEdition(transaction, command);

  const edition = await transaction
    .selectFrom("showcase_editions")
    .selectAll()
    .where("showcase_id", "=", COMMUNITY_SHOWCASE_ID)
    .where("id", "=", command.editionId)
    .executeTakeFirst();
  if (!edition) return { status: "not-found", code: "edition-not-found" };

  const now = new Date();
  if (command.action === "add-slot") return addSlot(transaction, command, edition, now);
  if (command.action === "publish-edition")
    return publishEdition(transaction, edition, now);

  if (edition.status !== "published")
    return { status: "conflict", code: "edition-not-published" };
  if (new Date(edition.starts_at) <= now)
    return { status: "conflict", code: "edition-started" };
  const reservation = await transaction
    .selectFrom("performance_reservations")
    .select("id")
    .where("edition_id", "=", edition.id)
    .where("status", "=", "confirmed")
    .where("ends_at", ">", now)
    .executeTakeFirst();
  if (reservation) return { status: "conflict", code: "edition-reserved" };

  await transaction
    .updateTable("showcase_editions")
    .set({ status: "draft", published_at: null, updated_at: now })
    .where("id", "=", edition.id)
    .executeTakeFirstOrThrow();
  return { status: "applied", editionId: edition.id };
}

export async function executeShowcaseScheduleCommand(
  userId: string,
  command: ShowcaseScheduleCommand,
): Promise<ScheduleOutcome> {
  const input = Object.entries(command)
    .filter(([key]) => key !== "requestId")
    .sort(([left], [right]) => left.localeCompare(right, "en"));
  const inputHash = createHash("sha256").update(JSON.stringify(input)).digest("hex");
  const outcome = await database
    .transaction()
    .execute(async (transaction): Promise<ScheduleOutcome> => {
      await lockCommunityShowcase(transaction);
      if (!(await isShowcaseOperator(transaction, userId)))
        return { status: "forbidden", code: "forbidden" };

      const existing = await transaction
        .selectFrom("showcase_operation_audit")
        .select(["edition_id", "slot_id", "input_hash"])
        .where("actor_user_id", "=", userId)
        .where("request_id", "=", command.requestId)
        .executeTakeFirst();
      if (existing) {
        const id = existing.slot_id ?? existing.edition_id;
        if (!id || existing.input_hash !== inputHash)
          return { status: "conflict", code: "idempotency-conflict" };
        return { status: "ok", id, replayed: true };
      }

      const applied = await applyScheduleCommand(transaction, command);
      if (applied.status !== "applied") return applied;

      await transaction
        .insertInto("showcase_operation_audit")
        .values({
          id: randomUUID(),
          action: command.action,
          actor_user_id: userId,
          edition_id: applied.editionId,
          slot_id: applied.slotId ?? null,
          request_id: command.requestId,
          input_hash: inputHash,
        })
        .executeTakeFirstOrThrow();
      return { status: "ok", id: applied.slotId ?? applied.editionId, replayed: false };
    });
  if (outcome.status === "ok") await persistDatabase();
  return outcome;
}
