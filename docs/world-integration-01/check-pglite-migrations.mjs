import assert from "node:assert/strict";
import { execFile } from "node:child_process";
import { createHash } from "node:crypto";
import { mkdir, mkdtemp, readFile, writeFile } from "node:fs/promises";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { parseArgs, promisify } from "node:util";
import { PGlite } from "@electric-sql/pglite";
import { loadMigrations, verifyMigrationChecksum } from "../../scripts/migration-utils.mjs";

const { values } = parseArgs({
  options: { "legacy-snapshot": { type: "string" }, output: { type: "string" } },
});
assert.ok(values["legacy-snapshot"] && values.output, "Pass --legacy-snapshot and --output.");
const workspace = resolve(dirname(fileURLToPath(import.meta.url)), "../..");
const output = resolve(values.output);
const source = resolve(values["legacy-snapshot"]);
const report = { status: "FAIL", engine: "PGlite local snapshot", source: { file: source } };
const run = promisify(execFile);
const sha256 = (data) => createHash("sha256").update(data).digest("hex");
const migrations = await loadMigrations(join(workspace, "src/db/migrations"));
const additions = [
  "0018_world_social.sql",
  "0019_world_venue_reports.sql",
  "0020_secure_migration_ledger.sql",
];
const expectedFiles = migrations.map(({ name }) => name);
const expectedLegacy = expectedFiles.slice(0, 17);
assert.deepEqual(expectedFiles.slice(17), additions);

const privateTables = [
  "kc_migrations",
  "world_social_messages",
  "world_social_pairs",
  "world_social_preferences",
  "world_venue_report_events",
  "world_venue_reports",
];
const privateSequences = ["world_social_messages_id_seq", "world_venue_reports_sequence_seq"];

async function withSnapshot(bytes, action) {
  const database = bytes ? new PGlite({ loadDataDir: new Blob([bytes]) }) : new PGlite();
  try {
    return await action(database);
  } finally {
    await database.close();
  }
}

async function prepareAclFixture(bytes, path) {
  await withSnapshot(bytes, async (db) => {
    await db.exec(`
      DO $$ BEGIN
        IF NOT EXISTS (SELECT FROM pg_roles WHERE rolname = 'anon') THEN
          CREATE ROLE anon NOLOGIN;
        END IF;
        IF NOT EXISTS (SELECT FROM pg_roles WHERE rolname = 'authenticated') THEN
          CREATE ROLE authenticated NOLOGIN;
        END IF;
      END $$;
      ALTER DEFAULT PRIVILEGES IN SCHEMA public
        GRANT ALL ON TABLES TO anon, authenticated, PUBLIC;
      ALTER DEFAULT PRIVILEGES IN SCHEMA public
        GRANT ALL ON SEQUENCES TO anon, authenticated, PUBLIC;
    `);
    if (bytes) {
      await db.exec('GRANT ALL ON TABLE "kc_migrations" TO anon, authenticated, PUBLIC');
    }
    const dump = await db.dumpDataDir("gzip");
    await writeFile(path, Buffer.from(await dump.arrayBuffer()));
  });
}

async function migrate(path, expected) {
  const { stdout } = await run(process.execPath, [join(workspace, "scripts/migrate-database.mjs")], {
    cwd: workspace,
    env: { ...process.env, KC_DATABASE_FILE: path },
  });
  const applied = Array.from(stdout.matchAll(/^Applied (.+)$/gm), ([, file]) => file.trim());
  assert.deepEqual(applied, expected);
  return applied;
}

async function readLedger(db) {
  const { rows } = await db.query(`
    SELECT name, checksum, applied_at::text FROM kc_migrations ORDER BY name
  `);
  for (const row of rows) {
    const file = migrations.find(({ name }) => name === row.name);
    assert.ok(file, "The applied ledger contains an unknown migration");
    verifyMigrationChecksum(file.name, file.sql, row.checksum);
  }
  return rows;
}

async function readContents(db, tableNames) {
  const tables = tableNames ?? (await db.query(`
    SELECT tablename FROM pg_tables
    WHERE schemaname = 'public' AND tablename <> 'kc_migrations'
    ORDER BY tablename
  `)).rows.map(({ tablename }) => tablename);
  const entries = [];
  for (const table of tables) {
    const identifier = '"' + table.replaceAll('"', '""') + '"';
    const { rows: [digest] } = await db.query(`
      SELECT count(*)::int AS rows,
        coalesce(jsonb_agg(to_jsonb(data) ORDER BY to_jsonb(data)::text COLLATE "C"), '[]')::text AS data
      FROM public.${identifier} AS data
    `);
    entries.push([table, { rows: digest.rows, sha256: sha256(digest.data) }]);
  }
  return Object.fromEntries(entries);
}

