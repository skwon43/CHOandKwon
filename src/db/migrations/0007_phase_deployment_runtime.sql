CREATE TABLE "audio_sessions" (
  "id" text PRIMARY KEY,
  "track_id" text NOT NULL,
  "started_at" timestamptz NOT NULL,
  "updated_at" timestamptz NOT NULL DEFAULT CURRENT_TIMESTAMP
);

INSERT INTO "audio_sessions" ("id", "track_id", "started_at")
VALUES ('demo-room', 'basement-signal', CURRENT_TIMESTAMP)
ON CONFLICT ("id") DO NOTHING;

ALTER TABLE "audio_sessions" ENABLE ROW LEVEL SECURITY;
