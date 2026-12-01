import "server-only";

import { copyFile, mkdir, readFile, rename, rm, writeFile } from "node:fs/promises";
import path from "node:path";
import { PGlite } from "@electric-sql/pglite";
import { Kysely, PGliteDialect } from "kysely";
import type { Database } from "./types";

type DatabaseGlobals = typeof globalThis & {
  kcPglitePromise?: Promise<PGlite>;
  kcDatabase?: Kysely<Database>;
  kcPersistChain?: Promise<void>;
};

const globals = globalThis as DatabaseGlobals;
const isProductionBuild = process.env.npm_lifecycle_event === "build";
const snapshotPath = path.resolve(
  /* turbopackIgnore: true */
  process.cwd(),
  process.env.KC_DATABASE_FILE ?? ".data/kc-postgres.tar.gz",
);

async function readSnapshot() {
  for (const candidate of [snapshotPath, `${snapshotPath}.bak`]) {
    try {
      return new Blob([await readFile(/* turbopackIgnore: true */ candidate)]);
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code !== "ENOENT") throw error;
    }
  }
  return null;
}

async function openDatabase() {
  if (isProductionBuild) return new PGlite();
  const snapshot = await readSnapshot();
  return snapshot ? new PGlite({ loadDataDir: snapshot }) : new PGlite();
}

const pglitePromise = globals.kcPglitePromise ?? openDatabase();

export const database =
  globals.kcDatabase ??
  new Kysely<Database>({
    dialect: new PGliteDialect({ pglite: () => pglitePromise }),
  });

async function writeSnapshot() {
  if (isProductionBuild) return;
  const pglite = await pglitePromise;
  const dump = await pglite.dumpDataDir("gzip");
  const bytes = Buffer.from(await dump.arrayBuffer());
  await mkdir(path.dirname(snapshotPath), { recursive: true });
  const temporary = `${snapshotPath}.tmp`;
  const backup = `${snapshotPath}.bak`;
  await writeFile(temporary, bytes);
  try {
    await copyFile(snapshotPath, backup);
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code !== "ENOENT") throw error;
  }
  await rm(snapshotPath, { force: true });
  await rename(temporary, snapshotPath);
  await rm(backup, { force: true });
}

export function persistDatabase() {
  const previous = globals.kcPersistChain ?? Promise.resolve();
  const current = previous.then(writeSnapshot, writeSnapshot);
  globals.kcPersistChain = current;
  return current;
}

globals.kcPglitePromise = pglitePromise;
globals.kcDatabase = database;
