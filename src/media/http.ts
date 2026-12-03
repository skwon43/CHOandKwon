import "server-only";

import { randomUUID } from "node:crypto";
import { isSameOrigin } from "../auth/request-origin";
import { getSession } from "../auth/server";
import type { MediaInputType } from "../db/types";
import { isPublicId } from "../discovery/query";
import { getSupabaseBrowserConfiguration } from "../tracks/storage";
import {
  type ArtworkCrop,
  type ArtworkKind,
  artworkKinds,
  MAX_ARTWORK_BYTES,
} from "./artwork";
import { ByteLimitExceeded, limitByteStream } from "./byte-stream";
import { drainMediaCleanup } from "./cleanup";
import { ArtworkProcessingError, processArtwork } from "./image-processing";
import {
  abandonMediaCandidate,
  getMediaUpload,
  getOwnedArtwork,
  getOwnedMediaTarget,
  getPublicArtwork,
  publishArtwork,
  removeArtwork,
  reserveMediaCandidate,
  reserveMediaUpload,
} from "./repository";
import {
  createMediaUploadUrl,
  mediaBucket,
  mediaStorageBackend,
  readMediaObject,
  writeMediaObject,
} from "./storage";

type MediaRouteContext = { params: Promise<{ kind: string; publicId: string }> };
type OwnerTarget = { ownerId: string; kind: ArtworkKind; publicId: string };
type StoredArtwork = Awaited<ReturnType<typeof getOwnedArtwork>>;

const headers = {
  "Cache-Control": "private, no-store",
  "Cross-Origin-Resource-Policy": "same-origin",
  "X-Content-Type-Options": "nosniff",
};
const mimeExtensions = {
  "image/jpeg": "jpg",
  "image/png": "png",
  "image/webp": "webp",
} as const;
const uploadIntentLifetimeMs = 15 * 60_000;
const signedObjectRetentionMs = 3 * 60 * 60_000;
const candidateLifetimeMs = 15 * 60_000;

class MediaRequestError extends Error {
  constructor(
    public readonly code: string,
    public readonly status: number,
  ) {
    super(code);
  }
}

function json(body: unknown, status = 200) {
  return Response.json(body, { status, headers });
}

async function handleMedia(action: () => Promise<Response>) {
  try {
    return await action();
  } catch (error) {
    if (error instanceof MediaRequestError)
      return json({ error: error.code }, error.status);
    if (error instanceof ByteLimitExceeded) return json({ error: "too_large" }, 413);
    if (error instanceof ArtworkProcessingError) {
      const statuses = {
        invalid_format: 415,
        invalid_image: 415,
        invalid_crop: 400,
        too_large: 413,
        busy: 429,
      };
      return json({ error: error.code }, statuses[error.code]);
    }
    return json({ error: "unavailable" }, 503);
  }
}

async function getTarget({ params }: MediaRouteContext) {
  const { kind, publicId } = await params;
  if (!artworkKinds.includes(kind as ArtworkKind) || !isPublicId(publicId)) {
    throw new MediaRequestError("not_found", 404);
  }
  return { kind: kind as ArtworkKind, publicId };
}

function withOwner(
  request: Request,
  context: MediaRouteContext,
  action: (target: OwnerTarget) => Promise<Response>,
) {
  return handleMedia(async () => {
    if (!isSameOrigin(request)) throw new MediaRequestError("forbidden", 403);
    const session = await getSession(request.headers);
    if (!session) throw new MediaRequestError("unauthorized", 401);
    return action({ ...(await getTarget(context)), ownerId: session.user.id });
  });
}

async function imageResponse(asset: StoredArtwork) {
  if (!asset) throw new MediaRequestError("not_found", 404);
  const bytes = await readMediaObject(asset, asset.byteSize);
  if (!bytes) throw new MediaRequestError("not_found", 404);
  return new Response(new Uint8Array(bytes), {
    headers: {
      ...headers,
      "Content-Type": "image/webp",
      "Content-Length": String(bytes.length),
    },
  });
}

export function readArtwork(_request: Request, context: MediaRouteContext) {
  return handleMedia(async () =>
    imageResponse(await getPublicArtwork(await getTarget(context))),
  );
}

