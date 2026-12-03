import { createClient } from "@supabase/supabase-js";

const url = process.env.SUPABASE_URL;
const key = process.env.SUPABASE_SECRET_KEY ?? process.env.SUPABASE_SERVICE_ROLE_KEY;
const bucket = process.env.SUPABASE_MEDIA_BUCKET ?? "artwork";
const audioBucket = process.env.SUPABASE_TRACK_BUCKET ?? "tracks";

if (!url || !key) throw new Error("Set the Supabase URL and server key first.");
if (bucket === audioBucket) throw new Error("Use a separate private artwork bucket.");

const supabase = createClient(url, key, {
  auth: { persistSession: false, autoRefreshToken: false },
});
const allowedMimeTypes = ["image/jpeg", "image/png", "image/webp"];
const fileSizeLimit = 10 * 1024 * 1024;
const result = await supabase.storage.createBucket(bucket, {
  public: false,
  fileSizeLimit,
  allowedMimeTypes,
});

if (result.error) {
  const existing = await supabase.storage.getBucket(bucket);
  if (existing.error) throw new Error("Artwork bucket setup failed.");
  const configured = existing.data;
  const allowed = configured.allowed_mime_types ?? [];
  if (
    configured.public ||
    Number(configured.file_size_limit) !== fileSizeLimit ||
    allowed.length !== allowedMimeTypes.length ||
    allowedMimeTypes.some((mime) => !allowed.includes(mime))
  )
    throw new Error(
      "The existing artwork bucket does not match the required private limits.",
    );
}

console.log("Private artwork bucket is ready.");
