import { createHash } from "node:crypto";
import { readFile, readdir } from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";
import pg from "pg";

const connectionString =
  process.env.DATABASE_URL ??
  process.env.POSTGRES_URL ??
  process.env.SUPABASE_DATABASE_URL;
if (!connectionString) {
  throw new Error("Set DATABASE_URL, POSTGRES_URL, or SUPABASE_DATABASE_URL.");
}

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const migrationDirectory = path.join(root, "src", "db", "migrations");
const pool = new pg.Pool({
  connectionString,
  ssl: /supabase\.(?:co|com)/.test(connectionString)
    ? { rejectUnauthorized: false }
    : undefined,
});

try {
  await pool.query(`
    CREATE TABLE IF NOT EXISTS "kc_migrations" (
      "name" text PRIMARY KEY,
      "checksum" text NOT NULL,
      "applied_at" timestamptz NOT NULL DEFAULT CURRENT_TIMESTAMP
    );
  `);
  const files = (await readdir(migrationDirectory))
    .filter((file) => file.endsWith(".sql"))
    .sort();
  for (const file of files) {
    const sql = await readFile(path.join(migrationDirectory, file), "utf8");
    const checksum = createHash("sha256").update(sql).digest("hex");
    const applied = await pool.query(
      'SELECT "checksum" FROM "kc_migrations" WHERE "name" = $1',
      [file],
    );
    const previous = applied.rows[0]?.checksum;
    if (previous && previous !== checksum) {
      throw new Error(`Applied migration changed: ${file}`);
    }
    if (previous) continue;
    await pool.query("BEGIN");
    try {
      await pool.query(sql);
      await pool.query(
        'INSERT INTO "kc_migrations" ("name", "checksum") VALUES ($1, $2)',
        [file, checksum],
      );
      await pool.query("COMMIT");
      console.log(`Applied ${file}`);
    } catch (error) {
      await pool.query("ROLLBACK");
      throw error;
    }
  }
} finally {
  await pool.end();
}
