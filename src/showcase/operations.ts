import { activeGrant } from "./operators";
import "server-only";

import { createHash, randomUUID } from "node:crypto";
import type { InferResult, Kysely, Transaction } from "kysely";
import { database, persistDatabase } from "../db/database";
import type { Database } from "../db/types";
import { COMMUNITY_SHOWCASE_ID, lockCommunityShowcase } from "./lifecycle";
import {
  type ControlAudit,
  type ControlCommand,
  type ControlEdition,
  type ControlError,
  type ControlPerformance,
  type ControlTrack,
  type ControlTransition,
  contentOperationReasons,
  stageOperationReasons,
} from "./operation-contract";

export type {
  ControlAudit,
  ControlCommand,
  ControlEdition,
  ControlError,
  ControlPerformance,
  ControlTrack,
  ControlTransition,
  OperationReason,
} from "./operation-contract";

type Rejected = { ok: false; error: ControlError };
type ControlOutcome =
  | { ok: true; id: string; replayed: boolean; transitions: ControlTransition[] }
  | Rejected;
type Applied = { targetId: string; now: Date; transitions: ControlTransition[] };
type TrackCommand = Extract<ControlCommand, { trackPublicId: string }>;
type EditionCommand = Extract<ControlCommand, { action: "cancel-edition" }>;
type PerformanceCommand = Extract<ControlCommand, { performanceId: string }>;

function reject(error: ControlError): Rejected {
  return { ok: false, error };
}

async function controlPermissions(connection: Kysely<Database>, userId: string) {
  return connection
    .selectFrom("showcases")
    .select(({ exists, selectFrom }) => [
      exists(
        selectFrom("showcase_operators")
          .select("user_id")
          .where(activeGrant)
          .where("user_id", "=", userId),
      ).as("stage"),
      exists(
        selectFrom("showcase_content_operators")
          .select("user_id")
          .where(activeGrant)
          .where("user_id", "=", userId),
      ).as("content"),
    ])
    .where("id", "=", COMMUNITY_SHOWCASE_ID)
    .executeTakeFirstOrThrow();
}

export async function hasShowcaseControlAccess(userId: string) {
  const permissions = await controlPermissions(database, userId);
  return permissions.stage || permissions.content;
}

function affectedPerformances(connection: Kysely<Database>) {
  return connection
    .selectFrom("performances as performance")
    .leftJoin(
      "performance_reservations as reservation",
      "reservation.performance_id",
      "performance.id",
    )
    .leftJoin("tracks as track", "track.id", "performance.track_id")
    .select([
      "performance.id as internalId",
      "performance.public_id as id",
      "performance.starts_at as startsAt",
      "performance.ends_at as endsAt",
      "reservation.id as reservationInternalId",
      "reservation.public_id as reservationId",
      "reservation.edition_id as editionId",
      "reservation.status as reservationState",
      "track.public_id as trackPublicId",
      "track.title",
    ])
    .where("performance.showcase_id", "=", COMMUNITY_SHOWCASE_ID)
    .where("performance.status", "in", ["scheduled", "live"]);
}

type AffectedPerformance = InferResult<ReturnType<typeof affectedPerformances>>[number];

function performanceImpact(row: AffectedPerformance, now: Date): ControlPerformance {
  return {
    id: row.id,
    title: row.title,
    startsAt: new Date(row.startsAt).toISOString(),
    endsAt: new Date(row.endsAt).toISOString(),
    status: new Date(row.startsAt) <= now ? "live" : "scheduled",
    editionId: row.editionId,
    reservationId: row.reservationId,
  };
}

function reviewableTracks(connection: Kysely<Database>) {
  return connection
    .selectFrom("tracks")
    .select([
      "id as internalId",
      "public_id as id",
      "title",
      "active",
      "rights_confirmed as rightsConfirmed",
      "rights_withdrawn_at as withdrawnAt",
      "rights_blocked_at as blockedAt",
    ]);
}

function trackControlState(
  row: InferResult<ReturnType<typeof reviewableTracks>>[number],
): ControlTrack["state"] {
  if (row.blockedAt) return "blocked";
  if (row.withdrawnAt) return "withdrawn";
  return row.active && row.rightsConfirmed ? "available" : "unavailable";
}

