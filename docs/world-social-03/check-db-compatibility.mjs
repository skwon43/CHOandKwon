import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { createHash } from "node:crypto";
import { readFile, writeFile } from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { parseArgs } from "node:util";
import { PGlite } from "@electric-sql/pglite";
import { createPgConfig } from "@electric-sql/pglite/node-postgres";
import pg from "pg";
import {
  applyPostgresMigrations,
  loadMigrations,
  migrationChecksum,
  verifyMigrationChecksum,
} from "../../scripts/migration-utils.mjs";

const directory = fileURLToPath(new URL(".", import.meta.url));
const root = path.resolve(directory, "..", "..");
const migrationPath = "src/db/migrations";
const legacyLast = "0017_world_chat_messages.sql";
const addedMigrations = ["0018_world_social.sql", "0019_world_venue_reports.sql"];
const newTables = [
  "world_social_pairs",
  "world_social_preferences",
  "world_social_messages",
  "world_venue_reports",
  "world_venue_report_events",
];
const newSequences = ["world_social_messages_id_seq", "world_venue_reports_sequence_seq"];
const roles = ["anon", "authenticated"];
const { values } = parseArgs({
  options: {
    "baseline-ref": {
      type: "string",
      default: "4f2917e64b7c50ee33754f72b0a0d86fe186b19d",
    },
    "write-evidence": { type: "boolean", default: false },
  },
});

function git(args, encoding = "utf8") {
  return execFileSync("git", args, { cwd: root, encoding, windowsHide: true });
}

function refSha(ref) {
  return git(["rev-parse", "--verify", "--end-of-options", `${ref}^{commit}`]).trim();
}

function refMigrations(ref) {
  const sha = refSha(ref);
  return git(["ls-tree", "-rz", "--name-only", sha, "--", migrationPath])
    .split("\0")
    .filter(Boolean)
    .map((file) => ({
      name: path.basename(file),
      sql: git(["show", `${sha}:${file}`], "buffer"),
    }));
}

function inspectRef(ref, legacy) {
  const sha = refSha(ref);
  const files = refMigrations(sha);
  const past = files.filter(({ name }) => name <= legacyLast);
  assert.deepEqual(
    past.map(({ name }) => name),
    legacy.map(({ name }) => name),
    `Legacy filename mismatch at ${ref}`,
  );
  for (const [index, file] of past.entries()) {
    assert.deepEqual(file.sql, legacy[index].sql, `Legacy Git blob changed at ${ref}`);
  }
  return {
    ref,
    sha,
    migrationTree: git(["rev-parse", `${sha}:${migrationPath}`]).trim(),
    newest: files.at(-1).name,
    legacyFilesByteIdentical: past.length,
    candidateNumberConflicts: files
      .filter(({ name }) => name.startsWith("0018") || name.startsWith("0019"))
      .map(({ name }) => name),
  };
}

function digest(value) {
  return createHash("sha256").update(value).digest("hex");
}

function identifier(name) {
  return `"${name.replaceAll('"', '""')}"`;
}

async function apply(database, migrations) {
  const pool = new pg.Pool({ ...createPgConfig(database), max: 1, ssl: false });
  const changes = [];
  try {
    await applyPostgresMigrations(pool, migrations, (name) => changes.push(name));
    return changes;
  } finally {
    await pool.end();
  }
}

async function configureLocal(database, withRoles = false) {
  await database.exec("SET TIME ZONE 'UTC';");
  if (!withRoles) return;
  await database.exec(`
    CREATE ROLE anon;
    CREATE ROLE authenticated;
    ALTER DEFAULT PRIVILEGES IN SCHEMA public GRANT ALL ON TABLES TO anon, authenticated;
    ALTER DEFAULT PRIVILEGES IN SCHEMA public GRANT ALL ON SEQUENCES TO anon, authenticated;
  `);
}

async function legacyInventory(database) {
  const { rows: tableRows } = await database.query(`
    SELECT tablename AS name FROM pg_tables
    WHERE schemaname = 'public' AND tablename <> 'kc_migrations' ORDER BY tablename
  `);
  const { rows: sequenceRows } = await database.query(`
    SELECT sequencename AS name FROM pg_sequences
    WHERE schemaname = 'public' ORDER BY sequencename
  `);
  return {
    tables: tableRows.map(({ name }) => name),
    sequences: sequenceRows.map(({ name }) => name),
  };
}

