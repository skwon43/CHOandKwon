import { PGlite } from "@electric-sql/pglite";
import { createPgConfig } from "@electric-sql/pglite/node-postgres";
import pg from "pg";
import { expect, test } from "vitest";
import {
  applyPostgresMigrations,
  loadMigrations,
} from "../scripts/migration-utils.mjs";

const historyMigration = "0012_service03_performance_history.sql";

async function migrationsThroughHistory() {
  return (await loadMigrations("src/db/migrations")).filter(
    ({ name }) => name <= historyMigration,
  );
}

async function apply(database, migrations) {
  const pool = new pg.Pool({ ...createPgConfig(database), max: 1, ssl: false });
  const applied = [];
  try {
    await applyPostgresMigrations(pool, migrations, (name) => applied.push(name));
    return applied;
  } finally {
    await pool.end();
  }
}

async function trackForeignKey(database) {
  const { rows } = await database.query(`
    SELECT column_info.is_nullable, constraint_info.delete_rule
    FROM information_schema.columns AS column_info
    CROSS JOIN information_schema.referential_constraints AS constraint_info
    WHERE column_info.table_schema = 'public'
      AND column_info.table_name = 'performances' AND column_info.column_name = 'track_id'
      AND constraint_info.constraint_schema = 'public'
      AND constraint_info.constraint_name = 'performances_track_id_fkey';
  `);
  return rows;
}

async function ledger(database) {
  const { rows } = await database.query(
    "SELECT name, checksum, applied_at FROM kc_migrations ORDER BY name",
  );
  return rows;
}

async function performances(database) {
  const { rows } = await database.query("SELECT * FROM performances ORDER BY position");
  return rows;
}

async function seedBaseline(database) {
  await database.exec(`
    INSERT INTO "user" (id, name, email)
    SELECT 'artist-' || number, 'Fixture artist ' || number, 'artist-' || number || '@example.test'
    FROM generate_series(1, 4) AS number;

    INSERT INTO tracks (id, public_id, user_id, title, original_filename, storage_key,
      mime_type, file_size, duration_seconds, content_type, rights_confirmed, active)
    SELECT 'track-' || number, ('b4800000-0000-4000-8000-00000000000' || number)::uuid,
      'artist-' || number, 'Fixture song ' || number, 'private.wav', 'private-' || number || '.wav',
      'audio/wav', 1024, 60, 'human', true, true
    FROM generate_series(1, 4) AS number;

    INSERT INTO performances (id, public_id, showcase_id, track_id, artist_user_id, position,
      starts_at, ends_at, status, created_at, updated_at)
    SELECT 'performance-' || number, ('c4800000-0000-4000-8000-00000000000' || number)::uuid,
      'community', 'track-' || number, 'artist-' || number, number,
      TIMESTAMPTZ '2026-01-01 12:00:00+00' + (number - 1) * INTERVAL '1 minute',
      TIMESTAMPTZ '2026-01-01 12:00:00+00' + number * INTERVAL '1 minute',
      (ARRAY['completed', 'cancelled', 'live', 'scheduled'])[number],
      TIMESTAMPTZ '2026-01-01 11:00:00+00', TIMESTAMPTZ '2026-01-01 12:00:00+00'
    FROM generate_series(1, 4) AS number;
  `);
}

test("0012 preserves every existing performance field on upgrade and detaches deleted tracks", async () => {
  const migrations = await migrationsThroughHistory();
  const baseline = migrations.filter(({ name }) => name < historyMigration);
  expect(baseline).toHaveLength(11);
  const source = new PGlite();
  let snapshot;
  let previousRows;
  let previousLedger;
  try {
    expect(await apply(source, baseline)).toEqual(baseline.map(({ name }) => name));
    expect(await trackForeignKey(source)).toEqual([
      { is_nullable: "NO", delete_rule: "CASCADE" },
    ]);
    await seedBaseline(source);
    previousRows = await performances(source);
    previousLedger = await ledger(source);
    expect(previousRows.map(({ status }) => status)).toEqual([
      "completed",
      "cancelled",
      "live",
      "scheduled",
    ]);
    snapshot = await source.dumpDataDir("gzip");
  } finally {
    await source.close();
  }

  const upgraded = new PGlite({ loadDataDir: snapshot });
  let restartedSnapshot;
  let upgradedLedger;
  const afterDelete = previousRows.map((row) =>
    row.position <= 2 ? { ...row, track_id: null } : row,
  );
  try {
    expect(await apply(upgraded, migrations)).toEqual([historyMigration]);
    expect(await performances(upgraded)).toEqual(previousRows);
    expect(await trackForeignKey(upgraded)).toEqual([
      { is_nullable: "YES", delete_rule: "SET NULL" },
    ]);
    upgradedLedger = await ledger(upgraded);
    expect(upgradedLedger.slice(0, 11)).toEqual(previousLedger);
    expect(upgradedLedger).toHaveLength(12);
    expect(upgradedLedger[11].name).toBe(historyMigration);

    await upgraded.exec("DELETE FROM tracks WHERE id IN ('track-1', 'track-2')");
    expect(await performances(upgraded)).toEqual(afterDelete);
    expect(
      (await upgraded.query("SELECT COUNT(*)::int AS count FROM tracks")).rows,
    ).toEqual([{ count: 2 }]);
    restartedSnapshot = await upgraded.dumpDataDir("gzip");
  } finally {
    await upgraded.close();
  }

  const restarted = new PGlite({ loadDataDir: restartedSnapshot });
  try {
    expect(await apply(restarted, migrations)).toEqual([]);
    expect(await ledger(restarted)).toEqual(upgradedLedger);
    expect(await performances(restarted)).toEqual(afterDelete);
  } finally {
    await restarted.close();
  }
}, 25_000);

test("fresh 0001–0012 migration and rerun both use the retained-performance foreign key", async () => {
  const migrations = await migrationsThroughHistory();
  const database = new PGlite();
  try {
    expect(await apply(database, migrations)).toEqual(
      migrations.map(({ name }) => name),
    );
    expect(await trackForeignKey(database)).toEqual([
      { is_nullable: "YES", delete_rule: "SET NULL" },
    ]);
    const original = await ledger(database);
    expect(original).toHaveLength(12);
    expect(await apply(database, migrations)).toEqual([]);
    expect(await ledger(database)).toEqual(original);
  } finally {
    await database.close();
  }
}, 15_000);
