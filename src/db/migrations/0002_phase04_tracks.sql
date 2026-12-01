CREATE TABLE IF NOT EXISTS "tracks" (
  "id" text PRIMARY KEY,
  "public_id" uuid NOT NULL UNIQUE,
  "user_id" text NOT NULL REFERENCES "user"("id") ON DELETE CASCADE,
  "title" varchar(120) NOT NULL,
  "description" varchar(500),
  "original_filename" varchar(255) NOT NULL,
  "storage_key" text NOT NULL UNIQUE,
  "mime_type" varchar(32) NOT NULL CHECK ("mime_type" IN ('audio/mpeg', 'audio/wav')),
  "file_size" integer NOT NULL CHECK ("file_size" > 0 AND "file_size" <= 52428800),
  "duration_seconds" integer NOT NULL CHECK ("duration_seconds" > 0 AND "duration_seconds" <= 600),
  "content_type" varchar(16) NOT NULL CHECK ("content_type" IN ('human', 'ai_assisted', 'ai_generated')),
  "rights_confirmed" boolean NOT NULL DEFAULT false,
  "active" boolean NOT NULL DEFAULT true,
  "created_at" timestamptz NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updated_at" timestamptz NOT NULL DEFAULT CURRENT_TIMESTAMP
);
CREATE INDEX IF NOT EXISTS "tracks_user_id_idx" ON "tracks" ("user_id");
