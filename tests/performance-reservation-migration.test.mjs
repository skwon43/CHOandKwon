import { randomUUID } from "node:crypto";
import { PGlite } from "@electric-sql/pglite";
import { createPgConfig } from "@electric-sql/pglite/node-postgres";
import pg from "pg";
import { expect, test } from "vitest";
import {
  applyPostgresMigrations,
  loadMigrations,
} from "../scripts/migration-utils.mjs";

const reservationMigration = "0014_service03_performance_reservations.sql";
const originalTables = [
  "showcase_editions",
  "performance_slots",
  "performances",
  "tracks",
];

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

async function rows(database, query, params = []) {
  return (await database.query(query, params)).rows;
}

function originalData(database) {
  return Promise.all(
    originalTables.map((table) => rows(database, `SELECT * FROM ${table} ORDER BY id`)),
  );
}

function ledger(database) {
  return rows(
    database,
    "SELECT name, checksum, applied_at FROM kc_migrations ORDER BY name",
  );
}

const editionId = "e4800000-0000-4000-8000-000000000001";
const otherEditionId = "e4800000-0000-4000-8000-000000000002";
const slotId = "f4800000-0000-4000-8000-000000000001";
const otherSlotId = "f4800000-0000-4000-8000-000000000002";

async function seedBaseline(database) {
  await database.exec(`
    INSERT INTO "user" (id, name, email)
    SELECT 'artist-' || number, 'Fixture artist ' || number, 'artist-' || number || '@example.test'
    FROM generate_series(1, 4) AS number;

    INSERT INTO tracks (id, public_id, user_id, title, original_filename, storage_key,
      mime_type, file_size, duration_seconds, content_type, rights_confirmed, active)
    SELECT 'track-' || number, ('b4800000-0000-4000-8000-00000000000' || number)::uuid,
      'artist-' || number, 'Fixture song ' || number, 'fixture.wav', 'fixture-' || number || '.wav',
      'audio/wav', 1024, 60, 'human', true, true
    FROM generate_series(1, 4) AS number;

    INSERT INTO performances (id, public_id, showcase_id, track_id, artist_user_id, position,
      starts_at, ends_at, status)
    SELECT 'performance-' || number, ('c4800000-0000-4000-8000-00000000000' || number)::uuid,
      'community', 'track-' || number, 'artist-' || number, number,
      TIMESTAMPTZ '2031-06-01 12:00:00+00' + (number - 1) * INTERVAL '1 minute',
      TIMESTAMPTZ '2031-06-01 12:00:00+00' + number * INTERVAL '1 minute',
      (ARRAY['completed', 'cancelled', 'live', 'scheduled'])[number]
    FROM generate_series(1, 4) AS number;

    INSERT INTO showcase_editions (id, showcase_id, title, starts_at, ends_at, time_zone, status, published_at)
    VALUES
      ('${editionId}', 'community', 'Published fixture', '2031-06-01T12:00:00Z',
        '2031-06-01T12:10:00Z', 'UTC', 'published', '2031-05-31T00:00:00Z'),
      ('${otherEditionId}', 'community', 'Draft fixture', '2031-06-02T12:00:00Z',
        '2031-06-02T12:10:00Z', 'UTC', 'draft', NULL);

    INSERT INTO performance_slots (id, edition_id, starts_at, ends_at)
    VALUES
      ('${slotId}', '${editionId}', '2031-06-01T12:00:00Z', '2031-06-01T12:05:00Z'),
      ('${otherSlotId}', '${otherEditionId}', '2031-06-02T12:00:00Z', '2031-06-02T12:05:00Z');
  `);
}

test("0014 upgrades and restarts a populated 0013 snapshot without backfilling reservations", async () => {
  const migrations = (await loadMigrations("src/db/migrations")).filter(
    ({ name }) => name <= reservationMigration,
  );
  const baseline = migrations.filter(({ name }) => name !== reservationMigration);
  expect(baseline).toHaveLength(13);
  const source = new PGlite();
  let snapshot;
  let dataBefore;
  let ledgerBefore;
  try {
    expect(await apply(source, baseline)).toEqual(baseline.map(({ name }) => name));
    await seedBaseline(source);
    dataBefore = await originalData(source);
    expect(dataBefore.map((tableRows) => tableRows.length)).toEqual([2, 2, 4, 4]);
    ledgerBefore = await ledger(source);
    snapshot = await source.dumpDataDir("gzip");
  } finally {
    await source.close();
  }

  const upgraded = new PGlite({ loadDataDir: snapshot });
  let upgradedSnapshot;
  let ledgerAfter;
  try {
    expect(await apply(upgraded, migrations)).toEqual([reservationMigration]);
    expect(await originalData(upgraded)).toEqual(dataBefore);
    expect(
      await rows(upgraded, "SELECT public_id FROM performance_reservations"),
    ).toEqual([]);
    ledgerAfter = await ledger(upgraded);
    expect(ledgerAfter).toHaveLength(14);
    expect(ledgerAfter.slice(0, 13)).toEqual(ledgerBefore);
    upgradedSnapshot = await upgraded.dumpDataDir("gzip");
  } finally {
    await upgraded.close();
  }

  const restarted = new PGlite({ loadDataDir: upgradedSnapshot });
  try {
    expect(await apply(restarted, migrations)).toEqual([]);
    expect(await ledger(restarted)).toEqual(ledgerAfter);
    expect(await originalData(restarted)).toEqual(dataBefore);
  } finally {
    await restarted.close();
  }
}, 25_000);

