CREATE TABLE world_social_pairs (
  low_user_id text COLLATE "C" NOT NULL REFERENCES "user" ("id") ON DELETE CASCADE,
  high_user_id text COLLATE "C" NOT NULL REFERENCES "user" ("id") ON DELETE CASCADE,
  requester_user_id text,
  friends_since timestamptz,
  low_blocked_at timestamptz,
  high_blocked_at timestamptz,
  low_read_through integer NOT NULL DEFAULT 0 CHECK (low_read_through >= 0),
  high_read_through integer NOT NULL DEFAULT 0 CHECK (high_read_through >= 0),
  PRIMARY KEY (low_user_id, high_user_id),
  CHECK (low_user_id < high_user_id),
  CHECK (requester_user_id IS NULL OR requester_user_id IN (low_user_id, high_user_id)),
  CHECK (requester_user_id IS NULL OR friends_since IS NULL),
  CHECK (
    (low_blocked_at IS NULL AND high_blocked_at IS NULL)
    OR (requester_user_id IS NULL AND friends_since IS NULL)
  )
);

CREATE INDEX world_social_pairs_high_idx ON world_social_pairs (high_user_id, low_user_id);

CREATE TABLE world_social_preferences (
  user_id text PRIMARY KEY REFERENCES "user" ("id") ON DELETE CASCADE,
  share_venue boolean NOT NULL DEFAULT false
);

CREATE TABLE world_social_messages (
  id integer GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  low_user_id text COLLATE "C" NOT NULL,
  high_user_id text COLLATE "C" NOT NULL,
  sender_user_id text NOT NULL,
  client_id uuid NOT NULL,
  body text NOT NULL CHECK (char_length(btrim(body)) BETWEEN 1 AND 1000),
  sent_at timestamptz NOT NULL,
  FOREIGN KEY (low_user_id, high_user_id)
    REFERENCES world_social_pairs (low_user_id, high_user_id) ON DELETE CASCADE,
  CHECK (sender_user_id IN (low_user_id, high_user_id)),
  UNIQUE (low_user_id, high_user_id, sender_user_id, client_id)
);

CREATE INDEX world_social_messages_pair_cursor_idx
  ON world_social_messages (low_user_id, high_user_id, id);
CREATE INDEX world_social_messages_sender_rate_idx
  ON world_social_messages (sender_user_id, sent_at DESC);

ALTER TABLE world_social_pairs ENABLE ROW LEVEL SECURITY;
ALTER TABLE world_social_preferences ENABLE ROW LEVEL SECURITY;
ALTER TABLE world_social_messages ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON world_social_pairs, world_social_preferences, world_social_messages FROM PUBLIC;
REVOKE ALL ON SEQUENCE world_social_messages_id_seq FROM PUBLIC;

DO $$
BEGIN
  IF EXISTS (SELECT FROM pg_roles WHERE rolname = 'anon') THEN
    REVOKE ALL ON world_social_pairs, world_social_preferences, world_social_messages FROM anon;
    REVOKE ALL ON SEQUENCE world_social_messages_id_seq FROM anon;
  END IF;
  IF EXISTS (SELECT FROM pg_roles WHERE rolname = 'authenticated') THEN
    REVOKE ALL ON world_social_pairs, world_social_preferences, world_social_messages FROM authenticated;
    REVOKE ALL ON SEQUENCE world_social_messages_id_seq FROM authenticated;
  END IF;
END;
$$;
