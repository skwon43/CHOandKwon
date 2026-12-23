CREATE TABLE venue_avatar_styles (
  user_id text PRIMARY KEY REFERENCES profiles(user_id) ON DELETE CASCADE,
  outfit smallint NOT NULL CHECK (outfit BETWEEN 0 AND 11),
  tone smallint NOT NULL CHECK (tone BETWEEN 0 AND 7),
  hair smallint NOT NULL CHECK (hair BETWEEN 0 AND 5),
  cut smallint NOT NULL CHECK (cut BETWEEN 0 AND 3),
  shape smallint NOT NULL CHECK (shape BETWEEN 0 AND 3),
  updated_at timestamptz NOT NULL DEFAULT CURRENT_TIMESTAMP
);

ALTER TABLE venue_avatar_styles ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON venue_avatar_styles FROM PUBLIC;
DO $$
DECLARE client_role text;
BEGIN
  FOR client_role IN SELECT rolname FROM pg_roles WHERE rolname IN ('anon','authenticated')
  LOOP
    EXECUTE format('REVOKE ALL ON venue_avatar_styles FROM %I', client_role);
  END LOOP;
END $$;
