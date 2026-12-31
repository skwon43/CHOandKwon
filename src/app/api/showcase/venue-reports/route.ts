import { isSameOrigin } from "../../../../auth/request-origin";
import { getSession } from "../../../../auth/server";
import {
  canReviewReports,
  listWorldReports,
  parseWorldReportQueue,
  reviewWorldReport,
  worldReportReviewInput,
} from "../../../../venue/world-moderation";
import {
  readWorldSocialJson,
  worldSocialError,
  worldSocialHeaders,
} from "../../../../venue/world-social-access";

export const dynamic = "force-dynamic";

// Revalidate an open panel without polling report bodies or evidence.
export async function HEAD(request: Request) {
  const reply = (status: number) =>
    new Response(null, { status, headers: worldSocialHeaders });
  try {
    const session = await getSession(request.headers);
    if (!session) return reply(401);
    return reply((await canReviewReports(session.user.id)) ? 204 : 403);
  } catch {
    return reply(503);
  }
}

export async function GET(request: Request) {
  try {
    const session = await getSession(request.headers);
    if (!session) return worldSocialError(401, "unauthorized");
    const queue = parseWorldReportQueue(new URL(request.url).searchParams);
    if (!queue) return worldSocialError(400, "invalid-request");
    const result = await listWorldReports(session.user.id, queue.status, queue.before);
    return result
      ? Response.json(result, { headers: worldSocialHeaders })
      : worldSocialError(403, "forbidden");
  } catch {
    return worldSocialError(503, "unavailable");
  }
}

export async function POST(request: Request) {
  try {
    if (
      request.headers.get("sec-fetch-site") === "cross-site" ||
      !isSameOrigin(request)
    )
      return worldSocialError(403, "forbidden");
    const session = await getSession(request.headers);
    if (!session) return worldSocialError(401, "unauthorized");
    const input = await readWorldSocialJson(request, worldReportReviewInput);
    if (input.error) return worldSocialError(input.error, "invalid-request");
    const result = await reviewWorldReport(session.user.id, input.data);
    if (result.kind !== "ok") {
      const status = { forbidden: 403, missing: 404, conflict: 409 }[result.kind];
      return worldSocialError(status, result.kind);
    }
    return Response.json(
      { status: result.status, replayed: result.replayed },
      { headers: worldSocialHeaders },
    );
  } catch {
    return worldSocialError(503, "unavailable");
  }
}
