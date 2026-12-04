import { WORLD_PREVIEW_BRANCH } from "./world-contract";

const projectRef = /^[a-z0-9]{20}$/;
type WorldEnvironment = Readonly<Record<string, string | undefined>>;

function supabaseProjects(env: WorldEnvironment) {
  const expected = env.WORLD_PREVIEW_SUPABASE_REF;
  const production = env.WORLD_PRODUCTION_SUPABASE_REF;
  if (
    !expected ||
    !production ||
    expected === production ||
    !projectRef.test(expected) ||
    !projectRef.test(production)
  )
    return false;
  try {
    const api = new URL(env.SUPABASE_URL ?? "");
    if (api.origin !== `https://${expected}.supabase.co` || api.pathname !== "/")
      return false;
    const urls = [env.DATABASE_URL, env.POSTGRES_URL, env.SUPABASE_DATABASE_URL].filter(
      (value): value is string => Boolean(value),
    );
    return (
      urls.length > 0 &&
      urls.every((value) => {
        const database = new URL(value);
        if (database.protocol !== "postgresql:" && database.protocol !== "postgres:")
          return false;
        const direct = database.hostname === `db.${expected}.supabase.co`;
        const pooled =
          database.hostname.endsWith(".pooler.supabase.com") &&
          decodeURIComponent(database.username) === `postgres.${expected}`;
        return direct || pooled;
      })
    );
  } catch {
    return false;
  }
}

export function isWorldPreviewDeployment(env: WorldEnvironment = process.env) {
  return (
    env.VERCEL_ENV === "preview" && env.VERCEL_GIT_COMMIT_REF === WORLD_PREVIEW_BRANCH
  );
}

export function assertWorldPreviewStorage(env: WorldEnvironment = process.env) {
  if (isWorldPreviewDeployment(env) && !supabaseProjects(env)) {
    throw new Error(
      "WORLD Preview requires a confirmed, separate Supabase database and API project.",
    );
  }
  if (
    !env.VERCEL &&
    !env.VERCEL_ENV &&
    env.WORLD_LOCAL_PREVIEW === "1" &&
    externalDatabase(env)
  ) {
    throw new Error(
      "Local WORLD Preview requires its isolated local database and transport.",
    );
  }
}

function externalDatabase(env: WorldEnvironment) {
  return !!(
    env.DATABASE_URL ||
    env.POSTGRES_URL ||
    env.SUPABASE_DATABASE_URL ||
    env.SUPABASE_URL
  );
}

export function worldPreviewAccounts(env: WorldEnvironment = process.env) {
  const configured =
    env.WORLD_PREVIEW_PARTICIPANTS?.split(",")
      .map((id) => id.trim())
      .filter(Boolean) ?? [];
  const accounts = new Set(configured);
  if (
    accounts.size !== 2 ||
    ![...accounts].every((id) =>
      /^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i.test(id),
    )
  )
    return null;
  return accounts;
}

export function worldMode(
  env: WorldEnvironment = process.env,
): "local" | "preview" | null {
  if (
    !env.VERCEL &&
    !env.VERCEL_ENV &&
    env.WORLD_LOCAL_PREVIEW === "1" &&
    !externalDatabase(env)
  )
    return "local";
  if (
    !isWorldPreviewDeployment(env) ||
    env.WORLD_PREVIEW_ENABLED !== "1" ||
    !supabaseProjects(env)
  )
    return null;
  if (
    !worldPreviewAccounts(env) ||
    (env.WORLD_PREVIEW_REALTIME_JWT_SECRET?.length ?? 0) < 32 ||
    !(env.SUPABASE_PUBLISHABLE_KEY || env.SUPABASE_ANON_KEY) ||
    !(env.SUPABASE_SECRET_KEY || env.SUPABASE_SERVICE_ROLE_KEY)
  )
    return null;
  return "preview";
}
