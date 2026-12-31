import "server-only";

import { channel } from "node:diagnostics_channel";
import { copyFile, mkdir, readFile, rename, rm, writeFile } from "node:fs/promises";
import path from "node:path";
import { PGlite } from "@electric-sql/pglite";
import { Kysely, PGliteDialect, PostgresDialect } from "kysely";
import pg from "pg";
import { assertWorldPreviewStorage } from "../venue/world-environment";
import { localSnapshot } from "./local-snapshot";
import { createMetricFlush } from "./metric-flush";
import { createSnapshotQueue } from "./snapshot-queue";
import type { Database } from "./types";

type DatabaseGlobals = typeof globalThis & {
  kcPglitePromise?: Promise<PGlite>;
  kcDatabase?: Kysely<Database>;
  kcSnapshotQueue?: ReturnType<typeof createSnapshotQueue>;
  kcMetricFlush?: ReturnType<typeof createMetricFlush>;
};

const globals = globalThis as DatabaseGlobals;
assertWorldPreviewStorage();
const isProductionBuild = process.env.npm_lifecycle_event === "build";
const connectionString =
  process.env.DATABASE_URL ||
  process.env.POSTGRES_URL ||
  process.env.SUPABASE_DATABASE_URL ||
  undefined;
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

async function openPglite() {
  if (isProductionBuild) return new PGlite();
  const snapshot = await readSnapshot();
  return snapshot ? new PGlite({ loadDataDir: snapshot }) : new PGlite();
}

function openPostgres() {
  const configuredPoolMax = Number.parseInt(process.env.KC_DB_POOL_MAX ?? "", 10);
  const poolMax =
    Number.isSafeInteger(configuredPoolMax) && configuredPoolMax > 0
      ? configuredPoolMax
      : process.env.VERCEL
        ? 1
        : 5;
  const pool = new pg.Pool({
    connectionString,
    max: poolMax,
    connectionTimeoutMillis: 10_000,
    idleTimeoutMillis: 10_000,
    allowExitOnIdle: true,
    ssl: /supabase\.(?:co|com)/.test(connectionString ?? "")
      ? {
          ...(supabaseCaCertificate ? { ca: supabaseCaCertificate } : {}),
          rejectUnauthorized: true,
        }
      : undefined,
  });
  return new Kysely<Database>({
    dialect: new PostgresDialect({ pool }),
  });
}

const pglitePromise = connectionString
  ? undefined
  : (globals.kcPglitePromise ?? openPglite());

export const database: Kysely<Database> =
  globals.kcDatabase ??
  (connectionString
    ? openPostgres()
    : new Kysely<Database>({
        dialect: new PGliteDialect({ pglite: () => pglitePromise as Promise<PGlite> }),
      }));

type SnapshotTiming = (
  stage: "snapshot_queue" | "snapshot_export" | "snapshot_file",
  duration: number,
) => void;

const snapshotTimings = channel("kc.db.local-snapshot");

async function writeSnapshot(record?: SnapshotTiming) {
  if (isProductionBuild || !pglitePromise) return;
  const exportStart = performance.now();
  const pglite = await pglitePromise;
  const bytes = await localSnapshot(pglite);
  const elapsed = performance.now() - exportStart;
  record?.("snapshot_export", elapsed);
  if (snapshotTimings.hasSubscribers)
    snapshotTimings.publish({ ms: Math.round(elapsed) });
  const fileStart = record ? performance.now() : 0;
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
  record?.("snapshot_file", performance.now() - fileStart);
}

export function persistDatabase(record?: SnapshotTiming) {
  if (connectionString) return Promise.resolve();
  const queueStart = record ? performance.now() : 0;
  const persist = () => {
    record?.("snapshot_queue", performance.now() - queueStart);
    return writeSnapshot(record);
  };
  globals.kcSnapshotQueue ??= createSnapshotQueue();
  return globals.kcSnapshotQueue(persist);
}

// Supabase persists these counters at COMMIT. Do not block local world
// leases on one full PGlite archive export per crowd member.
export function persistLocalMetrics() {
  if (connectionString || isProductionBuild) return;
  globals.kcMetricFlush ??= createMetricFlush(
    () => persistDatabase(),
    () => console.error("Local metric snapshot failed"),
  );
  globals.kcMetricFlush();
}

export function deferPendingMetrics() {
  if (!connectionString && !isProductionBuild) globals.kcMetricFlush?.(true);
}

globals.kcPglitePromise = pglitePromise;
globals.kcDatabase = database;
