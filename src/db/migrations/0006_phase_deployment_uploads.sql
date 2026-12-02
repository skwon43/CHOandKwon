CREATE TABLE "track_upload_intents" (
  "id" text PRIMARY KEY,
  "user_id" text NOT NULL REFERENCES "user" ("id") ON DELETE CASCADE,
  "storage_key" text NOT NULL UNIQUE,
  "original_filename" text NOT NULL CHECK (char_length("original_filename") BETWEEN 1 AND 255),
  "declared_mime_type" text NOT NULL CHECK ("declared_mime_type" IN ('audio/mpeg', 'audio/wav')),
  "file_size" integer NOT NULL CHECK ("file_size" BETWEEN 1 AND 52428800),
  "title" text NOT NULL CHECK (char_length("title") BETWEEN 1 AND 120),
  "description" text,
  "content_type" text NOT NULL CHECK ("content_type" IN ('human', 'ai_assisted', 'ai_generated')),
  "rights_confirmed" boolean NOT NULL CHECK ("rights_confirmed" = TRUE),
  "expires_at" timestamptz NOT NULL,
  "created_at" timestamptz NOT NULL DEFAULT CURRENT_TIMESTAMP
);

CREATE INDEX "track_upload_intents_user_expires_idx"
  ON "track_upload_intents" ("user_id", "expires_at");

ALTER TABLE "track_upload_intents" ENABLE ROW LEVEL SECURITY;
