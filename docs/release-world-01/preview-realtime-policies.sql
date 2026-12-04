-- Apply only to the approved, isolated RELEASE-WORLD-01 Supabase Preview project.
-- Prepare-only reference. This file is outside the application migration directory.
-- Keep Allow public access disabled in this Preview project's Realtime settings.

BEGIN;

DO $$
BEGIN
  IF NOT COALESCE(
    (SELECT relrowsecurity FROM pg_class WHERE oid = to_regclass('realtime.messages')),
    false
  ) THEN
    RAISE EXCEPTION 'Expected Supabase-managed realtime.messages with RLS enabled';
  END IF;
END;
$$;

DROP POLICY IF EXISTS world_release_01_receive ON realtime.messages;
DROP POLICY IF EXISTS world_release_01_scope_read ON realtime.messages;
DROP POLICY IF EXISTS world_release_01_block_client_send ON realtime.messages;

CREATE POLICY world_release_01_receive
ON realtime.messages
AS PERMISSIVE
FOR SELECT TO authenticated
USING (
  topic = 'preview:release-world-01'
  AND extension = 'broadcast'
  AND (SELECT realtime.topic()) = 'preview:release-world-01'
  AND (SELECT auth.jwt() ->> 'world_room') = 'preview:release-world-01'
  AND (SELECT auth.uid()) IS NOT NULL
);

-- Existing permissive policies cannot widen access to this topic or let its token read another topic.
CREATE POLICY world_release_01_scope_read
ON realtime.messages
AS RESTRICTIVE
FOR SELECT TO anon, authenticated
USING (
  (
    topic IS DISTINCT FROM 'preview:release-world-01'
    AND (SELECT realtime.topic()) IS DISTINCT FROM 'preview:release-world-01'
    AND (SELECT auth.jwt() ->> 'world_room') IS DISTINCT FROM 'preview:release-world-01'
  )
  OR (
    topic = 'preview:release-world-01'
    AND extension = 'broadcast'
    AND (SELECT realtime.topic()) = 'preview:release-world-01'
    AND (SELECT auth.jwt() ->> 'role') = 'authenticated'
    AND (SELECT auth.jwt() ->> 'world_room') = 'preview:release-world-01'
    AND (SELECT auth.uid()) IS NOT NULL
  )
);

-- Only the server sends the wake signal. Browser Broadcast and Presence sends stay denied.
CREATE POLICY world_release_01_block_client_send
ON realtime.messages
AS RESTRICTIVE
FOR INSERT TO anon, authenticated
WITH CHECK (
  topic IS DISTINCT FROM 'preview:release-world-01'
  AND (SELECT realtime.topic()) IS DISTINCT FROM 'preview:release-world-01'
  AND (SELECT auth.jwt() ->> 'world_room') IS DISTINCT FROM 'preview:release-world-01'
);

COMMIT;
