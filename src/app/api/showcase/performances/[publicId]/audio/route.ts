import { getLivePerformanceAudio } from "../../../../../../showcase/repository";
import { serveTrackAudio } from "../../../../../../tracks/audio-response";

type RouteContext = { params: Promise<{ publicId: string }> };

async function performanceAudio(
  request: Request,
  context: RouteContext,
  headOnly: boolean,
) {
  const { publicId } = await context.params;
  const track = await getLivePerformanceAudio(publicId);
  if (!track) return Response.json({ error: "Not found" }, { status: 404 });
  return serveTrackAudio(request, track, headOnly);
}

export function GET(request: Request, context: RouteContext) {
  return performanceAudio(request, context, false);
}

export function HEAD(request: Request, context: RouteContext) {
  return performanceAudio(request, context, true);
}
