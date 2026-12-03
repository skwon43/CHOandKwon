CREATE UNIQUE INDEX "tracks_media_owner_idx" ON "tracks" ("id", "user_id");

CREATE TABLE "media_assets" (
  "kind" text NOT NULL CHECK ("kind" IN ('artist-avatar', 'artist-banner', 'track-cover')),
  "owner_user_id" text NOT NULL REFERENCES "user"("id") ON DELETE CASCADE,
  "profile_user_id" text REFERENCES "profiles"("user_id") ON DELETE CASCADE,
  "track_id" text,
  "storage_key" text PRIMARY KEY,
  "storage_backend" text NOT NULL CHECK ("storage_backend" IN ('local', 'supabase')),
  "mime_type" text NOT NULL CHECK ("mime_type" = 'image/webp'),
  "width" integer NOT NULL,
  "height" integer NOT NULL,
  "byte_size" integer NOT NULL CHECK ("byte_size" > 0 AND "byte_size" <= 10485760),
  "rights_confirmed" boolean NOT NULL CHECK ("rights_confirmed"),
  "created_at" timestamptz NOT NULL DEFAULT CURRENT_TIMESTAMP,
  UNIQUE ("kind", "profile_user_id"),
  UNIQUE ("kind", "track_id"),
  FOREIGN KEY ("track_id", "owner_user_id") REFERENCES "tracks"("id", "user_id") ON DELETE CASCADE,
  CONSTRAINT "media_asset_target" CHECK (
    ("kind" = 'track-cover' AND "track_id" IS NOT NULL AND "profile_user_id" IS NULL)
    OR ("kind" IN ('artist-avatar', 'artist-banner') AND "track_id" IS NULL
      AND "profile_user_id" IS NOT NULL AND "profile_user_id" = "owner_user_id")
  ),
  CONSTRAINT "media_asset_dimensions" CHECK (
    ("kind" = 'artist-avatar' AND "width" = 512 AND "height" = 512)
    OR ("kind" = 'artist-banner' AND "width" = 1600 AND "height" = 600)
    OR ("kind" = 'track-cover' AND "width" = 1024 AND "height" = 1024)
  )
);

CREATE INDEX "media_assets_owner_idx" ON "media_assets" ("owner_user_id");
CREATE INDEX "media_assets_profile_fk_idx" ON "media_assets" ("profile_user_id");
CREATE INDEX "media_assets_track_fk_idx" ON "media_assets" ("track_id", "owner_user_id");

CREATE TABLE "media_cleanup_jobs" (
  "storage_key" text PRIMARY KEY,
  "storage_backend" text NOT NULL CHECK ("storage_backend" IN ('local', 'supabase')),
  "next_attempt_at" timestamptz NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "lease_until" timestamptz,
  "attempt_count" integer NOT NULL DEFAULT 0 CHECK ("attempt_count" >= 0)
);

CREATE INDEX "media_cleanup_due_idx" ON "media_cleanup_jobs"
  ("storage_backend", "next_attempt_at");

CREATE TABLE "media_upload_intents" (
  "id" uuid PRIMARY KEY,
  "owner_user_id" text NOT NULL REFERENCES "user"("id") ON DELETE CASCADE,
  "target_public_id" uuid NOT NULL,
  "kind" text NOT NULL CHECK ("kind" IN ('artist-avatar', 'artist-banner', 'track-cover')),
  "storage_key" text NOT NULL UNIQUE REFERENCES "media_cleanup_jobs"("storage_key") ON DELETE CASCADE,
  "content_type" text NOT NULL CHECK ("content_type" IN ('image/jpeg', 'image/png', 'image/webp')),
  "byte_size" integer NOT NULL CHECK ("byte_size" > 0 AND "byte_size" <= 10485760),
  "expires_at" timestamptz NOT NULL,
  "rights_confirmed" boolean NOT NULL CHECK ("rights_confirmed")
);

CREATE INDEX "media_upload_intents_owner_idx" ON "media_upload_intents" ("owner_user_id");

CREATE FUNCTION "enqueue_retired_media_object"() RETURNS trigger
LANGUAGE plpgsql SET search_path = '' AS $media_retirement$
BEGIN
  IF TG_OP = 'UPDATE' THEN
    IF OLD.storage_key = NEW.storage_key THEN
      RETURN NULL;
    END IF;
  END IF;

  INSERT INTO public."media_cleanup_jobs" ("storage_key", "storage_backend")
  VALUES (OLD.storage_key, OLD.storage_backend)
  ON CONFLICT ("storage_key") DO NOTHING;
  RETURN NULL;
END;
$media_retirement$;

CREATE TRIGGER "media_assets_retirement"
AFTER UPDATE OF "storage_key" OR DELETE ON "media_assets"
FOR EACH ROW EXECUTE FUNCTION "enqueue_retired_media_object"();

ALTER TABLE "media_assets" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "media_cleanup_jobs" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "media_upload_intents" ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON TABLE "media_assets", "media_cleanup_jobs", "media_upload_intents" FROM PUBLIC;
REVOKE ALL ON FUNCTION "enqueue_retired_media_object"() FROM PUBLIC;

DO $revoke_client_access$
DECLARE client_role text;
BEGIN
  FOREACH client_role IN ARRAY ARRAY['anon', 'authenticated'] LOOP
    IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = client_role) THEN
      EXECUTE format('REVOKE ALL ON TABLE "media_assets", "media_cleanup_jobs", "media_upload_intents" FROM %I', client_role);
      EXECUTE format('REVOKE ALL ON FUNCTION "enqueue_retired_media_object"() FROM %I', client_role);
    END IF;
  END LOOP;
END;
$revoke_client_access$;
