import "server-only";

import { mkdir, open, unlink, writeFile } from "node:fs/promises";
import path from "node:path";
import type { MediaStorageBackend } from "../db/types";
import {
  supabaseAdmin,
  trackStorageRoot,
  useSupabaseTrackStorage,
} from "../tracks/storage";
import { limitByteStream } from "./byte-stream";

export type MediaObject = {
  storageKey: string;
  storageBackend: MediaStorageBackend;
};

export const mediaStorageBackend: MediaStorageBackend = useSupabaseTrackStorage
  ? "supabase"
  : "local";
export const mediaBucket = process.env.SUPABASE_MEDIA_BUCKET ?? "artwork";
const mediaRoot = path.resolve(
  /* turbopackIgnore: true */
  process.env.KC_MEDIA_STORAGE_DIR ?? path.join(trackStorageRoot, "artwork"),
);
const storageKeyPattern =
  /^(?:normalized|incoming)\/[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}\.(?:webp|jpg|png)$/u;

function checkStorageKey(key: string) {
  if (!storageKeyPattern.test(key)) throw new Error("Invalid media storage key");
  return key;
}

function localPath(key: string) {
  return path.join(/* turbopackIgnore: true */ mediaRoot, checkStorageKey(key));
}

function bucket() {
  return supabaseAdmin(AbortSignal.timeout(25_000)).storage.from(mediaBucket);
}

export async function createMediaUploadUrl(key: string) {
  const { data, error } = await bucket().createSignedUploadUrl(checkStorageKey(key), {
    upsert: false,
  });
  if (error) throw error;
  return data;
}

export async function writeMediaObject(object: MediaObject, bytes: Buffer) {
  if (object.storageBackend === "supabase") {
    const { error } = await bucket().upload(checkStorageKey(object.storageKey), bytes, {
      contentType: "image/webp",
      cacheControl: "0",
      upsert: false,
    });
    if (error) throw error;
    return;
  }

  const filePath = localPath(object.storageKey);
  await mkdir(path.dirname(filePath), { recursive: true });
  await writeFile(filePath, bytes, { flag: "wx" });
}

function missing(
  error: { statusCode?: string; status?: number; code?: string } | null,
) {
  return (
    error?.code === "NoSuchKey" ||
    (error?.code !== "NoSuchBucket" &&
      (error?.statusCode === "404" || error?.status === 404))
  );
}

export async function readMediaObject(object: MediaObject, expectedSize: number) {
  if (object.storageBackend === "supabase") {
    const key = checkStorageKey(object.storageKey);
    const storage = bucket();
    if (key.startsWith("incoming/")) {
      const { data: info, error } = await storage.info(key);
      if (missing(error)) return null;
      if (error) throw error;
      if (typeof info.size === "number" && info.size !== expectedSize) return null;
    }
    const { data, error } = await storage
      .download(key, {}, { cache: "no-store" })
      .asStream();
    if (missing(error)) return null;
    if (error) throw error;
    const limited = limitByteStream(data, expectedSize);
    const bytes = Buffer.from(await new Response(limited).arrayBuffer());
    return bytes.length === expectedSize ? bytes : null;
  }

  try {
    const file = await open(localPath(object.storageKey), "r");
    try {
      const stats = await file.stat();
      if (!stats.isFile() || stats.size !== expectedSize) return null;
      const bytes = Buffer.alloc(expectedSize);
      let offset = 0;
      while (offset < expectedSize) {
        const { bytesRead } = await file.read(
          bytes,
          offset,
          expectedSize - offset,
          offset,
        );
        if (!bytesRead) return null;
        offset += bytesRead;
      }
      return bytes;
    } finally {
      await file.close();
    }
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === "ENOENT") return null;
    throw error;
  }
}

export async function removeMediaObject(object: MediaObject) {
  if (object.storageBackend === "supabase") {
    const { error } = await bucket().remove([checkStorageKey(object.storageKey)]);
    if (error && !missing(error)) throw error;
    return;
  }

  try {
    await unlink(localPath(object.storageKey));
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code !== "ENOENT") throw error;
  }
}
