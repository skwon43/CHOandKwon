import { getPublicTrack } from "../../../../../tracks/repository";

export async function GET(
  _request: Request,
  { params }: { params: Promise<{ publicId: string }> },
) {
  const track = await getPublicTrack((await params).publicId);
  if (!track) return Response.json({ error: "Not found" }, { status: 404 });
  return Response.json(track, {
    headers: { "Cache-Control": "no-store" },
  });
}
