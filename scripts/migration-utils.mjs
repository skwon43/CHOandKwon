import { createHash } from "node:crypto";
import { readFile, readdir } from "node:fs/promises";
import path from "node:path";

export const createMigrationLedger = `
  CREATE TABLE IF NOT EXISTS "kc_migrations" (
    "name" text PRIMARY KEY,
    "checksum" text NOT NULL,
    "applied_at" timestamptz NOT NULL DEFAULT CURRENT_TIMESTAMP
  );
`;
export const readMigrationChecksum =
  'SELECT "checksum" FROM "kc_migrations" WHERE "name" = $1';
export const insertMigrationChecksum =
  'INSERT INTO "kc_migrations" ("name", "checksum") VALUES ($1, $2)';

export async function loadMigrations(directory) {
  const names = (await readdir(directory))
    .filter((name) => name.endsWith(".sql"))
    .sort();
  return Promise.all(
    names.map(async (name) => ({
      name,
      sql: await readFile(path.join(directory, name)),
    })),
  );
}

export function migrationChecksum(sql) {
  return createHash("sha256").update(sql).digest("hex");
}

export function verifyMigrationChecksum(name, sql, previousChecksum) {
  if (previousChecksum === migrationChecksum(sql)) return;

  const text = sql.toString("utf8");
  if (Buffer.from(text).equals(sql)) {
    const lf = text.replaceAll("\r\n", "\n");
    if (!lf.includes("\r")) {
      const crlf = lf.replaceAll("\n", "\r\n");
      // Only accept the exact opposite line ending for a homogeneous text file.
      const alternate = text === lf ? crlf : text === crlf ? lf : null;
      if (alternate !== null && previousChecksum === migrationChecksum(alternate))
        return;
    }
  }

  throw new Error(`Applied migration changed: ${name}`);
}

export async function applyPostgresMigrations(pool, migrations, onApplied) {
  const client = await pool.connect();
  let destroyClient = false;
  try {
    await client.query(createMigrationLedger);
    for (const { name, sql } of migrations) {
      const { rows } = await client.query(readMigrationChecksum, [name]);
      if (rows[0]) {
        verifyMigrationChecksum(name, sql, rows[0].checksum);
        continue;
      }

      try {
        await client.query("BEGIN");
        await client.query(sql.toString("utf8"));
        await client.query(insertMigrationChecksum, [name, migrationChecksum(sql)]);
        await client.query("COMMIT");
      } catch (error) {
        try {
          await client.query("ROLLBACK");
        } catch {
          destroyClient = true;
        }
        throw error;
      }
      onApplied(name);
    }
  } finally {
    client.release(destroyClient);
  }
}
