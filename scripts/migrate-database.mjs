import { copyFile, mkdir, readFile, rename, rm, writeFile } from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { PGlite } from "@electric-sql/pglite";
import {
  createMigrationLedger,
  insertMigrationChecksum,
  loadMigrations,
  migrationChecksum,
  readMigrationChecksum,
  verifyMigrationChecksum,
} from "./migration-utils.mjs";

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
  await database.exec(createMigrationLedger);
  for (const { name, sql } of await loadMigrations(migrationDirectory)) {
    const { rows } = await database.query(readMigrationChecksum, [name]);
    if (rows[0]) {
      verifyMigrationChecksum(name, sql, rows[0].checksum);
      continue;
    }

    await database.transaction(async (transaction) => {
      await transaction.exec(sql.toString("utf8"));
      await transaction.query(insertMigrationChecksum, [name, migrationChecksum(sql)]);
    });
    console.log(`Applied ${name}`);
  }

  await saveSnapshot(database);
  console.log(`Database ready at ${snapshotPath}`);
} finally {
  await database.close();
}
