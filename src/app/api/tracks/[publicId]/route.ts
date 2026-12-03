import { unlink } from "node:fs/promises";
import { getSession } from "../../../../auth/server";
import { drainMediaCleanup } from "../../../../media/cleanup";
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
  const result = await updateTrack(session.user, (await params).publicId, parsed.data);
  if (!result) return Response.json({ error: "Not found" }, { status: 404 });
  if (result.status === "in-showcase")
    return Response.json(
      { error: "A scheduled or live showcase track cannot be deactivated." },
      { status: 409 },
    );
  if (result.status === "rights-restricted")
    return Response.json(
      { error: "This track's rights restriction prevents reactivation." },
      { status: 409 },
    );
  return Response.json({ publicId: result.publicId });
}
export async function DELETE(
  request: Request,
  { params }: { params: Promise<{ publicId: string }> },
) {
  if (!sameOrigin(request))
    return Response.json({ error: "Forbidden" }, { status: 403 });
  const session = await getSession(request.headers);
  if (!session) return Response.json({ error: "Unauthorized" }, { status: 401 });
  const result = await deleteTrack(session.user, (await params).publicId);
  if (!result) return Response.json({ error: "Not found" }, { status: 404 });
  if (result.status === "in-showcase")
    return Response.json(
      { error: "A track used in the showcase cannot be deleted." },
      { status: 409 },
    );
  if (useSupabaseTrackStorage) {
    await deleteTrackFile(result.storageKey);
  } else {
    await unlink(trackFilePath(result.storageKey)).catch(() => undefined);
  }
  await drainMediaCleanup().catch(() => undefined);
  return new Response(null, { status: 204 });
}
