import { unlink } from "node:fs/promises";
import { getSession } from "../../../../auth/server";
import { deleteTrack, updateTrack } from "../../../../tracks/repository";
import { trackUpdateSchema } from "../../../../tracks/schema";
import {
  deleteTrackFile,
  trackFilePath,
  useSupabaseTrackStorage,
} from "../../../../tracks/storage";

function sameOrigin(request: Request) {
  const origin = request.headers.get("origin");
  const host = request.headers.get("host");
  const expected = host ? `${new URL(request.url).protocol}//${host}` : null;
  return !origin || !expected || origin === expected;
}

export async function PUT(
  request: Request,
  { params }: { params: Promise<{ publicId: string }> },
) {
  if (!sameOrigin(request))
    return Response.json({ error: "Forbidden" }, { status: 403 });
  const session = await getSession(request.headers);
  if (!session) return Response.json({ error: "Unauthorized" }, { status: 401 });
  const parsed = trackUpdateSchema.safeParse(await request.json().catch(() => null));
  if (!parsed.success)
    return Response.json({ error: "Invalid track" }, { status: 400 });
  const id = await updateTrack(session.user, (await params).publicId, parsed.data);
  if (!id) return Response.json({ error: "Not found" }, { status: 404 });
  return Response.json({ publicId: id });
}
export async function DELETE(
  request: Request,
  { params }: { params: Promise<{ publicId: string }> },
) {
  if (!sameOrigin(request))
    return Response.json({ error: "Forbidden" }, { status: 403 });
  const session = await getSession(request.headers);
  if (!session) return Response.json({ error: "Unauthorized" }, { status: 401 });
  const key = await deleteTrack(session.user, (await params).publicId);
  if (!key) return Response.json({ error: "Not found" }, { status: 404 });
  if (useSupabaseTrackStorage) {
    await deleteTrackFile(key);
  } else {
    await unlink(trackFilePath(key)).catch(() => undefined);
  }
  return new Response(null, { status: 204 });
}
