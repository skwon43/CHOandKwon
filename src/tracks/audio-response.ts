import { createReadStream } from "node:fs";
import { stat } from "node:fs/promises";
import { Readable } from "node:stream";
import {
  createTrackDownloadUrl,
  trackFilePath,
  useSupabaseTrackStorage,
} from "./storage";

type TrackAudio = {
  publicId: string;
  storageKey: string;
  mimeType: "audio/mpeg" | "audio/wav";
  fileSize: number;
};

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

export async function serveTrackAudio(
  request: Request,
  track: TrackAudio,
  headOnly = false,
) {
  if (useSupabaseTrackStorage) {
    const signedUrl = await createTrackDownloadUrl(track.storageKey);
    if (!signedUrl)
      return Response.json({ error: "Audio unavailable" }, { status: 404 });
    return new Response(null, {
      status: 307,
      headers: {
        Location: signedUrl,
        "Cache-Control": "private, no-store",
        "Referrer-Policy": "no-referrer",
      },
    });
  }

  const filePath = trackFilePath(track.storageKey);
  const file = await stat(filePath).catch(() => null);
  if (!file?.isFile() || file.size !== track.fileSize)
    return Response.json({ error: "Audio unavailable" }, { status: 404 });

  const range = parseRange(request.headers.get("range"), file.size);
  if (range === undefined) {
    const headers = responseHeaders(track.mimeType, track.publicId, 0);
    headers.set("Content-Range", `bytes */${file.size}`);
    return new Response(null, { status: 416, headers });
  }
  if (!range) {
    const headers = responseHeaders(track.mimeType, track.publicId, file.size);
    if (headOnly) return new Response(null, { status: 200, headers });
    const stream = Readable.toWeb(createReadStream(filePath)) as ReadableStream;
    return new Response(stream, { status: 200, headers });
  }

  const length = range.end - range.start + 1;
  const headers = responseHeaders(track.mimeType, track.publicId, length);
  headers.set("Content-Range", `bytes ${range.start}-${range.end}/${file.size}`);
  if (headOnly) return new Response(null, { status: 206, headers });
  const stream = Readable.toWeb(
    createReadStream(filePath, { start: range.start, end: range.end }),
  ) as ReadableStream;
  return new Response(stream, { status: 206, headers });
}
