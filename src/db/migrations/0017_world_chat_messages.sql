CREATE TABLE world_chat_messages (
  id integer GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  room_key text NOT NULL,
  sender_user_id text NOT NULL REFERENCES "user" ("id") ON DELETE CASCADE,
  sender_public_id uuid NOT NULL,
  sender_display_name varchar(50) NOT NULL,
  client_id uuid NOT NULL,
  body text NOT NULL CHECK (char_length(btrim(body)) BETWEEN 1 AND 200),
  sent_at timestamptz NOT NULL,
  UNIQUE (room_key, sender_user_id, client_id)
);

CREATE INDEX world_chat_room_cursor_idx ON world_chat_messages (room_key, id);
CREATE INDEX world_chat_sender_rate_idx
  ON world_chat_messages (room_key, sender_user_id, sent_at DESC);
CREATE INDEX world_chat_sender_user_idx ON world_chat_messages (sender_user_id);

ALTER TABLE world_chat_messages ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON world_chat_messages FROM PUBLIC;
REVOKE ALL ON SEQUENCE world_chat_messages_id_seq FROM PUBLIC;

DO $$
BEGIN
  IF EXISTS (SELECT FROM pg_roles WHERE rolname = 'anon') THEN
    REVOKE ALL ON world_chat_messages FROM anon;
    REVOKE ALL ON SEQUENCE world_chat_messages_id_seq FROM anon;
  END IF;
  IF EXISTS (SELECT FROM pg_roles WHERE rolname = 'authenticated') THEN
    REVOKE ALL ON world_chat_messages FROM authenticated;
    REVOKE ALL ON SEQUENCE world_chat_messages_id_seq FROM authenticated;
  END IF;
END;
$$;
