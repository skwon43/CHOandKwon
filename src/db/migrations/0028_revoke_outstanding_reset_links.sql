-- Better Auth 1.7 stores an account's user ID in the value of each reset
-- verification. Consume the remaining links in the password write transaction.
CREATE INDEX "verification_reset_user_idx" ON public."verification" ("value")
  WHERE "identifier" LIKE 'reset-password:%';

CREATE FUNCTION public."revoke_outstanding_reset_links"() RETURNS trigger
LANGUAGE plpgsql SECURITY INVOKER SET search_path = '' AS $reset_links$
BEGIN
  DELETE FROM public."verification"
  WHERE "value" = NEW."userId"
    AND "identifier" LIKE 'reset-password:%';
  RETURN NULL;
END;
$reset_links$;

CREATE TRIGGER "credential_password_changed"
AFTER UPDATE OF "password" ON public."account"
FOR EACH ROW
WHEN (NEW."providerId" = 'credential' AND NEW."password" IS DISTINCT FROM OLD."password")
EXECUTE FUNCTION public."revoke_outstanding_reset_links"();