async function stagePanel(transaction: Transaction<Database>, now: Date) {
  const editions = await transaction
    .selectFrom("showcase_editions")
    .select(["id", "title", "starts_at as startsAt", "ends_at as endsAt", "status"])
    .where("showcase_id", "=", COMMUNITY_SHOWCASE_ID)
    .where("ends_at", ">", now)
    .orderBy("starts_at")
    .orderBy("id")
    .limit(50)
    .execute();
  const slots = editions.length
    ? await transaction
        .selectFrom("performance_slots")
        .select([
          "id",
          "edition_id as editionId",
          "starts_at as startsAt",
          "ends_at as endsAt",
        ])
        .where(
          "edition_id",
          "in",
          editions.map(({ id }) => id),
        )
        .orderBy("starts_at")
        .orderBy("id")
        .execute()
    : [];
  const performances = await affectedPerformances(transaction)
    .where("performance.ends_at", ">", now)
    .orderBy("performance.starts_at")
    .orderBy("performance.id")
    .execute();
  const performanceImpacts = performances.map((row) => performanceImpact(row, now));
  const editionImpacts: ControlEdition[] = editions.map((row) => ({
    ...row,
    startsAt: new Date(row.startsAt).toISOString(),
    endsAt: new Date(row.endsAt).toISOString(),
    slots: slots
      .filter((slot) => slot.editionId === row.id)
      .map((slot) => ({
        id: slot.id,
        startsAt: new Date(slot.startsAt).toISOString(),
        endsAt: new Date(slot.endsAt).toISOString(),
      })),
    performances: performanceImpacts.filter(
      (performance) => performance.editionId === row.id,
    ),
  }));
  return { performances: performanceImpacts.slice(0, 100), editions: editionImpacts };
}

async function contentPanel(
  transaction: Transaction<Database>,
  trackPublicId: string | undefined,
  now: Date,
): Promise<ControlTrack[]> {
  const query = reviewableTracks(transaction);
  const tracks = trackPublicId
    ? await query.where("public_id", "=", trackPublicId).execute()
    : await query
        .orderBy("updated_at", "desc")
        .orderBy("public_id")
        .limit(30)
        .execute();
  if (!tracks.length) return [];
  const performances = await affectedPerformances(transaction)
    .where(
      "performance.track_id",
      "in",
      tracks.map(({ internalId }) => internalId),
    )
    .where("performance.ends_at", ">", now)
    .orderBy("performance.starts_at")
    .orderBy("performance.id")
    .execute();

  return tracks.map((track) => ({
    id: track.id,
    title: track.title,
    state: trackControlState(track),
    performances: performances
      .filter(({ trackPublicId }) => trackPublicId === track.id)
      .map((row) => performanceImpact(row, now)),
  }));
}

export async function getShowcaseControlPanel(userId: string, trackPublicId?: string) {
  return database.transaction().execute(async (transaction) => {
    await lockCommunityShowcase(transaction);
    const permissions = await controlPermissions(transaction, userId);
    if (!permissions.stage && !permissions.content) return null;

    const now = new Date();
    const stage = permissions.stage
      ? await stagePanel(transaction, now)
      : { performances: [], editions: [] };
    const tracks = permissions.content
      ? await contentPanel(transaction, trackPublicId, now)
      : [];
    const scopes: ("stage" | "content")[] = [];
    if (permissions.stage) scopes.push("stage");
    if (permissions.content) scopes.push("content");
    const audit = await transaction
      .selectFrom("showcase_control_actions")
      .select([
        "id",
        "action",
        "target_id as targetId",
        "reason",
        "executed_at as at",
        "transitions",
      ])
      .where("scope", "in", scopes)
      .orderBy("executed_at", "desc")
      .orderBy("id")
      .limit(30)
      .execute();
    const auditEntries: ControlAudit[] = audit.map((row) => ({
      ...row,
      at: new Date(row.at).toISOString(),
    }));
    return { permissions, ...stage, tracks, audit: auditEntries };
  });
}