async function legacyState(database, inventory) {
  const contents = {};
  for (const table of inventory.tables) {
    const { rows: [row] } = await database.query(`
      SELECT count(*)::integer AS count,
             coalesce(string_agg(content, chr(10) ORDER BY content COLLATE "C"), '') AS bytes
      FROM (SELECT to_jsonb(t)::text AS content FROM public.${identifier(table)} AS t) AS rows
    `);
    contents[table] = row;
  }
  const { rows: catalog } = await database.query(
    `
      WITH legacy AS (
        SELECT c.* FROM pg_class c JOIN pg_namespace n ON c.relnamespace = n.oid
        WHERE n.nspname = 'public' AND c.relname::text = ANY($1::text[])
      )
      SELECT relname AS relation, 'table' AS kind, relname AS item,
        jsonb_build_object('rls', relrowsecurity, 'forceRls', relforcerowsecurity,
          'acl', relacl::text)::text AS definition
      FROM legacy
      UNION ALL SELECT l.relname, 'column', a.attname,
        jsonb_build_object('number', a.attnum, 'type', format_type(a.atttypid, a.atttypmod),
          'required', a.attnotnull, 'default', pg_get_expr(d.adbin, d.adrelid),
          'identity', a.attidentity, 'computed', a.attgenerated)::text
      FROM legacy l JOIN pg_attribute a ON a.attrelid = l.oid
        LEFT JOIN pg_attrdef d ON d.adrelid = l.oid AND d.adnum = a.attnum
      WHERE a.attnum > 0 AND NOT a.attisdropped
      UNION ALL SELECT l.relname, 'constraint', c.conname, pg_get_constraintdef(c.oid)
      FROM legacy l JOIN pg_constraint c ON c.conrelid = l.oid
      UNION ALL SELECT l.relname, 'index', idx.relname, pg_get_indexdef(i.indexrelid)
      FROM legacy l JOIN pg_index i ON i.indrelid = l.oid
        JOIN pg_class idx ON idx.oid = i.indexrelid
      UNION ALL SELECT l.relname, 'policy', p.polname,
        jsonb_build_object('command', p.polcmd, 'roles', p.polroles::text,
          'permissive', p.polpermissive, 'using', pg_get_expr(p.polqual, p.polrelid),
          'check', pg_get_expr(p.polwithcheck, p.polrelid))::text
      FROM legacy l JOIN pg_policy p ON p.polrelid = l.oid
      ORDER BY relation, kind, item, definition
    `,
    [inventory.tables],
  );
  const sequences = {};
  for (const sequence of inventory.sequences) {
    const { rows: [state] } = await database.query(
      `SELECT last_value::text, is_called FROM public.${identifier(sequence)}`,
    );
    sequences[sequence] = state;
  }
  return { contents, catalog, sequences };
}

async function ledger(database) {
  const { rows } = await database.query(`
    SELECT name, checksum, applied_at::text AS applied_at FROM kc_migrations ORDER BY name
  `);
  return rows;
}

function assertLegacyRowsAndCatalog(before, after, stage) {
  assert.deepEqual(Object.keys(after.contents), Object.keys(before.contents));
  for (const [table, beforeRows] of Object.entries(before.contents)) {
    const afterRows = after.contents[table];
    assert.equal(afterRows.count, beforeRows.count, `${stage}: ${table} row count`);
    assert.ok(afterRows.bytes === beforeRows.bytes, `${stage}: ${table} canonical bytes`);
  }
  assert.equal(
    digest(JSON.stringify(after.catalog)),
    digest(JSON.stringify(before.catalog)),
    `${stage}: legacy catalog fingerprint`,
  );
}

