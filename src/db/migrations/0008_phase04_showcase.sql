CREATE TABLE IF NOT EXISTS "showcases" (
  "id" text PRIMARY KEY,
  "title" varchar(120) NOT NULL,
  "created_at" timestamptz NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updated_at" timestamptz NOT NULL DEFAULT CURRENT_TIMESTAMP
);

CREATE TABLE IF NOT EXISTS "performances" (
  "id" text PRIMARY KEY,
  "public_id" uuid NOT NULL UNIQUE,
  "showcase_id" text NOT NULL REFERENCES "showcases"("id") ON DELETE CASCADE,
  "track_id" text NOT NULL REFERENCES "tracks"("id") ON DELETE RESTRICT,
  "artist_user_id" text NOT NULL REFERENCES "user"("id") ON DELETE CASCADE,
  "position" integer NOT NULL CHECK ("position" > 0),
  "starts_at" timestamptz NOT NULL,
  "ends_at" timestamptz NOT NULL,
  "status" varchar(12) NOT NULL DEFAULT 'scheduled'
    CHECK ("status" IN ('scheduled', 'live', 'completed', 'cancelled')),
  "created_at" timestamptz NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updated_at" timestamptz NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CHECK ("ends_at" > "starts_at"),
  UNIQUE ("showcase_id", "position"),
  UNIQUE ("showcase_id", "artist_user_id")
);

CREATE INDEX IF NOT EXISTS "performances_schedule_idx"
  ON "performances" ("showcase_id", "starts_at", "ends_at");
CREATE INDEX IF NOT EXISTS "performances_track_status_idx"
  ON "performances" ("track_id", "status");

INSERT INTO "showcases" ("id", "title")
VALUES ('community', 'FIRST STAGE Community Showcase')
ON CONFLICT ("id") DO NOTHING;

ALTER TABLE "showcases" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "performances" ENABLE ROW LEVEL SECURITY;
