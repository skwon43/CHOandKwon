ALTER TABLE "performances"
  DROP CONSTRAINT IF EXISTS "performances_showcase_id_artist_user_id_key";

CREATE UNIQUE INDEX IF NOT EXISTS "performances_active_artist_unique"
  ON "performances" ("showcase_id", "artist_user_id")
  WHERE "status" IN ('scheduled', 'live');

ALTER TABLE "performances"
  DROP CONSTRAINT IF EXISTS "performances_track_id_fkey";

ALTER TABLE "performances"
  ADD CONSTRAINT "performances_track_id_fkey"
  FOREIGN KEY ("track_id") REFERENCES "tracks"("id") ON DELETE CASCADE;