async function inspectPrivateSchema(database) {
  const { rows: tables } = await database.query(
    `
      SELECT c.relname::text AS name, c.relrowsecurity AS rls,
        (SELECT count(*)::integer FROM pg_policy p WHERE p.polrelid = c.oid) AS policies,
        has_table_privilege('anon', c.oid, 'SELECT,INSERT,UPDATE,DELETE,TRUNCATE,REFERENCES,TRIGGER') AS anon,
        has_table_privilege('authenticated', c.oid, 'SELECT,INSERT,UPDATE,DELETE,TRUNCATE,REFERENCES,TRIGGER') AS member
      FROM pg_class c JOIN pg_namespace n ON n.oid = c.relnamespace
      WHERE n.nspname = 'public' AND c.relname::text = ANY($1::text[])
      ORDER BY c.relname
    `,
    [newTables],
  );
  assert.deepEqual(
    tables,
    [...newTables].sort().map((name) => ({
      name,
      rls: true,
      policies: 0,
      anon: false,
      member: false,
    })),
  );
  const { rows: sequences } = await database.query(
    `
      SELECT c.relname::text AS name,
        has_sequence_privilege('anon', c.oid, 'USAGE,SELECT,UPDATE') AS anon,
        has_sequence_privilege('authenticated', c.oid, 'USAGE,SELECT,UPDATE') AS member
      FROM pg_class c JOIN pg_namespace n ON n.oid = c.relnamespace
      WHERE n.nspname = 'public' AND c.relname::text = ANY($1::text[])
      ORDER BY c.relname
    `,
    [newSequences],
  );
  assert.deepEqual(
    sequences,
    [...newSequences].sort().map((name) => ({ name, anon: false, member: false })),
  );
  for (const role of roles) {
    for (const query of [
      "SELECT body FROM world_social_messages LIMIT 1",
      "SELECT id FROM world_venue_reports LIMIT 1",
      "SELECT nextval('world_social_messages_id_seq')",
      "SELECT nextval('world_venue_reports_sequence_seq')",
    ]) {
      await assert.rejects(
        database.transaction(async (tx) => {
          await tx.exec(`SET LOCAL ROLE ${identifier(role)}`);
          await tx.query(query);
        }),
        { code: "42501" },
      );
    }
  }
  return { tables, sequences, directSqlDenied: 8 };
}

async function seedUpgraded(database) {
  await database.exec(`
    INSERT INTO world_social_pairs (low_user_id, high_user_id, friends_since)
    VALUES ('artist-fixture', 'listener-fixture', '2026-12-05T01:00:00Z');
    INSERT INTO world_social_preferences (user_id) VALUES ('artist-fixture');
    INSERT INTO world_social_messages (
      low_user_id, high_user_id, sender_user_id, client_id, body, sent_at
    ) VALUES (
      'artist-fixture', 'listener-fixture', 'artist-fixture',
      '50000000-0000-4000-8000-000000000001', 'Private fixture 🎧', '2026-12-05T01:01:00Z'
    );
    INSERT INTO world_venue_reports (
      id, reporter_user_id, target_user_id, target_public_id, reason,
      evidence_kind, evidence_id, evidence_body, evidence_sent_at, created_at
    ) VALUES (
      '50000000-0000-4000-8000-000000000002', 'listener-fixture', 'artist-fixture',
      '10000000-0000-4000-8000-000000000001', 'other',
      'direct-message', 1, 'Private fixture 🎧', '2026-12-05T01:01:00Z', '2026-12-05T01:02:00Z'
    );
    INSERT INTO world_venue_report_events (report_id, status, actor_user_id, created_at)
    VALUES (
      '50000000-0000-4000-8000-000000000002', 'received', 'listener-fixture',
      '2026-12-05T01:02:00Z'
    );
  `);
  const { rows } = await database.query(`
    SELECT
      (SELECT share_venue FROM world_social_preferences) AS share_venue,
      (SELECT body FROM world_social_messages) AS body,
      (SELECT status FROM world_venue_reports) AS report_status,
      (SELECT status FROM world_venue_report_events) AS event_status
  `);
  assert.deepEqual(rows, [{
    share_venue: false,
    body: "Private fixture 🎧",
    report_status: "received",
    event_status: "received",
  }]);
}

const legacy = refMigrations(values["baseline-ref"]);
assert.equal(legacy.length, 17);
assert.equal(legacy.at(-1)?.name, legacyLast);
const migrations = await loadMigrations(path.join(root, migrationPath));
assert.deepEqual(migrations.map(({ name }) => name), [
  ...legacy.map(({ name }) => name),
  ...addedMigrations,
]);
for (const [index, file] of legacy.entries()) {
  verifyMigrationChecksum(file.name, migrations[index].sql, migrationChecksum(file.sql));
}
const auditedRefs = [
  values["baseline-ref"],
  "origin/main",
  "codex/world-art-03",
  "codex/world-polish-01",
  "codex/world-ui-03",
  "origin/codex/world-social-02-b",
].map((ref) => inspectRef(ref, legacy));
for (const ref of auditedRefs) {
  assert.deepEqual(ref.candidateNumberConflicts, [], `Migration prefix conflict at ${ref.ref}`);
}
const fixture = await readFile(path.join(directory, "db-compatibility-fixture.sql"), "utf8");
const source = new PGlite();
let snapshot;
let before;
let oldLedger;
let inventory;
let serverVersion;
try {
  await configureLocal(source, true);
  const { rows } = await source.query("SHOW server_version");
  serverVersion = rows[0].server_version;
  assert.deepEqual(await apply(source, legacy), legacy.map(({ name }) => name));
  await source.exec(fixture);
  inventory = await legacyInventory(source);
  before = await legacyState(source, inventory);
  oldLedger = await ledger(source);
  snapshot = await source.dumpDataDir("gzip");
} finally {
  await source.close();
}

