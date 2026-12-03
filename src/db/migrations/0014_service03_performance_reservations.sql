ALTER TABLE "performance_slots"
  ADD CONSTRAINT "performance_slots_id_edition_unique" UNIQUE ("id", "edition_id");

CREATE TABLE "performance_reservations" (
  "id" uuid PRIMARY KEY,
  "public_id" uuid NOT NULL UNIQUE,
  "edition_id" uuid NOT NULL,
  "slot_id" uuid NOT NULL,
  "user_id" text NOT NULL REFERENCES "user" ("id") ON DELETE CASCADE,
  "track_id" text REFERENCES "tracks" ("id") ON DELETE SET NULL,
  "performance_id" text NOT NULL UNIQUE REFERENCES "performances" ("id") ON DELETE CASCADE,
  "status" text NOT NULL CHECK ("status" IN ('confirmed', 'cancelled')),
  "reserved_at" timestamptz NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "starts_at" timestamptz NOT NULL,
  "ends_at" timestamptz NOT NULL,
  "cancelled_at" timestamptz,
  "request_id" uuid NOT NULL,
  "request_hash" varchar(64) NOT NULL CHECK ("request_hash" ~ '^[0-9a-f]{64}$'),
  "policy_version" varchar(40) NOT NULL,
  FOREIGN KEY ("slot_id", "edition_id")
    REFERENCES "performance_slots" ("id", "edition_id") ON DELETE RESTRICT,
  UNIQUE ("user_id", "request_id"),
  CHECK ("reserved_at" < "starts_at" AND "starts_at" < "ends_at"),
  CHECK (("status" = 'cancelled') = ("cancelled_at" IS NOT NULL)),
  CHECK ("cancelled_at" IS NULL OR "cancelled_at" >= "reserved_at")
);

CREATE UNIQUE INDEX "performance_reservations_confirmed_slot_idx"
  ON "performance_reservations" ("slot_id") WHERE "status" = 'confirmed';
CREATE INDEX "performance_reservations_confirmed_edition_idx"
  ON "performance_reservations" ("edition_id", "ends_at") WHERE "status" = 'confirmed';
CREATE INDEX "performance_reservations_user_timeline_idx"
  ON "performance_reservations" ("user_id", "starts_at" DESC);
CREATE INDEX "performance_reservations_track_idx"
  ON "performance_reservations" ("track_id") WHERE "track_id" IS NOT NULL;
CREATE INDEX "performance_reservations_slot_history_idx"
  ON "performance_reservations" ("slot_id", "edition_id");

ALTER TABLE "performance_reservations" ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON "performance_reservations" FROM PUBLIC;

DO $$
BEGIN
  IF EXISTS (SELECT FROM pg_roles WHERE rolname = 'anon') THEN
    REVOKE ALL ON "performance_reservations" FROM anon;
  END IF;
  IF EXISTS (SELECT FROM pg_roles WHERE rolname = 'authenticated') THEN
    REVOKE ALL ON "performance_reservations" FROM authenticated;
  END IF;
END;
$$;
