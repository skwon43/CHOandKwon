ALTER TABLE "tracks"
  ALTER COLUMN "duration_seconds" TYPE numeric(10,3)
  USING "duration_seconds"::numeric(10,3);