export function readOwnerArtwork(request: Request, context: MediaRouteContext) {
  return withOwner(request, context, async (target) =>
    imageResponse(await getOwnedArtwork(target)),
  );
}

function boundedBody(request: Request, maximum: number, expectedType: string) {
  const contentType = request.headers.get("content-type");
  if (contentType?.split(";")[0]?.trim().toLowerCase() !== expectedType)
    throw new MediaRequestError("invalid_upload", 415);
  if (Number(request.headers.get("content-length")) > maximum)
    throw new ByteLimitExceeded();
  if (!request.body) throw new MediaRequestError("invalid_upload", 400);
  // The framework owns the incoming socket. Reject further parsing without cancelling its stream.
  return new Response(limitByteStream(request.body, maximum, { preventCancel: true }), {
    headers: { "Content-Type": contentType },
  });
}

async function parseUploadBody<T>(read: () => Promise<T>) {
  try {
    return await read();
  } catch (error) {
    if (error instanceof ByteLimitExceeded || error instanceof MediaRequestError)
      throw error;
    throw new MediaRequestError("invalid_upload", 400);
  }
}

function requireRights(confirmed: boolean) {
  if (!confirmed) throw new MediaRequestError("rights_required", 400);
}

function readCrop(value: unknown): ArtworkCrop {
  if (value && typeof value === "object") {
    const { x, y, width, height } = value as Record<keyof ArtworkCrop, unknown>;
    if (
      [x, y, width, height].every(
        (item) => typeof item === "number" && Number.isSafeInteger(item),
      )
    ) {
      return { x, y, width, height } as ArtworkCrop;
    }
  }
  throw new MediaRequestError("invalid_crop", 400);
}

function readMultipartCrop(value: FormDataEntryValue | null) {
  if (typeof value !== "string" || value.length > 8192)
    throw new MediaRequestError("invalid_crop", 400);
  try {
    return readCrop(JSON.parse(value));
  } catch {
    throw new MediaRequestError("invalid_crop", 400);
  }
}

async function persistArtwork(
  target: OwnerTarget,
  body: Buffer,
  crop: ArtworkCrop,
  contentType?: string,
  intentId?: string,
) {
  const { bytes, width, height, mimeType } = await processArtwork(
    target.kind,
    body,
    crop,
    contentType,
  );
  if (bytes.length === 0 || bytes.length > MAX_ARTWORK_BYTES)
    throw new ByteLimitExceeded();
  const object = {
    storageKey: `normalized/${randomUUID()}.webp`,
    storageBackend: mediaStorageBackend,
  };
  const result = { width, height, mimeType, byteSize: bytes.length };
  await reserveMediaCandidate(object, new Date(Date.now() + candidateLifetimeMs));
  try {
    const publication = await publishArtwork(
      target,
      object,
      result,
      () => writeMediaObject(object, bytes),
      intentId,
    );
    if (publication === "not-found") throw new MediaRequestError("not_found", 404);
    if (publication !== "published")
      throw new MediaRequestError("upload_conflict", 409);
  } catch (error) {
    await abandonMediaCandidate(object).catch(() => undefined);
    throw error;
  } finally {
    await drainMediaCleanup().catch(() => undefined);
  }
  return json(result);
}

export function putArtwork(request: Request, context: MediaRouteContext) {
  return withOwner(request, context, async (target) => {
    if (!(await getOwnedMediaTarget(target)))
      throw new MediaRequestError("not_found", 404);
    if (mediaStorageBackend === "supabase")
      throw new MediaRequestError("direct_upload_required", 409);
    const form = await parseUploadBody(() =>
      boundedBody(
        request,
        MAX_ARTWORK_BYTES + 64 * 1024,
        "multipart/form-data",
      ).formData(),
    );
    const file = form.get("file");
    if (!(file instanceof File) || file.size === 0)
      throw new MediaRequestError("invalid_upload", 400);
    if (file.size > MAX_ARTWORK_BYTES) throw new ByteLimitExceeded();
    requireRights(form.get("rightsConfirmed") === "true");
    const crop = readMultipartCrop(form.get("crop"));
    return persistArtwork(
      target,
      Buffer.from(await file.arrayBuffer()),
      crop,
      file.type || undefined,
    );
  });
}

