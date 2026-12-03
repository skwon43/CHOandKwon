import { z } from "zod";
import { isSameOrigin } from "../../../../../auth/request-origin";
import { getSession } from "../../../../../auth/server";
import { executeShowcaseControl } from "../../../../../showcase/operations";

const uuid = z.uuid().transform((id) => id.toLowerCase());
const schema = z.strictObject({ requestId: uuid });
const headers = { "Cache-Control": "private, no-store" };

function failure(code: string, status: number) {
  return Response.json({ code }, { status, headers });
}

export async function POST(
  request: Request,
  context: { params: Promise<{ publicId: string }> },
) {
  if (!isSameOrigin(request)) return failure("forbidden", 403);
  const session = await getSession(request.headers);
  if (!session) return failure("unauthorized", 401);
  if (
    request.headers.get("content-type")?.split(";")[0]?.trim().toLowerCase() !==
    "application/json"
  ) {
    return failure("invalid-request", 415);
  }
  const trackId = uuid.safeParse((await context.params).publicId);
  const body = schema.safeParse(await request.json().catch(() => null));
  if (!trackId.success || !body.success) return failure("invalid-request", 400);
  const result = await executeShowcaseControl(session.user.id, {
    action: "withdraw-rights",
    trackPublicId: trackId.data,
    requestId: body.data.requestId,
    reason: "rights-withdrawal",
  });
  if (!result.ok) {
    const status =
      result.error === "not-found" ? 404 : result.error === "forbidden" ? 403 : 409;
    return failure(result.error, status);
  }
  return Response.json({ id: result.id, replayed: result.replayed }, { headers });
}
