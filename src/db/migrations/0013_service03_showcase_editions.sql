CREATE TABLE "showcase_operators" (
  "user_id" text PRIMARY KEY REFERENCES "user" ("id") ON DELETE CASCADE,
  "granted_at" timestamptz NOT NULL DEFAULT CURRENT_TIMESTAMP
);

CREATE TABLE "showcase_editions" (
  "id" uuid PRIMARY KEY,
  "showcase_id" text NOT NULL REFERENCES "showcases" ("id") ON DELETE RESTRICT,
  "title" varchar(120) NOT NULL CHECK (length(trim("title")) > 0),
  "description" varchar(2000),
  "starts_at" timestamptz NOT NULL,
  "ends_at" timestamptz NOT NULL CHECK ("ends_at" > "starts_at"),
  "time_zone" varchar(80) NOT NULL CHECK (length("time_zone") > 0),
  "status" varchar(9) NOT NULL DEFAULT 'draft' CHECK ("status" IN ('draft', 'published')),
  "created_at" timestamptz NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updated_at" timestamptz NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "published_at" timestamptz,
  CHECK (("status" = 'published') = ("published_at" IS NOT NULL))
);

CREATE INDEX "showcase_editions_published_time_idx"
  ON "showcase_editions" ("showcase_id", "starts_at", "ends_at") WHERE "status" = 'published';

CREATE TABLE "performance_slots" (
  "id" uuid PRIMARY KEY,
  "edition_id" uuid NOT NULL REFERENCES "showcase_editions" ("id") ON DELETE RESTRICT,
  "starts_at" timestamptz NOT NULL,
  "ends_at" timestamptz NOT NULL,
  "bookable" boolean NOT NULL DEFAULT true,
  "turnover_seconds" integer NOT NULL DEFAULT 0 CHECK ("turnover_seconds" BETWEEN 0 AND 300),
  CHECK ("ends_at" >= "starts_at" + ("turnover_seconds" + 1) * INTERVAL '1 second'),
  UNIQUE ("edition_id", "starts_at")
);

CREATE TABLE "showcase_operation_audit" (
  "id" uuid PRIMARY KEY,
  "action" text NOT NULL CHECK ("action" IN (
    'grant-operator', 'revoke-operator', 'create-edition', 'add-slot', 'publish-edition', 'withdraw-edition'
  )),
  "actor_user_id" text REFERENCES "user" ("id") ON DELETE SET NULL,
  "subject_user_id" text REFERENCES "user" ("id") ON DELETE SET NULL,
  "edition_id" uuid REFERENCES "showcase_editions" ("id") ON DELETE RESTRICT,
  "slot_id" uuid REFERENCES "performance_slots" ("id") ON DELETE RESTRICT,
  "request_id" uuid,
  "input_hash" varchar(64),
  "created_at" timestamptz NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CHECK (("request_id" IS NULL) = ("input_hash" IS NULL)),
  CHECK ("input_hash" IS NULL OR "input_hash" ~ '^[0-9a-f]{64}$'),
  UNIQUE ("actor_user_id", "request_id")
);

CREATE INDEX "showcase_operation_audit_edition_idx"
  ON "showcase_operation_audit" ("edition_id", "created_at");

ALTER TABLE "performances"
  ADD COLUMN "queue_request_id" uuid,
  ADD COLUMN "queue_input_hash" varchar(64),
  ADD CONSTRAINT "performances_queue_receipt_check"
    CHECK (("queue_request_id" IS NULL) = ("queue_input_hash" IS NULL)
           AND ("queue_input_hash" IS NULL OR "queue_input_hash" ~ '^[0-9a-f]{64}$'));

CREATE UNIQUE INDEX "performances_queue_request_idx"
  ON "performances" ("artist_user_id", "queue_request_id") WHERE "queue_request_id" IS NOT NULL;

ALTER TABLE "showcase_operators" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "showcase_editions" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "performance_slots" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "showcase_operation_audit" ENABLE ROW LEVEL SECURITY;

REVOKE ALL ON "showcase_operators", "showcase_editions", "performance_slots", "showcase_operation_audit" FROM PUBLIC;

DO $$
BEGIN
  IF EXISTS (SELECT FROM pg_roles WHERE rolname = 'anon') THEN
    REVOKE ALL ON "showcase_operators", "showcase_editions", "performance_slots", "showcase_operation_audit" FROM anon;
  END IF;
  IF EXISTS (SELECT FROM pg_roles WHERE rolname = 'authenticated') THEN
    REVOKE ALL ON "showcase_operators", "showcase_editions", "performance_slots", "showcase_operation_audit" FROM authenticated;
  END IF;
END;
$$;
