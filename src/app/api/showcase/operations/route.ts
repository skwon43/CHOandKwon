import { z } from "zod";
import { isSameOrigin } from "../../../../auth/request-origin";
import { getSession } from "../../../../auth/server";
import {
  contentOperationReasons,
  stageOperationReasons,
} from "../../../../showcase/operation-contract";
import {
  executeShowcaseControl,
  getShowcaseControlPanel,
} from "../../../../showcase/operations";

const uuid = z.uuid().transform((id) => id.toLowerCase());
const stage = { requestId: uuid, reason: z.enum(stageOperationReasons) };
const schema = z.discriminatedUnion("action", [
  z.strictObject({
    ...stage,
    action: z.literal("cancel-performance"),
    performanceId: uuid,
  }),
  z.strictObject({
    ...stage,
    action: z.literal("interrupt-performance"),
    performanceId: uuid,
  }),
  z.strictObject({
    ...stage,
    action: z.literal("cancel-edition"),
    editionId: uuid,
    liveAction: z.enum(["leave-live", "interrupt-live"]),
    livePerformanceId: uuid.nullable(),
  }),
  z.strictObject({
    requestId: uuid,
    reason: z.enum(contentOperationReasons),
    action: z.literal("block-content"),
    trackPublicId: uuid,
  }),
]);

export type ShowcaseControlRequest = z.infer<typeof schema>;

const headers = { "Cache-Control": "private, no-store" };
const errorStatuses = {
  forbidden: 403,
  "not-found": 404,
  "wrong-state": 409,
  "live-confirmation-required": 409,
  "request-conflict": 409,
  "invalid-reason": 400,
};

function failure(code: string, status: number) {
  return Response.json({ code }, { status, headers });
}

export const dynamic = "force-dynamic";

export async function GET(request: Request) {
  if (!isSameOrigin(request)) return failure("forbidden", 403);
  const session = await getSession(request.headers);
  if (!session) return failure("unauthorized", 401);
  const ids = new URL(request.url).searchParams.getAll("trackId");
  const trackId = ids.length === 1 ? uuid.safeParse(ids[0]) : undefined;
  if (ids.length > 1 || (trackId && !trackId.success))
    return failure("invalid-request", 400);
  const panel = await getShowcaseControlPanel(session.user.id, trackId?.data);
  return panel ? Response.json(panel, { headers }) : failure("forbidden", 403);
}

export async function POST(request: Request) {
  if (!isSameOrigin(request)) return failure("forbidden", 403);
  const session = await getSession(request.headers);
  if (!session) return failure("unauthorized", 401);
  if (
    request.headers.get("content-type")?.split(";")[0]?.trim().toLowerCase() !==
    "application/json"
  ) {
    return failure("invalid-request", 415);
  }
  const parsed = schema.safeParse(await request.json().catch(() => null));
  if (!parsed.success) return failure("invalid-request", 400);
  const result = await executeShowcaseControl(session.user.id, parsed.data);
  if (!result.ok) return failure(result.error, errorStatuses[result.error]);
  return Response.json(result, { headers });
}
