CREATE TABLE showcase_metrics (
  performance_id uuid PRIMARY KEY REFERENCES performances(public_id) ON DELETE CASCADE,
  peak integer NOT NULL DEFAULT 0 CHECK (peak >= 0),
  entries integer NOT NULL DEFAULT 0 CHECK (entries >= 0),
  reactions integer NOT NULL DEFAULT 0 CHECK (reactions >= 0),
  offers integer NOT NULL DEFAULT 0 CHECK (offers >= 0),
  answers integer NOT NULL DEFAULT 0 CHECK (answers >= 0),
  updated_at timestamptz NOT NULL DEFAULT CURRENT_TIMESTAMP
);
ALTER TABLE showcase_metrics ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON showcase_metrics FROM PUBLIC;
DO $$
DECLARE client_role text;
BEGIN
  FOR client_role IN SELECT rolname FROM pg_roles WHERE rolname IN ('anon','authenticated')
  LOOP
    EXECUTE format('REVOKE ALL ON showcase_metrics FROM %I', client_role);
  END LOOP;
END $$;
