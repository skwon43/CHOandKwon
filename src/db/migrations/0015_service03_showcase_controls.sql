ALTER TABLE "performances"
  DROP CONSTRAINT "performances_status_check",
  ADD COLUMN "cancelled_at" timestamptz,
  ADD COLUMN "interrupted_at" timestamptz,
  ADD CONSTRAINT "performances_status_check"
    CHECK ("status" IN ('scheduled', 'live', 'completed', 'cancelled', 'interrupted')),
  ADD CONSTRAINT "performances_cancellation_check"
    CHECK ("cancelled_at" IS NULL OR ("status" = 'cancelled' AND "cancelled_at" < "starts_at")),
  ADD CONSTRAINT "performances_interruption_check"
    CHECK (("status" = 'interrupted') = ("interrupted_at" IS NOT NULL)
      AND ("interrupted_at" IS NULL OR ("interrupted_at" >= "starts_at" AND "interrupted_at" < "ends_at")));

ALTER TABLE "showcase_editions"
  DROP CONSTRAINT "showcase_editions_status_check",
  DROP CONSTRAINT "showcase_editions_check1",
  ADD COLUMN "cancelled_at" timestamptz,
  ADD CONSTRAINT "showcase_editions_status_check"
    CHECK ("status" IN ('draft', 'published', 'cancelled')),
  ADD CONSTRAINT "showcase_editions_publication_check"
    CHECK ("status" = 'cancelled' OR ("status" = 'published') = ("published_at" IS NOT NULL)),
  ADD CONSTRAINT "showcase_editions_cancellation_check"
    CHECK (("status" = 'cancelled') = ("cancelled_at" IS NOT NULL));

ALTER TABLE "performance_reservations"
  ADD COLUMN "replaced_by_reservation_id" uuid UNIQUE
    REFERENCES "performance_reservations" ("id") ON DELETE SET NULL,
  ADD CONSTRAINT "performance_reservations_replacement_check"
    CHECK ("replaced_by_reservation_id" IS NULL
      OR ("status" = 'cancelled' AND "replaced_by_reservation_id" <> "id"));

ALTER TABLE "tracks"
  ADD COLUMN "rights_withdrawn_at" timestamptz,
  ADD COLUMN "rights_blocked_at" timestamptz,
  ADD CONSTRAINT "tracks_review_restriction_check"
    CHECK (("rights_withdrawn_at" IS NULL AND "rights_blocked_at" IS NULL)
      OR (NOT "active" AND NOT "rights_confirmed"));

CREATE TABLE "showcase_content_operators" (
  "user_id" text PRIMARY KEY REFERENCES "user" ("id") ON DELETE CASCADE,
  "granted_at" timestamptz NOT NULL DEFAULT CURRENT_TIMESTAMP
);

ALTER TABLE "showcase_operation_audit"
  DROP CONSTRAINT "showcase_operation_audit_action_check",
  ADD CONSTRAINT "showcase_operation_audit_action_check"
    CHECK ("action" IN (
      'grant-operator', 'revoke-operator', 'grant-content-operator', 'revoke-content-operator',
      'create-edition', 'add-slot', 'publish-edition', 'withdraw-edition'
    ));

CREATE TABLE "showcase_control_actions" (
  "id" uuid PRIMARY KEY,
  "actor_user_id" text REFERENCES "user" ("id") ON DELETE SET NULL,
  "scope" text NOT NULL CHECK ("scope" IN ('stage', 'content')),
  "action" text NOT NULL CHECK ("action" IN (
    'cancel-performance', 'interrupt-performance', 'cancel-edition', 'withdraw-rights', 'block-content'
  )),
  "target_id" uuid NOT NULL,
  "reason" text NOT NULL CHECK ("reason" IN (
    'artist-request', 'schedule-change', 'technical-issue', 'safety', 'rights-withdrawal', 'rights-claim'
  )),
  "executed_at" timestamptz NOT NULL,
  "request_id" uuid NOT NULL,
  "input_hash" varchar(64) NOT NULL CHECK ("input_hash" ~ '^[0-9a-f]{64}$'),
  "transitions" jsonb NOT NULL CHECK (jsonb_typeof("transitions") = 'array'),
  CHECK (("scope" = 'stage') = ("action" IN ('cancel-performance', 'interrupt-performance', 'cancel-edition'))),
  UNIQUE ("actor_user_id", "request_id")
);

CREATE INDEX "showcase_control_actions_scope_time_idx"
  ON "showcase_control_actions" ("scope", "executed_at" DESC, "id");

ALTER TABLE "showcase_content_operators" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "showcase_control_actions" ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON "showcase_content_operators", "showcase_control_actions" FROM PUBLIC;

DO $$
BEGIN
  IF EXISTS (SELECT FROM pg_roles WHERE rolname = 'anon') THEN
    REVOKE ALL ON "showcase_content_operators", "showcase_control_actions" FROM anon;
  END IF;
  IF EXISTS (SELECT FROM pg_roles WHERE rolname = 'authenticated') THEN
    REVOKE ALL ON "showcase_content_operators", "showcase_control_actions" FROM authenticated;
  END IF;
END;
$$;