async function endPerformance(
  transaction: Transaction<Database>,
  performance: AffectedPerformance,
  now: Date,
  status: "cancelled" | "interrupted",
): Promise<ControlTransition[]> {
  const cancelling = status === "cancelled";
  await transaction
    .updateTable("performances")
    .set({
      status,
      updated_at: now,
      ...(cancelling ? { cancelled_at: now } : { interrupted_at: now }),
    })
    .where("id", "=", performance.internalId)
    .executeTakeFirstOrThrow();

  const transitions: ControlTransition[] = [
    {
      entity: "performance",
      id: performance.id,
      from: cancelling ? "scheduled" : "live",
      to: status,
    },
  ];
  if (
    !performance.reservationInternalId ||
    !performance.reservationId ||
    performance.reservationState !== "confirmed"
  )
    return transitions;

  if (cancelling) {
    await transaction
      .updateTable("performance_reservations")
      .set({ status: "cancelled", cancelled_at: now })
      .where("id", "=", performance.reservationInternalId)
      .executeTakeFirstOrThrow();
  }
  // An interrupted reservation retains its occupancy. Its displayed state follows the performance.
  transitions.push({
    entity: "reservation",
    id: performance.reservationId,
    from: cancelling ? "confirmed" : "live",
    to: status,
  });
  return transitions;
}

async function applyPerformanceControl(
  transaction: Transaction<Database>,
  command: PerformanceCommand,
): Promise<Applied | Rejected> {
  const performance = await affectedPerformances(transaction)
    .where("performance.public_id", "=", command.performanceId)
    .executeTakeFirst();
  if (!performance) {
    const exists = await transaction
      .selectFrom("performances")
      .select("id")
      .where("showcase_id", "=", COMMUNITY_SHOWCASE_ID)
      .where("public_id", "=", command.performanceId)
      .executeTakeFirst();
    return reject(exists ? "wrong-state" : "not-found");
  }

  const now = new Date();
  if (new Date(performance.endsAt) <= now) return reject("wrong-state");
  const started = new Date(performance.startsAt) <= now;
  const interrupting = command.action === "interrupt-performance";
  if (started !== interrupting) return reject("wrong-state");
  return {
    targetId: command.performanceId,
    now,
    transitions: await endPerformance(
      transaction,
      performance,
      now,
      interrupting ? "interrupted" : "cancelled",
    ),
  };
}

async function applyEditionControl(
  transaction: Transaction<Database>,
  command: EditionCommand,
): Promise<Applied | Rejected> {
  const edition = await transaction
    .selectFrom("showcase_editions")
    .select(["id", "status", "ends_at"])
    .where("id", "=", command.editionId)
    .where("showcase_id", "=", COMMUNITY_SHOWCASE_ID)
    .executeTakeFirst();
  if (!edition) return reject("not-found");
  if (edition.status === "cancelled") return reject("wrong-state");
  const candidates = await affectedPerformances(transaction)
    .where("reservation.edition_id", "=", edition.id)
    .where("performance.ends_at", ">", new Date())
    .orderBy("performance.id")
    .execute();
  const now = new Date();
  if (new Date(edition.ends_at) <= now) return reject("wrong-state");

  const active = candidates.filter((row) => new Date(row.endsAt) > now);
  const live = active.find((row) => new Date(row.startsAt) <= now);
  if ((live?.id ?? null) !== command.livePerformanceId)
    return reject("live-confirmation-required");

  await transaction
    .updateTable("showcase_editions")
    .set({ status: "cancelled", cancelled_at: now, updated_at: now })
    .where("id", "=", edition.id)
    .executeTakeFirstOrThrow();
  const transitions: ControlTransition[] = [
    { entity: "edition", id: edition.id, from: edition.status, to: "cancelled" },
  ];
  for (const performance of active) {
    if (performance.id === live?.id && command.liveAction === "leave-live") continue;
    transitions.push(
      ...(await endPerformance(
        transaction,
        performance,
        now,
        performance.id === live?.id ? "interrupted" : "cancelled",
      )),
    );
  }
  return { targetId: edition.id, now, transitions };
}

