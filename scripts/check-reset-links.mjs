// Inspect only metadata, even when the application already has active users.
export async function resetLinkReadiness(client) {
  const {
    rows: [checks],
  } = await client.query(`
    SELECT
      EXISTS (
        SELECT 1 FROM pg_trigger t
          JOIN pg_proc p ON p.oid = t.tgfoid
          JOIN pg_attribute a ON a.attrelid = t.tgrelid AND a.attnum = t.tgattr[0]
         WHERE t.tgrelid = to_regclass('public.account')
           AND t.tgname = 'credential_password_changed'
           AND t.tgenabled IN ('O', 'A') AND NOT t.tgisinternal
           AND t.tgtype = 17 -- AFTER UPDATE FOR EACH ROW
           AND a.attname = 'password' AND t.tgqual IS NOT NULL
           AND t.tgfoid = to_regprocedure('public.revoke_outstanding_reset_links()')
           AND NOT p.prosecdef
      ) AS password_trigger,
      EXISTS (
        SELECT 1 FROM pg_index i
          JOIN pg_attribute a ON a.attrelid = i.indrelid AND a.attnum = i.indkey[0]
         WHERE i.indrelid = to_regclass('public.verification')
           AND i.indexrelid = to_regclass('public.verification_reset_user_idx')
           AND a.attname = 'value' AND i.indpred IS NOT NULL
           AND i.indisready AND i.indisvalid
      ) AS reset_index
  `);
  return checks;
}