async function security(db) {
  const { rows } = await db.query(`
    SELECT relname AS name, relkind = 'S' AS sequence, relrowsecurity AS rls,
      EXISTS (SELECT FROM aclexplode(relacl) WHERE grantee = 0) AS public_access,
      CASE WHEN relkind = 'S'
        THEN has_sequence_privilege('anon', c.oid, 'USAGE,SELECT,UPDATE')
        ELSE has_table_privilege('anon', c.oid, 'SELECT,INSERT,UPDATE,DELETE,TRUNCATE,REFERENCES,TRIGGER')
      END AS anon_access,
      CASE WHEN relkind = 'S'
        THEN has_sequence_privilege('authenticated', c.oid, 'USAGE,SELECT,UPDATE')
        ELSE has_table_privilege('authenticated', c.oid, 'SELECT,INSERT,UPDATE,DELETE,TRUNCATE,REFERENCES,TRIGGER')
      END AS authenticated_access
    FROM pg_class c JOIN pg_namespace n ON n.oid = c.relnamespace
    WHERE n.nspname = 'public' AND c.relname = ANY($1::text[])
    ORDER BY relname
  `, [[...privateTables, ...privateSequences]]);
  assert.deepEqual(rows.filter(({ sequence }) => !sequence).map(({ name }) => name), privateTables);
  assert.deepEqual(rows.filter(({ sequence }) => sequence).map(({ name }) => name), privateSequences);
  for (const row of rows) {
    assert.equal(row.rls, !row.sequence, row.name);
    assert.equal(row.public_access, false, row.name);
    assert.equal(row.anon_access, false, row.name);
    assert.equal(row.authenticated_access, false, row.name);
  }
  return rows;
}

async function inspect(path, tables) {
  return withSnapshot(await readFile(path), async (db) => ({
    ledger: await readLedger(db),
    contents: await readContents(db, tables),
    security: await security(db),
  }));
}

await mkdir(output, { recursive: true });
try {
  const temporary = await mkdtemp(join(output, "pglite-"));
  const legacyPath = join(temporary, "upgrade.tar.gz");
  const freshPath = join(temporary, "fresh.tar.gz");
  const bytes = await readFile(source);
  report.source.sha256 = sha256(bytes);
  report.source.bytes = bytes.length;
  const before = await withSnapshot(bytes, async (db) => ({
    ledger: await readLedger(db),
    contents: await readContents(db),
  }));
  assert.deepEqual(before.ledger.map(({ name }) => name), expectedLegacy);
  for (const table of ["user", "session", "profiles", "tracks", "world_preview_rooms", "world_chat_messages"]) {
    assert.ok(before.contents[table]?.rows, "Expected populated legacy table: " + table);
  }

  await prepareAclFixture(null, freshPath);
  const freshApplied = await migrate(freshPath, expectedFiles);
  const fresh = await inspect(freshPath);
  assert.deepEqual(fresh.ledger.map(({ name }) => name), expectedFiles);
  const freshSecondRun = await migrate(freshPath, []);
  assert.deepEqual(await inspect(freshPath), fresh);
  report.fresh = { applied: freshApplied, secondRunApplied: freshSecondRun, ...fresh };

  await prepareAclFixture(bytes, legacyPath);
  const upgradeApplied = await migrate(legacyPath, additions);
  const upgraded = await inspect(legacyPath, Object.keys(before.contents));
  assert.deepEqual(upgraded.ledger.map(({ name }) => name), expectedFiles);
  assert.deepEqual(upgraded.ledger.slice(0, 17), before.ledger);
  assert.deepEqual(upgraded.contents, before.contents);
  const upgradeSecondRun = await migrate(legacyPath, []);
  assert.deepEqual(await inspect(legacyPath, Object.keys(before.contents)), upgraded);
  report.upgrade = {
    applied: upgradeApplied,
    secondRunApplied: upgradeSecondRun,
    unchangedLegacyMigrations: before.ledger.length,
    unchangedLegacyTables: Object.keys(before.contents).length,
    ...upgraded,
  };
  report.status = "PASS";
} catch (error) {
  report.error = error.message;
  throw error;
} finally {
  await writeFile(join(output, "pglite-migrations.json"), JSON.stringify(report, null, 2) + "\n");
}
