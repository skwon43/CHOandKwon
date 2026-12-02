import { createClient } from "@supabase/supabase-js";

const url = process.env.SUPABASE_URL;
const secret = process.env.SUPABASE_SECRET_KEY ?? process.env.SUPABASE_SERVICE_ROLE_KEY;
const bucket = process.env.SUPABASE_TRACK_BUCKET ?? "tracks";

if (!url || !secret) {
  throw new Error(
    "Set SUPABASE_URL and SUPABASE_SECRET_KEY (or SUPABASE_SERVICE_ROLE_KEY).",
  );
}

const supabase = createClient(url, secret, {
  auth: { persistSession: false, autoRefreshToken: false },
});
const options = {
  public: false,
  fileSizeLimit: 50 * 1024 * 1024,
  allowedMimeTypes: ["audio/mpeg", "audio/wav"],
};
const created = await supabase.storage.createBucket(bucket, options);
if (created.error?.message === "The resource already exists") {
  const updated = await supabase.storage.updateBucket(bucket, options);
  if (updated.error) throw updated.error;
  console.log(`Updated private bucket: ${bucket}`);
} else if (created.error) {
  throw created.error;
} else {
  console.log(`Created private bucket: ${bucket}`);
}
