DO $$
BEGIN
  -- Some isolated unit tests execute application migrations without the
  -- migration runner and therefore have no ledger to protect.
  IF to_regclass('public.kc_migrations') IS NULL THEN
    RETURN;
  END IF;

  EXECUTE 'ALTER TABLE "kc_migrations" ENABLE ROW LEVEL SECURITY';
  EXECUTE 'REVOKE ALL ON TABLE "kc_migrations" FROM PUBLIC';
  IF EXISTS (SELECT FROM pg_roles WHERE rolname = 'anon') THEN
    EXECUTE 'REVOKE ALL ON TABLE "kc_migrations" FROM anon';
  END IF;
  IF EXISTS (SELECT FROM pg_roles WHERE rolname = 'authenticated') THEN
    EXECUTE 'REVOKE ALL ON TABLE "kc_migrations" FROM authenticated';
  END IF;
END;
$$;
