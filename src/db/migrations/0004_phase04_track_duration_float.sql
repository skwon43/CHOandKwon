ALTER TABLE "tracks"
  ALTER COLUMN "duration_seconds" TYPE double precision
  USING "duration_seconds"::double precision;
