CREATE TABLE showcase_live_signals (
  id integer GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  performance_id uuid NOT NULL REFERENCES performances (public_id) ON DELETE CASCADE,
  sender_id uuid NOT NULL,
  target_id uuid,
  message jsonb NOT NULL,
  sent_at timestamptz NOT NULL DEFAULT clock_timestamp()
);

CREATE INDEX showcase_live_signals_room_cursor ON showcase_live_signals (performance_id, id);
CREATE INDEX showcase_live_signals_expiry ON showcase_live_signals (sent_at);

CREATE TABLE legacy_venue_rooms (
  room_key text PRIMARY KEY,
  state jsonb NOT NULL
);

INSERT INTO legacy_venue_rooms (room_key, state) VALUES ('community', '[]');

ALTER TABLE showcase_live_signals ENABLE ROW LEVEL SECURITY;
ALTER TABLE legacy_venue_rooms ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON showcase_live_signals, legacy_venue_rooms FROM PUBLIC;
REVOKE ALL ON SEQUENCE showcase_live_signals_id_seq FROM PUBLIC;

DO $$
DECLARE
  client_role text;
BEGIN
  FOR client_role IN SELECT rolname FROM pg_roles WHERE rolname IN ('anon', 'authenticated')
  LOOP
    EXECUTE format('REVOKE ALL ON showcase_live_signals, legacy_venue_rooms FROM %I', client_role);
    EXECUTE format('REVOKE ALL ON SEQUENCE showcase_live_signals_id_seq FROM %I', client_role);
  END LOOP;
END;
$$;