export function deleteArtwork(request: Request, context: MediaRouteContext) {
  return withOwner(request, context, async (target) => {
    if (!(await removeArtwork(target))) throw new MediaRequestError("not_found", 404);
    await drainMediaCleanup().catch(() => undefined);
    return new Response(null, { status: 204, headers });
  });
}

function readJson(request: Request) {
  return parseUploadBody<unknown>(() =>
    boundedBody(request, 8192, "application/json").json(),
  );
}

function inputType(value: unknown): value is MediaInputType {
  return typeof value === "string" && Object.hasOwn(mimeExtensions, value);
}

export function createArtworkUpload(request: Request, context: MediaRouteContext) {
  return withOwner(request, context, async (target) => {
    if (!(await getOwnedMediaTarget(target)))
      throw new MediaRequestError("not_found", 404);
    const body = await readJson(request);
    const { contentType, byteSize, rightsConfirmed } = (body ?? {}) as Record<
      string,
      unknown
    >;
    requireRights(rightsConfirmed === true);
    if (
      typeof byteSize !== "number" ||
      !Number.isSafeInteger(byteSize) ||
      byteSize <= 0
    )
      throw new MediaRequestError("invalid_upload", 400);
    if (byteSize > MAX_ARTWORK_BYTES) throw new ByteLimitExceeded();
    if (mediaStorageBackend === "local") return json({ mode: "server" });
    if (!inputType(contentType)) throw new MediaRequestError("invalid_format", 415);
    const browser = getSupabaseBrowserConfiguration();
    if (!browser) throw new MediaRequestError("unavailable", 503);
    const intentId = randomUUID();
    const object = {
      storageKey: `incoming/${intentId}.${mimeExtensions[contentType]}`,
      storageBackend: mediaStorageBackend,
    };
    const requestedAt = Date.now();
    const expiresAt = new Date(requestedAt + uploadIntentLifetimeMs);
    // Supabase upload grants remain valid for two hours. Keep the job beyond that replay window.
    const reserved = await reserveMediaUpload(
      target,
      object,
      {
        id: intentId,
        content_type: contentType,
        byte_size: byteSize,
        expires_at: expiresAt,
      },
      new Date(requestedAt + signedObjectRetentionMs),
    );
    if (!reserved) throw new MediaRequestError("not_found", 404);
    await drainMediaCleanup().catch(() => undefined);
    const upload = await createMediaUploadUrl(object.storageKey);
    return json(
      {
        mode: "direct",
        intentId,
        bucket: mediaBucket,
        path: upload.path,
        token: upload.token,
        supabaseUrl: browser.url,
        publishableKey: browser.publishableKey,
        contentType,
        expiresAt: expiresAt.toISOString(),
      },
      201,
    );
  });
}

export function finalizeArtworkUpload(request: Request, context: MediaRouteContext) {
  return withOwner(request, context, async (target) => {
    if (mediaStorageBackend !== "supabase")
      throw new MediaRequestError("direct_upload_unavailable", 409);
    if (!(await getOwnedMediaTarget(target)))
      throw new MediaRequestError("not_found", 404);
    const body = await readJson(request);
    const { intentId, rightsConfirmed, crop } = (body ?? {}) as Record<string, unknown>;
    requireRights(rightsConfirmed === true);
    if (typeof intentId !== "string" || !isPublicId(intentId))
      throw new MediaRequestError("invalid_upload", 400);
    const selection = readCrop(crop);
    const intent = await getMediaUpload(target, intentId);
    if (!intent) throw new MediaRequestError("not_found", 404);
    if (new Date(intent.expires_at).getTime() <= Date.now())
      throw new MediaRequestError("upload_expired", 410);
    const bytes = await readMediaObject(
      { storageKey: intent.storage_key, storageBackend: "supabase" },
      intent.byte_size,
    );
    if (!bytes) throw new MediaRequestError("invalid_upload", 400);
    return persistArtwork(target, bytes, selection, intent.content_type, intentId);
  });
}
