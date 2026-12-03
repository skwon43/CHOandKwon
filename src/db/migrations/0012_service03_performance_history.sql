-- A performance keeps its identity and timeline after its source track is removed.
ALTER TABLE "performances"
  DROP CONSTRAINT "performances_track_id_fkey",
  ALTER COLUMN "track_id" DROP NOT NULL,
  ADD CONSTRAINT "performances_track_id_fkey"
    FOREIGN KEY ("track_id") REFERENCES "tracks"("id") ON DELETE SET NULL;
