-- Existing grants stay permanent. Use an explicit expiry for rehearsals.
ALTER TABLE showcase_operators
  ADD COLUMN expires_at timestamptz,
  ADD CONSTRAINT stage_grant_duration CHECK (expires_at IS NULL OR expires_at > granted_at);
ALTER TABLE showcase_content_operators
  ADD COLUMN expires_at timestamptz,
  ADD CONSTRAINT content_grant_duration CHECK (expires_at IS NULL OR expires_at > granted_at);

CREATE INDEX showcase_audit_slot_idx ON showcase_operation_audit(slot_id);
CREATE INDEX showcase_audit_subject_idx ON showcase_operation_audit(subject_user_id);
