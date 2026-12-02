import { randomUUID } from "node:crypto";
import { getSession } from "../../../../auth/server";
import {
  createTrackUploadIntent,
  deleteExpiredTrackUploadIntents,
  deleteTrackUploadIntent,
} from "../../../../tracks/repository";
import {
  normalizeAudioMimeType,
  trackUploadIntentSchema,
} from "../../../../tracks/schema";
import {
  createTrackUploadUrl,
  deleteTrackFile,
  getSupabaseBrowserConfiguration,
  trackStorageBucket,
  useSupabaseTrackStorage,
} from "../../../../tracks/storage";

export const runtime = "nodejs";
export const maxDuration = 30;

const headers = { "Cache-Control": "no-store" };
const intentLifetimeMs = 15 * 60 * 1_000;

function sameOrigin(request: Request) {
  const origin = request.headers.get("origin");
  const host = request.headers.get("host");
  const expected = host ? `${new URL(request.url).protocol}//${host}` : null;
  return !origin || !expected || origin === expected;
}

export async function POST(request: Request) {
  if (!sameOrigin(request))
    return Response.json({ error: "Forbidden" }, { status: 403, headers });
  const session = await getSession(request.headers);
  if (!session)
    return Response.json({ error: "Unauthorized" }, { status: 401, headers });
  const browserConfiguration = getSupabaseBrowserConfiguration();
  if (!useSupabaseTrackStorage || !browserConfiguration) {
    return Response.json(
      { error: "Direct upload is not configured" },
      { status: 503, headers },
    );
  }

  const body = (await request.json().catch(() => null)) as Record<
    string,
    unknown
  > | null;
  const parsed = trackUploadIntentSchema.safeParse({
    ...body,
    mimeType: normalizeAudioMimeType(body?.mimeType),
  });
  if (!parsed.success) {
    return Response.json(
      { error: "Invalid track metadata or file declaration" },
      { status: 400, headers },
    );
  }
  const extension = parsed.data.filename.toLowerCase().endsWith(".mp3") ? "mp3" : "wav";
  if (
    (extension === "mp3" && parsed.data.mimeType !== "audio/mpeg") ||
    (extension === "wav" && parsed.data.mimeType !== "audio/wav")
  ) {
    return Response.json(
      { error: "Filename and MIME type do not match" },
      { status: 400, headers },
    );
  }

  const expiredKeys = await deleteExpiredTrackUploadIntents();
  await Promise.allSettled(expiredKeys.map((key) => deleteTrackFile(key)));

  const storageKey = `tracks/${randomUUID()}.${extension}`;
  const expiresAt = new Date(Date.now() + intentLifetimeMs);
  const intentId = await createTrackUploadIntent(session.user, {
    ...parsed.data,
    storageKey,
    expiresAt,
  });
  try {
    const signedUpload = await createTrackUploadUrl(storageKey);
    if (!signedUpload) throw new Error("Signed upload is unavailable");
    return Response.json(
      {
        intentId,
        expiresAt: expiresAt.toISOString(),
        bucket: trackStorageBucket,
        path: signedUpload.path,
        token: signedUpload.token,
        supabaseUrl: browserConfiguration.url,
        publishableKey: browserConfiguration.publishableKey,
        contentType: parsed.data.mimeType,
      },
      { status: 201, headers },
    );
  } catch (error) {
    await deleteTrackUploadIntent(session.user, intentId).catch(() => null);
    throw error;
  }
}
