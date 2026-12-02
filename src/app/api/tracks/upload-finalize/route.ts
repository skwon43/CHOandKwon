import { getSession } from "../../../../auth/server";
import {
  inspectAudio,
  MAX_TRACK_DURATION_SECONDS,
} from "../../../../tracks/audio-inspection";
import {
  deleteTrackUploadIntent,
  finalizeTrackUpload,
  getOwnedTrackUploadIntent,
} from "../../../../tracks/repository";
import {
  deleteTrackFile,
  downloadTrackFile,
  useSupabaseTrackStorage,
} from "../../../../tracks/storage";

export const runtime = "nodejs";
export const maxDuration = 60;

const headers = { "Cache-Control": "no-store" };

function sameOrigin(request: Request) {
  const origin = request.headers.get("origin");
  const host = request.headers.get("host");
  const expected = host ? `${new URL(request.url).protocol}//${host}` : null;
  return !origin || !expected || origin === expected;
}

async function discard(user: { id: string }, intentId: string, storageKey: string) {
  await deleteTrackUploadIntent(user, intentId);
  await deleteTrackFile(storageKey).catch(() => undefined);
}

export async function POST(request: Request) {
  if (!sameOrigin(request))
    return Response.json({ error: "Forbidden" }, { status: 403, headers });
  const session = await getSession(request.headers);
  if (!session)
    return Response.json({ error: "Unauthorized" }, { status: 401, headers });
  if (!useSupabaseTrackStorage) {
    return Response.json(
      { error: "Direct upload is not configured" },
      { status: 503, headers },
    );
  }
  const body = (await request.json().catch(() => null)) as {
    intentId?: unknown;
  } | null;
  if (
    typeof body?.intentId !== "string" ||
    !/^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(
      body.intentId,
    )
  ) {
    return Response.json({ error: "Invalid upload intent" }, { status: 400, headers });
  }

  const intent = await getOwnedTrackUploadIntent(session.user, body.intentId);
  if (!intent)
    return Response.json(
      { error: "Upload intent not found" },
      { status: 404, headers },
    );
  if (new Date(intent.expires_at).getTime() <= Date.now()) {
    await discard(session.user, body.intentId, intent.storage_key);
    return Response.json({ error: "Upload intent expired" }, { status: 410, headers });
  }

  const bytes = await downloadTrackFile(intent.storage_key);
  if (!bytes || bytes.length !== intent.file_size) {
    await discard(session.user, body.intentId, intent.storage_key);
    return Response.json(
      { error: "Uploaded file size does not match" },
      { status: 400, headers },
    );
  }
  const audio = inspectAudio(
    bytes,
    intent.original_filename,
    intent.declared_mime_type,
  );
  if (!audio || audio.durationSeconds > MAX_TRACK_DURATION_SECONDS) {
    await discard(session.user, body.intentId, intent.storage_key);
    return Response.json(
      { error: "Unsupported, damaged, or overlong audio" },
      { status: 415, headers },
    );
  }

  const publicId = await finalizeTrackUpload(session.user, body.intentId, audio);
  if (!publicId) {
    return Response.json(
      { error: "Upload was already finalized or expired" },
      { status: 409, headers },
    );
  }
  return Response.json({ publicId }, { status: 201, headers });
}