function insertReservation(
  database,
  {
    artistNumber = 1,
    edition = editionId,
    slot = slotId,
    performanceNumber = artistNumber,
    requestId = randomUUID(),
    status = "confirmed",
  } = {},
) {
  return database.query(
    `
    INSERT INTO performance_reservations
      (id, public_id, edition_id, slot_id, user_id, track_id, performance_id, status,
       reserved_at, starts_at, ends_at, cancelled_at, request_id, request_hash, policy_version)
    SELECT $1::uuid, $2::uuid, $3::uuid, $4::uuid, 'artist-' || $5::int, 'track-' || $5::int,
      'performance-' || $6::int, $7::text, '2031-05-31T00:00:00Z',
      '2031-06-01T12:00:00Z', '2031-06-01T12:01:00Z',
      CASE WHEN $7::text = 'cancelled' THEN TIMESTAMPTZ '2031-05-31T12:00:00Z' END,
      $8::uuid, repeat('0', 64), 'free-first-come-v1'
  `,
    [
      randomUUID(),
      randomUUID(),
      edition,
      slot,
      artistNumber,
      performanceNumber,
      status,
      requestId,
    ],
  );
}

test("fresh and rerun apply reservation constraints, revoke client grants and detach deleted tracks", async () => {
  const database = new PGlite();
  try {
    await database.exec(`
      CREATE ROLE anon;
      CREATE ROLE authenticated;
      CREATE ROLE fixture_public_probe;
      ALTER DEFAULT PRIVILEGES GRANT SELECT, INSERT, UPDATE, DELETE ON TABLES TO anon, authenticated;
    `);
    const migrations = (await loadMigrations("src/db/migrations")).filter(
      ({ name }) => name <= reservationMigration,
    );
    expect(await apply(database, migrations)).toEqual(
      migrations.map(({ name }) => name),
    );
    const applied = await ledger(database);
    expect(applied).toHaveLength(14);
    expect(await apply(database, migrations)).toEqual([]);
    expect(await ledger(database)).toEqual(applied);
    expect(
      await rows(
        database,
        `
      SELECT relrowsecurity AS rls
      FROM pg_class WHERE oid = 'public.performance_reservations'::regclass
    `,
      ),
    ).toEqual([{ rls: true }]);
    expect(
      await rows(
        database,
        `
      SELECT role, permission
      FROM (VALUES ('anon'), ('authenticated'), ('fixture_public_probe')) AS roles(role)
      CROSS JOIN (VALUES ('SELECT'), ('INSERT'), ('UPDATE'), ('DELETE')) AS permissions(permission)
      WHERE has_table_privilege(role, 'public.performance_reservations', permission)
    `,
      ),
    ).toEqual([]);

    await seedBaseline(database);
    const requestId = randomUUID();
    await insertReservation(database, { requestId });
    await expect(
      insertReservation(database, { artistNumber: 2 }),
    ).rejects.toMatchObject({
      code: "23505",
      constraint: "performance_reservations_confirmed_slot_idx",
    });
    await expect(
      insertReservation(database, {
        status: "cancelled",
        performanceNumber: 2,
        requestId,
      }),
    ).rejects.toMatchObject({
      code: "23505",
      constraint: "performance_reservations_user_id_request_id_key",
    });
    await expect(
      insertReservation(database, {
        artistNumber: 2,
        performanceNumber: 1,
        status: "cancelled",
      }),
    ).rejects.toMatchObject({
      code: "23505",
      constraint: "performance_reservations_performance_id_key",
    });
    await expect(
      insertReservation(database, {
        artistNumber: 2,
        edition: otherEditionId,
        status: "cancelled",
      }),
    ).rejects.toMatchObject({ code: "23503" });

    const previous = await rows(database, "SELECT * FROM performance_reservations");
    await database.exec("DELETE FROM tracks WHERE id = 'track-1'");
    expect(await rows(database, "SELECT * FROM performance_reservations")).toEqual([
      { ...previous[0], track_id: null },
    ]);
    expect(
      await rows(
        database,
        "SELECT id, track_id FROM performances WHERE id = 'performance-1'",
      ),
    ).toEqual([{ id: "performance-1", track_id: null }]);
  } finally {
    await database.close();
  }
}, 20_000);
