CREATE TABLE world_preview_rooms (
  room_key text PRIMARY KEY,
  state jsonb NOT NULL
);

ALTER TABLE world_preview_rooms ENABLE ROW LEVEL SECURITY;
