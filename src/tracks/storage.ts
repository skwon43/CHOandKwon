import "server-only";
import path from "node:path";
import { createClient } from "@supabase/supabase-js";

export const useSupabaseTrackStorage = Boolean(
  process.env.SUPABASE_URL &&
    (process.env.SUPABASE_SECRET_KEY || process.env.SUPABASE_SERVICE_ROLE_KEY),
);

export const trackStorageRoot = useSupabaseTrackStorage
  ? path.resolve(process.cwd(), ".data/tracks")
  : path.resolve(
      /* turbopackIgnore: true */
      process.cwd(),
      process.env.KC_TRACK_STORAGE_DIR ?? ".data/tracks",
    );

export const trackStorageBucket = process.env.SUPABASE_TRACK_BUCKET ?? "tracks";
const signedAudioUrlLifetimeSeconds = 15 * 60;

function supabaseSecret() {
  return process.env.SUPABASE_SECRET_KEY ?? process.env.SUPABASE_SERVICE_ROLE_KEY;
}

export function supabaseAdmin(storageSignal?: AbortSignal) {
  const secret = supabaseSecret();
  if (!process.env.SUPABASE_URL || !secret) {
    throw new Error("Supabase track storage is not configured");
  }
  return createClient(process.env.SUPABASE_URL, secret, {
    auth: { persistSession: false, autoRefreshToken: false },
    ...(storageSignal
      ? {
          global: {
            fetch: (url, init) => fetch(url, { ...init, signal: storageSignal }),
          },
        }
      : {}),
  });
}

export function getSupabaseBrowserConfiguration() {
  const publishableKey =
    process.env.SUPABASE_PUBLISHABLE_KEY ?? process.env.SUPABASE_ANON_KEY;
  if (!process.env.SUPABASE_URL || !publishableKey) return null;
  return { url: process.env.SUPABASE_URL, publishableKey };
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
  const upload = await supabase.storage
    .from(trackStorageBucket)
    .upload(storageKey, bytes, { contentType, upsert: false });
  if (upload.error) throw new Error(upload.error.message);
  return storageKey;
}

export async function downloadTrackFile(storageKey: string) {
  if (!useSupabaseTrackStorage) return null;
  const supabase = supabaseAdmin();
  const downloaded = await supabase.storage
    .from(trackStorageBucket)
    .download(storageKey);
  if (downloaded.error) return null;
  return Buffer.from(await downloaded.data.arrayBuffer());
}

export async function createTrackUploadUrl(storageKey: string) {
  if (!useSupabaseTrackStorage) return null;
  const result = await supabaseAdmin()
    .storage.from(trackStorageBucket)
    .createSignedUploadUrl(storageKey, { upsert: false });
  if (result.error) throw new Error(result.error.message);
  return result.data;
}

export async function createTrackDownloadUrl(
  storageKey: string,
  expiresInSeconds = signedAudioUrlLifetimeSeconds,
) {
  if (!useSupabaseTrackStorage) return null;
  const result = await supabaseAdmin()
    .storage.from(trackStorageBucket)
    .createSignedUrl(storageKey, expiresInSeconds, { download: false });
  if (result.error) return null;
  return result.data.signedUrl;
}

export async function deleteTrackFile(storageKey: string) {
  if (!useSupabaseTrackStorage) return;
  const supabase = supabaseAdmin();
  const result = await supabase.storage.from(trackStorageBucket).remove([storageKey]);
  if (result.error) throw new Error(result.error.message);
}
