import path from "node:path";
import { fileURLToPath } from "node:url";
import pg from "pg";
import { applyPostgresMigrations, loadMigrations } from "./migration-utils.mjs";

const connectionString =
  process.env.DATABASE_URL ??
  process.env.POSTGRES_URL ??
  process.env.SUPABASE_DATABASE_URL;
if (!connectionString) {
  throw new Error("Set DATABASE_URL, POSTGRES_URL, or SUPABASE_DATABASE_URL.");
}

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const migrationDirectory = path.join(root, "src", "db", "migrations");
const supabaseCaCertificateBase64 = process.env.SUPABASE_DB_CA_CERT_BASE64;
const supabaseCaCertificate = supabaseCaCertificateBase64
  ? Buffer.from(supabaseCaCertificateBase64, "base64").toString("utf8")
  : undefined;
if (
  supabaseCaCertificateBase64 &&
  !supabaseCaCertificate?.includes("-----BEGIN CERTIFICATE-----")
) {
  throw new Error(
    "SUPABASE_DB_CA_CERT_BASE64 must contain a base64-encoded PEM certificate.",
  );
}
const pool = new pg.Pool({
  connectionString,
  ssl: /supabase\.(?:co|com)/.test(connectionString)
    ? {
        ...(supabaseCaCertificate ? { ca: supabaseCaCertificate } : {}),
        rejectUnauthorized: true,
      }
    : undefined,
});

try {
  await applyPostgresMigrations(
    pool,
    await loadMigrations(migrationDirectory),
    (name) => {
      console.log(`Applied ${name}`);
    },
  );
} finally {
  await pool.end();
}
