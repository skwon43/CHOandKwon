import { activeGrant } from "../showcase/operators";
import "server-only";

import { randomUUID } from "node:crypto";
import { type Kysely, sql, type Transaction } from "kysely";
import { z } from "zod";
import { database, persistDatabase } from "../db/database";
import type { Database } from "../db/types";
import { hasActiveWorldChatLease } from "./world-chat-server";
import {
  type WorldReportEvidence,
  type WorldReportInput,
  type WorldReportQueue,
  type WorldReportReview,
  type WorldReportStatus,
  worldReportReasons,
  worldReportStatuses,
} from "./world-moderation-contract";
import type { WorldSocialViewer } from "./world-social-access";
import { worldSocialPairKey, worldSocialPeer } from "./world-social-peer";
import { worldBlockedPeerIds } from "./world-social-privacy";

const pageSize = 20;
const maximumReports = 5;
const reportWindowMs = 10 * 60 * 1_000;

const optionalNote = (limit: number) =>
  z
    .string()
    .max(limit)
    .trim()
    .refine((text) => text.isWellFormed() && !text.includes("\0"))
    .transform((text) => text || undefined)
    .optional();

export const worldReportInput = z.strictObject({
  targetId: z.uuid().transform((id) => id.toLowerCase()),
  reason: z.enum(worldReportReasons),
  details: optionalNote(1000),
  evidence: z
    .strictObject({
      kind: z.enum(["world-chat", "direct-message"]),
      id: z.int().positive().max(2_147_483_647),
    })
    .optional(),
});

export const worldReportReviewInput = z.strictObject({
  reportId: z.uuid(),
  action: z.enum(["review", "resolve"]),
  note: optionalNote(500),
});

export function parseWorldReportQueue(params: URLSearchParams) {
  const statuses = params.getAll("status");
  const cursors = params.getAll("before");
  const status = z.enum(worldReportStatuses).safeParse(statuses[0] ?? "received");
  const raw = cursors[0];
  if (
    !status.success ||
    statuses.length > 1 ||
    cursors.length > 1 ||
    (raw !== undefined &&
      (!/^[1-9][0-9]{0,9}$/.test(raw) || Number(raw) > 2_147_483_647))
  ) {
    return null;
  }
  return { status: status.data, before: raw === undefined ? undefined : Number(raw) };
}

type ReportAccess = WorldSocialViewer & {
  roomKey: string;
  connectionId?: string;
};

async function reportEvidence(
  transaction: Transaction<Database>,
  access: ReportAccess,
  targetUserId: string,
  evidence: WorldReportEvidence,
) {
  if (evidence.kind === "direct-message") {
    const pair = worldSocialPairKey(access.userId, targetUserId);
    // Historical participation is sufficient for reporting abuse after a block.
    return transaction
      .selectFrom("world_social_messages")
      .select(["body", "sent_at"])
      .where("id", "=", evidence.id)
      .where("low_user_id", "=", pair.low_user_id)
      .where("high_user_id", "=", pair.high_user_id)
      .where("sender_user_id", "=", targetUserId)
      .executeTakeFirst();
  }

  if (
    !access.connectionId ||
    !(await hasActiveWorldChatLease(
      transaction,
      {
        publicId: access.identity.publicId,
        roomKey: access.roomKey,
        connectionId: access.connectionId,
      },
      true,
    ))
  ) {
    return;
  }

  return transaction
    .selectFrom("world_chat_messages")
    .select(["body", "sent_at"])
    .where("id", "=", evidence.id)
    .where("room_key", "=", access.roomKey)
    .where("sender_user_id", "=", targetUserId)
    .where("sender_user_id", "not in", worldBlockedPeerIds(transaction, access.userId))
    .executeTakeFirst();
}

export async function submitWorldReport(access: ReportAccess, input: WorldReportInput) {
  const result = await database.transaction().execute(async (transaction) => {
    const target = await worldSocialPeer(transaction, access, input.targetId);
    if (!target || target.userId === access.userId)
      return { kind: "unavailable" } as const;

    const reportLock = `world-report:${access.userId}`;
    await sql`SELECT pg_advisory_xact_lock(hashtextextended(${reportLock}, 0))`.execute(
      transaction,
    );
    const { now } = await transaction
      .selectNoFrom(sql<Date>`clock_timestamp()`.as("now"))
      .executeTakeFirstOrThrow();
    const recent = await transaction
      .selectFrom("world_venue_reports")
      .select("created_at")
      .where("reporter_user_id", "=", access.userId)
      .where("created_at", ">", new Date(now.getTime() - reportWindowMs))
      .orderBy("created_at", "desc")
      .limit(maximumReports)
      .execute();
    const earliest = recent.at(maximumReports - 1)?.created_at;
    if (earliest) {
      const remaining = earliest.getTime() + reportWindowMs - now.getTime();
      return { kind: "limited", retrySeconds: Math.ceil(remaining / 1000) } as const;
    }

    const evidence = input.evidence
      ? await reportEvidence(transaction, access, target.userId, input.evidence)
      : undefined;
    if (input.evidence && !evidence) return { kind: "unavailable" } as const;

    const id = randomUUID();
    await transaction
      .insertInto("world_venue_reports")
      .values({
        id,
        reporter_user_id: access.userId,
        target_user_id: target.userId,
        target_public_id: input.targetId,
        reason: input.reason,
        details: input.details ?? null,
        status: "received",
        evidence_kind: input.evidence?.kind ?? null,
        evidence_id: input.evidence?.id ?? null,
        evidence_body: evidence?.body ?? null,
        evidence_sent_at: evidence?.sent_at ?? null,
        created_at: now,
      })
      .execute();
    await transaction
      .insertInto("world_venue_report_events")
      .values({
        report_id: id,
        status: "received",
        actor_user_id: access.userId,
        note: null,
        created_at: now,
      })
      .execute();

    return { kind: "ok", id, status: "received" } as const;
  });

  if (result.kind === "ok") await persistDatabase();
  return result;
}

