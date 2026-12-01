import "server-only";
import { createClient } from "@supabase/supabase-js";
import path from "node:path";

export const useSupabaseTrackStorage = Boolean(
  process.env.SUPABASE_URL && process.env.SUPABASE_SERVICE_ROLE_KEY,
);

export const trackStorageRoot = useSupabaseTrackStorage
  ? path.resolve(process.cwd(), ".data/tracks")
  : path.resolve(
      /* turbopackIgnore: true */
      process.cwd(),
      process.env.KC_TRACK_STORAGE_DIR ?? ".data/tracks",
    );

const bucket = process.env.SUPABASE_TRACK_BUCKET ?? "tracks";

function supabaseAdmin() {
  if (!process.env.SUPABASE_URL || !process.env.SUPABASE_SERVICE_ROLE_KEY) {
    throw new Error("Supabase track storage is not configured");
  }
  return createClient(process.env.SUPABASE_URL, process.env.SUPABASE_SERVICE_ROLE_KEY, {
    auth: { persistSession: false, autoRefreshToken: false },
  });
}

export function trackFilePath(storageKey: string) {
  const resolved = path.resolve(
    /* turbopackIgnore: true */
    trackStorageRoot,
    storageKey,
  );
  const relative = path.relative(trackStorageRoot, resolved);
  if (relative.startsWith("..") || path.isAbsolute(relative)) {
    throw new Error("Invalid track storage key");
  }
  return resolved;
}

export async function uploadTrackFile(
  storageKey: string,
  bytes: Buffer,
  contentType: "audio/mpeg" | "audio/wav",
) {
  if (!useSupabaseTrackStorage) return null;
  const supabase = supabaseAdmin();
  const bucketResult = await supabase.storage.createBucket(bucket, {
    public: false,
  });
  if (
    bucketResult.error &&
    bucketResult.error.message !== "The resource already exists"
  ) {
    throw new Error(bucketResult.error.message);
  }
  const upload = await supabase.storage
    .from(bucket)
    .upload(storageKey, bytes, { contentType, upsert: false });
  if (upload.error) throw new Error(upload.error.message);
  return storageKey;
}

export async function downloadTrackFile(storageKey: string) {
  if (!useSupabaseTrackStorage) return null;
  const supabase = supabaseAdmin();
  const downloaded = await supabase.storage.from(bucket).download(storageKey);
  if (downloaded.error) return null;
  return Buffer.from(await downloaded.data.arrayBuffer());
}

export async function deleteTrackFile(storageKey: string) {
  if (!useSupabaseTrackStorage) return;
  const supabase = supabaseAdmin();
  await supabase.storage.from(bucket).remove([storageKey]);
}