const archiveHash = digest(Buffer.from(await snapshot.arrayBuffer()));
const upgraded = new PGlite({ loadDataDir: snapshot });
let upgradedLedger;
let privacy;
let restoredBefore;
try {
  await configureLocal(upgraded);
  restoredBefore = await legacyState(upgraded, inventory);
  assertLegacyRowsAndCatalog(before, restoredBefore, "Snapshot restore");
  for (const [name, oldSequence] of Object.entries(before.sequences)) {
    const restored = restoredBefore.sequences[name];
    assert.equal(restored.is_called, oldSequence.is_called);
    // Reopening a snapshot can replay previously reserved sequence numbers.
    assert.ok(BigInt(restored.last_value) >= BigInt(oldSequence.last_value));
  }
  assert.deepEqual(await ledger(upgraded), oldLedger);
  assert.deepEqual(await apply(upgraded, migrations), addedMigrations);
  const afterUpgrade = await legacyState(upgraded, inventory);
  assertLegacyRowsAndCatalog(restoredBefore, afterUpgrade, "Migration promotion");
  assert.deepEqual(afterUpgrade.sequences, restoredBefore.sequences);
  upgradedLedger = await ledger(upgraded);
  assert.deepEqual(upgradedLedger.slice(0, legacy.length), oldLedger);
  assert.deepEqual(
    upgradedLedger.slice(legacy.length).map(({ name, checksum }) => ({ name, checksum })),
    migrations.slice(legacy.length).map(({ name, sql }) => ({ name, checksum: migrationChecksum(sql) })),
  );
  privacy = await inspectPrivateSchema(upgraded);
  await seedUpgraded(upgraded);
  assert.deepEqual(await apply(upgraded, migrations), []);
  assert.deepEqual(await ledger(upgraded), upgradedLedger);
  const afterRerun = await legacyState(upgraded, inventory);
  assertLegacyRowsAndCatalog(restoredBefore, afterRerun, "Migration rerun");
  assert.deepEqual(afterRerun.sequences, restoredBefore.sequences);
  assert.equal(digest(Buffer.from(await snapshot.arrayBuffer())), archiveHash);
} finally {
  await upgraded.close();
}

const fresh = new PGlite();
let freshLedger;
try {
  await configureLocal(fresh, true);
  const applied = await apply(fresh, migrations);
  assert.deepEqual(applied, migrations.map(({ name }) => name));
  freshLedger = await ledger(fresh);
  await inspectPrivateSchema(fresh);
  assert.deepEqual(await apply(fresh, migrations), []);
  assert.deepEqual(await ledger(fresh), freshLedger);
} finally {
  await fresh.close();
}

const evidence = {
  status: "pass",
  engine: "isolated PGlite via pg.Pool adapter and applyPostgresMigrations",
  serverVersion,
  candidateCommit: refSha("HEAD"),
  auditedRefs,
  baseline: {
    migrationRows: oldLedger.length,
    snapshotBytes: snapshot.size,
    snapshotSha256: archiveHash,
    protectedUserData: "synthetic only",
    tables: Object.fromEntries(
      Object.entries(before.contents).map(([name, { count, bytes }]) => [
        name,
        { rows: count, canonicalBytes: Buffer.byteLength(bytes), sha256: digest(bytes) },
      ]),
    ),
    catalogEntries: before.catalog.length,
    catalogSha256: digest(JSON.stringify(before.catalog)),
    sequenceStates: {
      beforeSnapshot: before.sequences,
      afterSnapshotRestoreBeforeMigration: restoredBefore.sequences,
    },
  },
  upgraded: {
    applied: addedMigrations,
    ledgerRows: upgradedLedger.length,
    legacyRowsCatalogSequencesPreserved: true,
    legacyLedgerPreserved: true,
    newApplicationWrites: true,
    rerunApplied: [],
    privacy,
  },
  fresh: { migrationRows: freshLedger.length, rerunApplied: [] },
};
const json = JSON.stringify(evidence, null, 2) + "\n";
if (values["write-evidence"]) {
  await writeFile(path.join(directory, "db-compatibility-evidence.json"), json);
}
process.stdout.write(json);
