CREATE TABLE world_venue_reports (
  sequence integer GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  id uuid NOT NULL UNIQUE,
  reporter_user_id text REFERENCES "user" ("id") ON DELETE SET NULL,
  target_user_id text REFERENCES "user" ("id") ON DELETE SET NULL,
  target_public_id uuid NOT NULL,
  reason text NOT NULL
    CHECK (reason IN ('harassment', 'hate', 'spam', 'impersonation', 'inappropriate', 'other')),
  details text CHECK (char_length(btrim(details)) BETWEEN 1 AND 1000),
  status text NOT NULL DEFAULT 'received'
    CHECK (status IN ('received', 'reviewing', 'resolved')),
  evidence_kind text CHECK (evidence_kind IN ('world-chat', 'direct-message')),
  evidence_id integer CHECK (evidence_id > 0),
  evidence_body text,
  evidence_sent_at timestamptz,
  created_at timestamptz NOT NULL,
  CHECK (reporter_user_id <> target_user_id),
  CHECK (
    num_nonnulls(evidence_kind, evidence_id, evidence_body, evidence_sent_at) IN (0, 4)
  )
);

CREATE INDEX world_venue_reports_queue_idx ON world_venue_reports (status, sequence DESC);
CREATE INDEX world_venue_reports_reporter_rate_idx
  ON world_venue_reports (reporter_user_id, created_at DESC);
CREATE INDEX world_venue_reports_target_idx ON world_venue_reports (target_user_id);

CREATE TABLE world_venue_report_events (
  report_id uuid NOT NULL REFERENCES world_venue_reports (id) ON DELETE CASCADE,
  status text NOT NULL CHECK (status IN ('received', 'reviewing', 'resolved')),
  actor_user_id text REFERENCES "user" ("id") ON DELETE SET NULL,
  note text CHECK (char_length(btrim(note)) BETWEEN 1 AND 500),
  created_at timestamptz NOT NULL,
  PRIMARY KEY (report_id, status)
);

CREATE INDEX world_venue_report_events_actor_idx ON world_venue_report_events (actor_user_id);

ALTER TABLE world_venue_reports ENABLE ROW LEVEL SECURITY;
ALTER TABLE world_venue_report_events ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON world_venue_reports, world_venue_report_events FROM PUBLIC;
REVOKE ALL ON SEQUENCE world_venue_reports_sequence_seq FROM PUBLIC;

DO $$
BEGIN
  IF EXISTS (SELECT FROM pg_roles WHERE rolname = 'anon') THEN
    REVOKE ALL ON world_venue_reports, world_venue_report_events FROM anon;
    REVOKE ALL ON SEQUENCE world_venue_reports_sequence_seq FROM anon;
  END IF;
  IF EXISTS (SELECT FROM pg_roles WHERE rolname = 'authenticated') THEN
    REVOKE ALL ON world_venue_reports, world_venue_report_events FROM authenticated;
    REVOKE ALL ON SEQUENCE world_venue_reports_sequence_seq FROM authenticated;
  END IF;
END;
$$;
