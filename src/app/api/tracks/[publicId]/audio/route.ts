import { createReadStream } from "node:fs";
import { stat } from "node:fs/promises";
import { Readable } from "node:stream";
import { getSession } from "../../../../../auth/server";
import { getOwnedTrackAudio } from "../../../../../tracks/repository";
import {
  downloadTrackFile,
  trackFilePath,
  useSupabaseTrackStorage,
} from "../../../../../tracks/storage";

type RouteContext = { params: Promise<{ publicId: string }> };

function responseHeaders(mimeType: string, publicId: string, size: number) {
  const extension = mimeType === "audio/mpeg" ? "mp3" : "wav";
  return new Headers({
    "Accept-Ranges": "bytes",
    "Cache-Control": "private, no-store",
    "Content-Disposition": `inline; filename="${publicId}.${extension}"`,
    "Content-Length": String(size),
    "Content-Type": mimeType,
    "X-Content-Type-Options": "nosniff",
  });
}

function parseRange(value: string | null, size: number) {
  if (!value) return null;
  const match = /^bytes=(\d*)-(\d*)$/.exec(value.trim());
  if (!match || (!match[1] && !match[2])) return undefined;
  let start: number;
  let end: number;
  if (!match[1]) {
    const suffix = Number(match[2]);
    if (!Number.isSafeInteger(suffix) || suffix <= 0) return undefined;
    start = Math.max(0, size - suffix);
    end = size - 1;
  } else {
    start = Number(match[1]);
    end = match[2] ? Number(match[2]) : size - 1;
  }
  if (
    !Number.isSafeInteger(start) ||
    !Number.isSafeInteger(end) ||
    start < 0 ||
    end < start ||
    start >= size
  )
    return undefined;
  return { start, end: Math.min(end, size - 1) };
}

async function trackAudio(request: Request, context: RouteContext, headOnly: boolean) {
  const session = await getSession(request.headers);
  if (!session) return Response.json({ error: "Unauthorized" }, { status: 401 });
  const { publicId } = await context.params;
  const track = await getOwnedTrackAudio(session.user, publicId);
  if (!track) return Response.json({ error: "Not found" }, { status: 404 });

  let bytes: Buffer | null = null;
  let fileSize: number;
  if (useSupabaseTrackStorage) {
    bytes = await downloadTrackFile(track.storageKey);
    if (!bytes || bytes.length !== track.fileSize)
      return Response.json({ error: "Audio unavailable" }, { status: 404 });
    fileSize = bytes.length;
  } else {
    const filePath = trackFilePath(track.storageKey);
    const file = await stat(filePath).catch(() => null);
    if (!file?.isFile() || file.size !== track.fileSize)
      return Response.json({ error: "Audio unavailable" }, { status: 404 });
    fileSize = file.size;
  }

  const range = parseRange(request.headers.get("range"), fileSize);
  if (range === undefined) {
    const headers = responseHeaders(track.mimeType, publicId, 0);
    headers.set("Content-Range", `bytes */${fileSize}`);
    return new Response(null, { status: 416, headers });
  }
  if (!range) {
    const headers = responseHeaders(track.mimeType, publicId, fileSize);
    if (headOnly) return new Response(null, { status: 200, headers });
    if (bytes) {
      return new Response(new Uint8Array(bytes), { status: 200, headers });
    }
    const filePath = trackFilePath(track.storageKey);
    const stream = Readable.toWeb(createReadStream(filePath)) as ReadableStream;
    return new Response(stream, { status: 200, headers });
  }
  const length = range.end - range.start + 1;
  const headers = responseHeaders(track.mimeType, publicId, length);
  headers.set("Content-Range", `bytes ${range.start}-${range.end}/${fileSize}`);
  if (headOnly) return new Response(null, { status: 206, headers });
  if (bytes) {
    const rangedBytes = new Uint8Array(bytes.subarray(range.start, range.end + 1));
    return new Response(rangedBytes, {
      status: 206,
      headers,
    });
  }
  const filePath = trackFilePath(track.storageKey);
  const stream = Readable.toWeb(
    createReadStream(filePath, { start: range.start, end: range.end }),
  ) as ReadableStream;
  return new Response(stream, { status: 206, headers });
}

export function GET(request: Request, context: RouteContext) {
  return trackAudio(request, context, false);
}

export function HEAD(request: Request, context: RouteContext) {
  return trackAudio(request, context, true);
}
