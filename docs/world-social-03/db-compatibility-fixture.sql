INSERT INTO "user" ("id", "name", "email", "emailVerified")
VALUES
  ('artist-fixture', 'Fixture Artist', 'artist@example.test', true),
  ('listener-fixture', 'Fixture Listener', 'listener@example.test', true),
  ('operator-fixture', 'Fixture Operator', 'operator@example.test', true);

INSERT INTO "account" ("id", "accountId", "providerId", "userId")
VALUES ('fixture-auth-account', 'artist-fixture', 'credential', 'artist-fixture');
INSERT INTO "session" ("id", "expiresAt", "token", "userId")
VALUES ('fixture-listener-session', '2026-12-12T00:00:00Z', 'synthetic-session-fixture', 'listener-fixture');

INSERT INTO profiles (user_id, public_id, display_name, time_zone, preferred_locale)
VALUES
  ('artist-fixture', '10000000-0000-4000-8000-000000000001', 'Fixture Artist', 'America/New_York', 'en'),
  ('listener-fixture', '10000000-0000-4000-8000-000000000002', 'Fixture Listener', 'Asia/Seoul', 'ko'),
  ('operator-fixture', '10000000-0000-4000-8000-000000000003', 'Fixture Operator', 'UTC', 'en');
INSERT INTO artist_profiles (user_id, artist_name, bio)
VALUES ('artist-fixture', 'Fixture Artist', 'Original fixture music');

INSERT INTO tracks (
  id, public_id, user_id, title, description, original_filename, storage_key,
  mime_type, file_size, duration_seconds, content_type, rights_confirmed
)
VALUES (
  'fixture-track', '20000000-0000-4000-8000-000000000001', 'artist-fixture',
  'Fixture original 🎧', 'Synthetic metadata for a migration probe',
  'fixture.wav', 'fixtures/fixture.wav', 'audio/wav', 4096, 84.25, 'human', true
);
INSERT INTO artist_follows (follower_user_id, artist_user_id)
VALUES ('listener-fixture', 'artist-fixture');
INSERT INTO saved_tracks (user_id, track_id) VALUES ('listener-fixture', 'fixture-track');

INSERT INTO showcases (id, title) VALUES ('fixture-showcase', 'Fixture Showcase');
INSERT INTO showcase_editions (id, showcase_id, title, starts_at, ends_at, time_zone, status, published_at)
VALUES (
  '30000000-0000-4000-8000-000000000001', 'fixture-showcase', 'Fixture Edition',
  '2027-01-12T00:00:00Z', '2027-01-12T01:00:00Z', 'America/New_York',
  'published', '2026-12-05T00:00:00Z'
);
INSERT INTO performance_slots (id, edition_id, starts_at, ends_at, turnover_seconds)
VALUES (
  '30000000-0000-4000-8000-000000000002', '30000000-0000-4000-8000-000000000001',
  '2027-01-12T00:00:00Z', '2027-01-12T00:05:00Z', 20
);
INSERT INTO performances (id, public_id, showcase_id, track_id, artist_user_id, position, starts_at, ends_at, status)
VALUES (
  'fixture-performance', '30000000-0000-4000-8000-000000000003', 'fixture-showcase', 'fixture-track',
  'artist-fixture', 1, '2027-01-12T00:00:00Z', '2027-01-12T00:05:00Z', 'scheduled'
);
INSERT INTO performance_reservations (
  id, public_id, edition_id, slot_id, user_id, track_id, performance_id, status,
  reserved_at, starts_at, ends_at, request_id, request_hash, policy_version
)
VALUES (
  '30000000-0000-4000-8000-000000000004', '30000000-0000-4000-8000-000000000005',
  '30000000-0000-4000-8000-000000000001', '30000000-0000-4000-8000-000000000002',
  'artist-fixture', 'fixture-track', 'fixture-performance', 'confirmed', '2026-12-05T00:00:00Z',
  '2027-01-12T00:00:00Z', '2027-01-12T00:05:00Z', '30000000-0000-4000-8000-000000000006',
  repeat('a', 64), 'fixture-policy'
);
INSERT INTO showcase_operators (user_id) VALUES ('operator-fixture');
INSERT INTO showcase_content_operators (user_id) VALUES ('operator-fixture');
INSERT INTO showcase_operation_audit (id, action, actor_user_id, edition_id)
VALUES (
  '30000000-0000-4000-8000-000000000007', 'publish-edition',
  'operator-fixture', '30000000-0000-4000-8000-000000000001'
);

INSERT INTO audio_sessions (id, track_id, started_at)
VALUES ('fixture-audio', 'fixture-track', '2026-12-05T00:00:00Z');
INSERT INTO world_preview_rooms (room_key, state)
VALUES (
  'local:fixture-venue',
  '{
    "members":{"10000000-0000-4000-8000-000000000002":{
      "connectionId":"40000000-0000-4000-8000-000000000001",
      "expiresAt":1796428800000,
      "guest":{"id":"10000000-0000-4000-8000-000000000002","displayName":"Fixture Listener"},
      "pose":{"x":1.25,"z":-3.5}
    }},
    "sequence":42,
    "gesture":null
  }'
);
INSERT INTO world_chat_messages (
  room_key, sender_user_id, sender_public_id, sender_display_name, client_id, body, sent_at
)
VALUES
  ('local:fixture-venue', 'artist-fixture', '10000000-0000-4000-8000-000000000001',
    'Fixture Artist', '40000000-0000-4000-8000-000000000002', 'Welcome 🎧', '2026-12-05T00:00:00Z'),
  ('local:fixture-venue', 'listener-fixture', '10000000-0000-4000-8000-000000000002',
    'Fixture Listener', '40000000-0000-4000-8000-000000000003', '안녕하세요', '2026-12-05T00:00:01Z');
