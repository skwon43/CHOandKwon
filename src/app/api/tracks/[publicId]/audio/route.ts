import { getSession } from "../../../../../auth/server";
import { getOwnedTrackAudio } from "../../../../../tracks/repository";
import { serveTrackAudio } from "../../../../../tracks/audio-response";

type RouteContext = { params: Promise<{ publicId: string }> };

async function trackAudio(request: Request, context: RouteContext, headOnly: boolean) {
  const session = await getSession(request.headers);
  if (!session) return Response.json({ error: "Unauthorized" }, { status: 401 });
  const { publicId } = await context.params;
  const track = await getOwnedTrackAudio(session.user, publicId);
  if (!track) return Response.json({ error: "Not found" }, { status: 404 });
  return serveTrackAudio(request, track, headOnly);
}

export function GET(request: Request, context: RouteContext) {
  return trackAudio(request, context, false);
}

export function HEAD(request: Request, context: RouteContext) {
  return trackAudio(request, context, true);
}
