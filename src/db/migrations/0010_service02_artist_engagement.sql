CREATE TABLE IF NOT EXISTS "artist_follows" (
  "follower_user_id" text NOT NULL REFERENCES "user"("id") ON DELETE CASCADE,
  "artist_user_id" text NOT NULL REFERENCES "profiles"("user_id") ON DELETE CASCADE,
  "created_at" timestamptz NOT NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY ("follower_user_id", "artist_user_id"),
  CONSTRAINT "artist_follows_not_self" CHECK ("follower_user_id" <> "artist_user_id")
);

CREATE TABLE IF NOT EXISTS "saved_tracks" (
  "user_id" text NOT NULL REFERENCES "user"("id") ON DELETE CASCADE,
  "track_id" text NOT NULL REFERENCES "tracks"("id") ON DELETE CASCADE,
  "created_at" timestamptz NOT NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY ("user_id", "track_id")
);

CREATE INDEX IF NOT EXISTS "artist_follows_artist_idx" ON "artist_follows" ("artist_user_id");
CREATE INDEX IF NOT EXISTS "artist_follows_library_idx"
  ON "artist_follows" ("follower_user_id", "created_at" DESC, "artist_user_id");
CREATE INDEX IF NOT EXISTS "saved_tracks_track_idx" ON "saved_tracks" ("track_id");
CREATE INDEX IF NOT EXISTS "saved_tracks_library_idx"
  ON "saved_tracks" ("user_id", "created_at" DESC, "track_id");

ALTER TABLE "artist_follows" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "saved_tracks" ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON TABLE "artist_follows", "saved_tracks" FROM PUBLIC;

DO $revoke_client_access$
DECLARE client_role text;
BEGIN
  FOREACH client_role IN ARRAY ARRAY['anon', 'authenticated'] LOOP
    IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = client_role) THEN
      EXECUTE format('REVOKE ALL ON TABLE "artist_follows", "saved_tracks" FROM %I', client_role);
    END IF;
  END LOOP;
END;
$revoke_client_access$;
