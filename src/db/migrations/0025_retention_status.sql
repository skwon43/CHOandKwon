-- One row per trigger. No messages, client identifiers or request headers.
CREATE TABLE venue_retention_status (
  trigger_kind text PRIMARY KEY CHECK (trigger_kind IN ('manual', 'scheduled')),
  completed_at timestamptz NOT NULL DEFAULT statement_timestamp(),
  removed integer NOT NULL CHECK (removed >= 0),
  batch_limit_reached boolean NOT NULL
);
ALTER TABLE venue_retention_status ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON venue_retention_status FROM PUBLIC;
DO $$
DECLARE client_role text;
BEGIN
  FOR client_role IN SELECT rolname FROM pg_roles WHERE rolname IN ('anon','authenticated')
  LOOP
    EXECUTE format('REVOKE ALL ON venue_retention_status FROM %I', client_role);
  END LOOP;
END $$;
