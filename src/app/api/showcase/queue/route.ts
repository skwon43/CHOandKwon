import { getSession } from "../../../../auth/server";
import { queueTrackForShowcase } from "../../../../showcase/repository";
import { z } from "zod";

const queueInput = z.object({ trackPublicId: z.string().uuid() });

function sameOrigin(request: Request) {
  const origin = request.headers.get("origin");
  const host = request.headers.get("host");
  const expected = host ? `${new URL(request.url).protocol}//${host}` : null;
  return !origin || !expected || origin === expected;
}

export async function POST(request: Request) {
  if (!sameOrigin(request))
    return Response.json({ error: "Forbidden" }, { status: 403 });

  const session = await getSession(request.headers);
  if (!session) return Response.json({ error: "Unauthorized" }, { status: 401 });

  const input = queueInput.safeParse(await request.json().catch(() => null));
  if (!input.success) return Response.json({ error: "Invalid track" }, { status: 400 });

  const result = await queueTrackForShowcase(session.user, input.data.trackPublicId);
  if (result.status === "not-found")
    return Response.json({ error: "Track not found or unavailable" }, { status: 404 });
  if (result.status === "already-queued")
    return Response.json(
      { error: "You already have a performance in this showcase." },
      { status: 409 },
    );

  return Response.json({ queued: true }, { status: 201 });
}