async function applyTrackControl(
  transaction: Transaction<Database>,
  userId: string,
  command: TrackCommand,
): Promise<Applied | Rejected> {
  const withdrawing = command.action === "withdraw-rights";
  let query = reviewableTracks(transaction).where(
    "public_id",
    "=",
    command.trackPublicId,
  );
  if (withdrawing) query = query.where("user_id", "=", userId);
  const track = await query.forUpdate().executeTakeFirst();
  if (!track) return reject("not-found");
  if (withdrawing ? track.withdrawnAt : track.blockedAt) return reject("wrong-state");
  const candidates = await affectedPerformances(transaction)
    .where("performance.track_id", "=", track.internalId)
    .where("performance.ends_at", ">", new Date())
    .orderBy("performance.id")
    .execute();
  const now = new Date();
  await transaction
    .updateTable("tracks")
    .set({
      active: false,
      rights_confirmed: false,
      updated_at: now,
      ...(withdrawing ? { rights_withdrawn_at: now } : { rights_blocked_at: now }),
    })
    .where("id", "=", track.internalId)
    .executeTakeFirstOrThrow();
  const transitions: ControlTransition[] = [
    {
      entity: "track",
      id: track.id,
      from: trackControlState(track),
      to: withdrawing && !track.blockedAt ? "withdrawn" : "blocked",
    },
  ];
  for (const performance of candidates) {
    if (new Date(performance.endsAt) <= now) continue;
    transitions.push(
      ...(await endPerformance(
        transaction,
        performance,
        now,
        new Date(performance.startsAt) <= now ? "interrupted" : "cancelled",
      )),
    );
  }
  return { targetId: track.id, now, transitions };
}

function validReason(command: ControlCommand) {
  if (command.action === "withdraw-rights")
    return command.reason === "rights-withdrawal";
  const reasons: readonly string[] =
    command.action === "block-content"
      ? contentOperationReasons
      : stageOperationReasons;
  return reasons.includes(command.reason);
}

export async function executeShowcaseControl(
  userId: string,
  command: ControlCommand,
): Promise<ControlOutcome> {
  if (!validReason(command)) return reject("invalid-reason");
  const { requestId, ...input } = command;
  const inputHash = createHash("sha256")
    .update(
      JSON.stringify(
        Object.entries(input).sort(([left], [right]) =>
          left.localeCompare(right, "en"),
        ),
      ),
    )
    .digest("hex");
  const scope = "trackPublicId" in command ? "content" : "stage";

  const result = await database
    .transaction()
    .execute(async (transaction): Promise<ControlOutcome> => {
      await lockCommunityShowcase(transaction);
      if (
        command.action !== "withdraw-rights" &&
        !(await controlPermissions(transaction, userId))[scope]
      )
        return reject("forbidden");

      const existing = await transaction
        .selectFrom("showcase_control_actions")
        .select(["id", "input_hash", "transitions"])
        .where("actor_user_id", "=", userId)
        .where("request_id", "=", requestId)
        .executeTakeFirst();
      if (existing) {
        return existing.input_hash === inputHash
          ? {
              ok: true,
              id: existing.id,
              replayed: true,
              transitions: existing.transitions,
            }
          : reject("request-conflict");
      }

      let applied: Applied | Rejected;
      if ("trackPublicId" in command)
        applied = await applyTrackControl(transaction, userId, command);
      else if (command.action === "cancel-edition")
        applied = await applyEditionControl(transaction, command);
      else applied = await applyPerformanceControl(transaction, command);
      if ("ok" in applied) return applied;

      const id = randomUUID();
      await transaction
        .insertInto("showcase_control_actions")
        .values({
          id,
          actor_user_id: userId,
          scope,
          action: command.action,
          target_id: applied.targetId,
          reason: command.reason,
          executed_at: applied.now,
          request_id: requestId,
          input_hash: inputHash,
          transitions: JSON.stringify(applied.transitions),
        })
        .executeTakeFirstOrThrow();
      return { ok: true, id, replayed: false, transitions: applied.transitions };
    });

  if (result.ok) await persistDatabase();
  return result;
}
