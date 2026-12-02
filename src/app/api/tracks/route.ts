import { randomUUID } from "node:crypto";
import { mkdir, unlink, writeFile } from "node:fs/promises";
import path from "node:path";
import { getSession } from "../../../auth/server";
import {
  inspectAudio,
  MAX_TRACK_BYTES,
  MAX_TRACK_DURATION_SECONDS,
} from "../../../tracks/audio-inspection";
import { createTrack, listOwnTracks } from "../../../tracks/repository";
import { trackInputSchema } from "../../../tracks/schema";
import {
  getSupabaseBrowserConfiguration,
  trackFilePath,
  useSupabaseTrackStorage,
} from "../../../tracks/storage";

const headers = { "Cache-Control": "no-store" };

function sameOrigin(request: Request) {
  const origin = request.headers.get("origin");
  const host = request.headers.get("host");
  const expected = host ? `${new URL(request.url).protocol}//${host}` : null;
  return !origin || !expected || origin === expected;
}

export async function GET(request: Request) {
  const session = await getSession(request.headers);
  if (!session)
    return Response.json({ error: "Unauthorized" }, { status: 401, headers });
  const uploadMode = useSupabaseTrackStorage
    ? getSupabaseBrowserConfiguration()
      ? "direct"
      : "unavailable"
    : "server";
  return Response.json(
    { tracks: await listOwnTracks(session.user), uploadMode },
    { headers },
  );
}

export async function POST(request: Request) {
  if (!sameOrigin(request))
    return Response.json({ error: "Forbidden" }, { status: 403, headers });
  const session = await getSession(request.headers);
  if (!session)
    return Response.json({ error: "Unauthorized" }, { status: 401, headers });
  if (useSupabaseTrackStorage) {
    return Response.json(
      { error: "Use the signed direct-upload flow" },
      { status: 409, headers },
    );
  }
  const form = await request.formData().catch(() => null);
  const file = form?.get("file");
  if (!(file instanceof File) || file.size === 0 || file.size > MAX_TRACK_BYTES)
    return Response.json({ error: "Invalid file size" }, { status: 400, headers });
  const parsed = trackInputSchema.safeParse({
    title: form?.get("title"),
    description: form?.get("description") ?? "",
    contentType: form?.get("contentType"),
    rightsConfirmed: form?.get("rightsConfirmed") === "true",
  });
  if (!parsed.success)
    return Response.json({ error: "Invalid track metadata" }, { status: 400, headers });
  const bytes = Buffer.from(await file.arrayBuffer());
  const audio = inspectAudio(bytes, file.name, file.type);
  if (!audio || audio.durationSeconds > MAX_TRACK_DURATION_SECONDS)
    return Response.json(
      { error: "Unsupported or invalid audio" },
      { status: 415, headers },
    );
  const storageKey = `${session.user.id}/${randomUUID()}${path.extname(file.name).toLowerCase()}`;
  const filePath = trackFilePath(storageKey);
  await mkdir(path.dirname(filePath), { recursive: true });
  await writeFile(filePath, bytes, { flag: "wx" });
  let publicId: string;
  try {
    publicId = await createTrack(session.user, {
      ...parsed.data,
      filename: file.name,
      storageKey,
      mimeType: audio.mimeType,
      fileSize: file.size,
      durationSeconds: audio.durationSeconds,
    });
  } catch (error) {
    await unlink(trackFilePath(storageKey)).catch(() => undefined);
    throw error;
  }
  return Response.json({ publicId }, { status: 201, headers });
}