async function hasReportPermission(db: Kysely<Database>, userId: string) {
  const operator = await db
    .selectFrom("showcase_content_operators")
    .select("user_id")
    .where(activeGrant)
    .where("user_id", "=", userId)
    .forShare()
    .executeTakeFirst();
  return Boolean(operator);
}

export async function listWorldReports(
  userId: string,
  status: WorldReportStatus = "received",
  before?: number,
): Promise<WorldReportQueue | null> {
  return database.transaction().execute(async (transaction) => {
    if (!(await hasReportPermission(transaction, userId))) return null;

    let query = transaction
      .selectFrom("world_venue_reports as report")
      .leftJoin("profiles as target", "target.public_id", "report.target_public_id")
      .select([
        "report.id",
        "report.sequence",
        "report.target_public_id as targetId",
        "target.display_name as displayName",
        "report.reason",
        "report.details",
        "report.status",
        "report.created_at as createdAt",
        "report.evidence_kind as evidenceKind",
        "report.evidence_id as evidenceId",
        "report.evidence_body as evidenceBody",
        "report.evidence_sent_at as evidenceSentAt",
      ])
      .where("report.status", "=", status);
    if (before !== undefined) query = query.where("report.sequence", "<", before);
    const rows = await query
      .orderBy("report.sequence", "desc")
      .limit(pageSize + 1)
      .forShare("report")
      .execute();
    const page = rows.slice(0, pageSize);
    if (!page.length) return { reports: [], nextCursor: null };

    const events = await transaction
      .selectFrom("world_venue_report_events")
      .select(["report_id as reportId", "status", "created_at as createdAt", "note"])
      .where(
        "report_id",
        "in",
        page.map(({ id }) => id),
      )
      .orderBy("created_at")
      .execute();
    const timeline = Map.groupBy(events, ({ reportId }) => reportId);

    return {
      reports: page.map(
        ({
          sequence: _sequence,
          evidenceKind,
          evidenceId,
          evidenceBody,
          evidenceSentAt,
          createdAt,
          ...report
        }) => ({
          ...report,
          createdAt: createdAt.getTime(),
          evidence:
            evidenceKind &&
            evidenceId !== null &&
            evidenceBody !== null &&
            evidenceSentAt
              ? {
                  kind: evidenceKind,
                  id: evidenceId,
                  text: evidenceBody,
                  sentAt: evidenceSentAt.getTime(),
                }
              : null,
          events: (timeline.get(report.id) ?? []).map(
            ({ reportId: _reportId, createdAt, ...event }) => ({
              ...event,
              createdAt: createdAt.getTime(),
            }),
          ),
        }),
      ),
      nextCursor: rows.length > pageSize ? (page.at(-1)?.sequence ?? null) : null,
    };
  });
}

export async function reviewWorldReport(userId: string, command: WorldReportReview) {
  const result = await database.transaction().execute(async (transaction) => {
    if (!(await hasReportPermission(transaction, userId)))
      return { kind: "forbidden" } as const;
    const report = await transaction
      .selectFrom("world_venue_reports")
      .select("status")
      .where("id", "=", command.reportId)
      .forUpdate()
      .executeTakeFirst();
    if (!report) return { kind: "missing" } as const;

    const next = command.action === "review" ? "reviewing" : "resolved";
    const required = command.action === "review" ? "received" : "reviewing";
    if (report.status === next)
      return { kind: "ok", status: next, replayed: true } as const;
    if (report.status !== required) return { kind: "conflict" } as const;

    await transaction
      .updateTable("world_venue_reports")
      .set({ status: next })
      .where("id", "=", command.reportId)
      .execute();
    await transaction
      .insertInto("world_venue_report_events")
      .values({
        report_id: command.reportId,
        status: next,
        actor_user_id: userId,
        note: command.note ?? null,
        created_at: sql<Date>`clock_timestamp()`,
      })
      .execute();
    return { kind: "ok", status: next, replayed: false } as const;
  });

  if (result.kind === "ok" && !result.replayed) await persistDatabase();
  return result;
}
