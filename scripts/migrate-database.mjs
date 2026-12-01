import { createHash } from "node:crypto";
import {
  copyFile,
  mkdir,
  readFile,
  readdir,
  rename,
  rm,
  writeFile,
} from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { PGlite } from "@electric-sql/pglite";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const migrationDirectory = path.join(root, "src", "db", "migrations");
const snapshotPath = path.resolve(
  root,
  process.env.KC_DATABASE_FILE ?? ".data/kc-postgres.tar.gz",
);

async function readSnapshot() {
  for (const candidate of [snapshotPath, `${snapshotPath}.bak`]) {
    try {
      return new Blob([await readFile(candidate)]);
    } catch (error) {
      if (error.code !== "ENOENT") throw error;
    }
  }
  return null;
}

async function saveSnapshot(database) {
  const dump = await database.dumpDataDir("gzip");
  await mkdir(path.dirname(snapshotPath), { recursive: true });
  const temporary = `${snapshotPath}.tmp`;
  const backup = `${snapshotPath}.bak`;
  await writeFile(temporary, Buffer.from(await dump.arrayBuffer()));
  try {
    await copyFile(snapshotPath, backup);
  } catch (error) {
    if (error.code !== "ENOENT") throw error;
  }
  await rm(snapshotPath, { force: true });
  await rename(temporary, snapshotPath);
  await rm(backup, { force: true });
}

const snapshot = await readSnapshot();
const database = snapshot ? new PGlite({ loadDataDir: snapshot }) : new PGlite();

try {
  await database.exec(`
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
    const applied = await database.query(
      'SELECT "checksum" FROM "kc_migrations" WHERE "name" = $1',
      [file],
    );
    const previous = applied.rows[0]?.checksum;
    if (previous && previous !== checksum) {
      throw new Error(`Applied migration changed: ${file}`);
    }
    if (previous) continue;

    await database.transaction(async (transaction) => {
      await transaction.exec(sql);
      await transaction.query(
        'INSERT INTO "kc_migrations" ("name", "checksum") VALUES ($1, $2)',
        [file, checksum],
      );
    });
    console.log(`Applied ${file}`);
  }

  await saveSnapshot(database);
  console.log(`Database ready at ${snapshotPath}`);
} finally {
  await database.close();
}
