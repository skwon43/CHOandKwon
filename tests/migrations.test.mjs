import { PGlite } from "@electric-sql/pglite";
import { createPgConfig } from "@electric-sql/pglite/node-postgres";
import pg from "pg";
import { describe, expect, test, vi } from "vitest";
import { resetLinkReadiness } from "../scripts/check-reset-links.mjs";
import {
  applyPostgresMigrations,
  loadMigrations,
  migrationChecksum,
  verifyMigrationChecksum,
} from "../scripts/migration-utils.mjs";

const name = "0001_probe.sql";
const lf = Buffer.from("CREATE TABLE migration_probe (id integer);\nSELECT 1;\n");
const crlf = Buffer.from(lf.toString("utf8").replaceAll("\n", "\r\n"));

describe("migration checksum compatibility", () => {
  test("accepts an exact checksum or the opposite line ending", () => {
    expect(migrationChecksum(crlf)).not.toBe(migrationChecksum(lf));
    verifyMigrationChecksum(name, lf, migrationChecksum(lf));
    verifyMigrationChecksum(name, crlf, migrationChecksum(crlf));
    verifyMigrationChecksum(name, lf, migrationChecksum(crlf));
    verifyMigrationChecksum(name, crlf, migrationChecksum(lf));
  });

  test.each([
    ["modified SQL", "CREATE TABLE migration_probe (id text);\nSELECT 1;\n"],
    ["spacing", "CREATE TABLE migration_probe (id integer); \nSELECT 1;\n"],
    ["missing final newline", "CREATE TABLE migration_probe (id integer);\nSELECT 1;"],
    ["mixed line endings", "CREATE TABLE migration_probe (id integer);\nSELECT 1;\r\n"],
    ["bare CR line endings", "CREATE TABLE migration_probe (id integer);\rSELECT 1;\r"],
  ])("rejects %s as an alternate representation", (_label, changed) => {
    expect(() =>
      verifyMigrationChecksum(name, Buffer.from(changed), migrationChecksum(lf)),
    ).toThrow(`Applied migration changed: ${name}`);
  });
});

test("0028 retires only the changed credential's reset links at commit", async () => {
  const target = "0028_revoke_outstanding_reset_links.sql";
  const migrations = (await loadMigrations("src/db/migrations")).filter(
    ({ name }) => name <= target,
  );
  expect(migrations.at(-1)?.name).toBe(target);
  const database = new PGlite();
  const pool = new pg.Pool({ ...createPgConfig(database), max: 1, ssl: false });
  const remaining = async () =>
    (await database.query("SELECT id FROM verification ORDER BY id")).rows.map(
      ({ id }) => id,
    );
  const change = `UPDATE account SET password = gen_random_uuid()::text WHERE id = 'login-a'`;
  try {
    await applyPostgresMigrations(pool, migrations.slice(0, -1), () => {});
    await database.exec(`
      INSERT INTO "user" (id, name, email) VALUES
        ('a', 'Artist', 'artist@example.test'), ('b', 'Guest', 'guest@example.test');
      INSERT INTO account (id, "accountId", "providerId", "userId") VALUES
        ('login-a', 'a', 'credential', 'a'), ('other-a', 'a', 'other', 'a'),
        ('login-b', 'b', 'credential', 'b');
      INSERT INTO verification (id, identifier, value, "expiresAt") VALUES
        ('a1', 'reset-password:one', 'a', now() + interval '30 minutes'),
        ('a2', 'reset-password:two', 'a', now() + interval '30 minutes'),
        ('b1', 'reset-password:three', 'b', now() + interval '30 minutes'),
        ('other', 'other:one', 'a', now() + interval '30 minutes');
    `);
    expect(await resetLinkReadiness(database)).toEqual({
      password_trigger: false,
      reset_index: false,
    });
    const applied = [];
    for (let run = 0; run < 2; run++)
      await applyPostgresMigrations(pool, migrations, (file) => applied.push(file));
    expect(applied).toEqual([target]);
    expect(await resetLinkReadiness(database)).toEqual({
      password_trigger: true,
      reset_index: true,
    });
    const all = ["a1", "a2", "b1", "other"];
    expect(await remaining()).toEqual(all);
    await database.exec(`
      UPDATE account SET password = password WHERE id = 'login-a';
      UPDATE account SET password = gen_random_uuid()::text WHERE id = 'other-a';
    `);
    expect(await remaining()).toEqual(all);
    await database.exec(`BEGIN; ${change}; ROLLBACK;`);
    expect(await remaining()).toEqual(all);
    await database.exec(change);
    expect(await remaining()).toEqual(["b1", "other"]);
    await database.exec(
      "ALTER TABLE account DISABLE TRIGGER credential_password_changed",
    );
    expect(await resetLinkReadiness(database)).toEqual({
      password_trigger: false,
      reset_index: true,
    });
  } finally {
    await pool.end();
    await database.close();
  }
});

test("0017 adds private chat storage to a populated 0016 snapshot", async () => {
  const chatMigration = "0017_world_chat_messages.sql";
  const migrations = (await loadMigrations("src/db/migrations")).filter(
    ({ name }) => name <= chatMigration,
  );
  expect(migrations.at(-1)?.name).toBe(chatMigration);
  const baseline = migrations.slice(0, -1);
  const apply = async (database, files) => {
    const pool = new pg.Pool({ ...createPgConfig(database), max: 1, ssl: false });
    const applied = [];
    try {
      await applyPostgresMigrations(pool, files, (name) => applied.push(name));
      return applied;
    } finally {
      await pool.end();
    }
  };
  const readLegacy = async (database) =>
    (
      await database.query(`
        SELECT
          (SELECT to_jsonb(u) FROM "user" u WHERE id = 'legacy-listener') AS account,
          (SELECT to_jsonb(p) FROM profiles p WHERE user_id = 'legacy-listener') AS profile,
          (SELECT to_jsonb(t) FROM tracks t WHERE id = 'legacy-track') AS track,
          (SELECT state FROM world_preview_rooms WHERE room_key = 'production:main') AS room
      `)
    ).rows[0];
  const readLedger = async (database) =>
    (await database.query("SELECT * FROM kc_migrations ORDER BY name")).rows;

  const source = new PGlite();
  let snapshot;
  let legacy;
  let originalLedger;
  try {
    await source.exec(`
      CREATE ROLE anon;
      CREATE ROLE authenticated;
      ALTER DEFAULT PRIVILEGES IN SCHEMA public GRANT ALL ON TABLES TO anon, authenticated;
      ALTER DEFAULT PRIVILEGES IN SCHEMA public GRANT ALL ON SEQUENCES TO anon, authenticated;
    `);
    expect(await apply(source, baseline)).toEqual(baseline.map(({ name }) => name));
    await source.exec(`
      INSERT INTO "user" (id, name, email)
      VALUES ('legacy-listener', 'Legacy listener', 'legacy@example.test');
      INSERT INTO profiles (user_id, public_id, display_name)
      VALUES ('legacy-listener', 'fdce8838-ad38-44fd-a7f5-867f3bfd21c6', 'Legacy listener');
      INSERT INTO tracks (
        id, public_id, user_id, title, original_filename, storage_key,
        mime_type, file_size, duration_seconds, content_type, rights_confirmed
      )
      VALUES ('legacy-track', 'c18d1f2c-79eb-4d99-90ad-64efa13338db', 'legacy-listener',
        'Legacy track', 'legacy.wav', 'legacy.wav', 'audio/wav', 1024, 50, 'human', true);
      INSERT INTO world_preview_rooms (room_key, state)
      VALUES ('production:main', '{"members":{},"sequence":17,"gesture":null}');
    `);
    legacy = await readLegacy(source);
    expect(Object.values(legacy).every(Boolean)).toBe(true);
    originalLedger = await readLedger(source);
    snapshot = await source.dumpDataDir("gzip");
  } finally {
    await source.close();
  }

  const upgraded = new PGlite({ loadDataDir: snapshot });
  try {
    expect(await apply(upgraded, migrations)).toEqual([chatMigration]);
    expect(await readLegacy(upgraded)).toEqual(legacy);
    const ledger = await readLedger(upgraded);
    expect(ledger.slice(0, -1)).toEqual(originalLedger);
    expect(ledger.at(-1)).toMatchObject({
      name: chatMigration,
      checksum: migrationChecksum(migrations.at(-1).sql),
    });
    expect(await apply(upgraded, migrations)).toEqual([]);
    expect(await readLedger(upgraded)).toEqual(ledger);

    const { rows } = await upgraded.query(`
      SELECT relrowsecurity AS rls,
        has_table_privilege('anon', 'world_chat_messages', 'SELECT') AS anon_read,
        has_table_privilege('authenticated', 'world_chat_messages', 'INSERT') AS member_write,
        has_sequence_privilege('anon', 'world_chat_messages_id_seq', 'USAGE') AS anon_id,
        has_sequence_privilege('authenticated', 'world_chat_messages_id_seq', 'USAGE') AS member_id
      FROM pg_class
      WHERE oid = 'world_chat_messages'::regclass
    `);
    expect(rows).toEqual([
      {
        rls: true,
        anon_read: false,
        member_write: false,
        anon_id: false,
        member_id: false,
      },
    ]);
    expect(
      (
        await upgraded.query(`
          INSERT INTO world_chat_messages
            (room_key, sender_user_id, sender_public_id, sender_display_name, client_id, body, sent_at)
          SELECT 'production:main', user_id, public_id, display_name,
            '36d1aa4e-9120-4fd9-9387-00331e2fb104', 'After the migration', CURRENT_TIMESTAMP
          FROM profiles WHERE user_id = 'legacy-listener'
          RETURNING id, body
        `)
      ).rows,
    ).toEqual([{ id: 1, body: "After the migration" }]);
  } finally {
    await upgraded.close();
  }
}, 35_000);

function bindPool(database) {
  const pool = new pg.Pool({ ...createPgConfig(database), max: 1, ssl: false });
  const acquire = vi.fn();
  const release = vi.fn();
  pool.on("connect", (client) => vi.spyOn(client, "query"));
  pool.on("acquire", acquire);
  pool.on("release", release);
  vi.spyOn(pool, "query").mockImplementation(() => {
    throw new Error("Migration queries must use the checked-out client");
  });
  return { pool, acquire, release };
}

async function inspectDatabase(database) {
  const {
    rows: [relation],
  } = await database.query("SELECT to_regclass('migration_probe') AS name");
  const { rows: ledger } = await database.query(
    'SELECT "name", "checksum", "applied_at" FROM "kc_migrations" ORDER BY "name"',
  );
  return { relation: relation.name, ledger };
}

describe("PostgreSQL migration runner with an isolated PGlite connection", () => {
  test("commits DDL and the checksum, then preserves the original ledger on rerun", async () => {
    const database = new PGlite();
    const { pool, acquire, release } = bindPool(database);
    try {
      const onApplied = vi.fn();
      await applyPostgresMigrations(pool, [{ name, sql: crlf }], onApplied);
      const original = await inspectDatabase(database);
      expect(original.relation).toBe("migration_probe");
      expect(original.ledger).toEqual([
        { name, checksum: migrationChecksum(crlf), applied_at: expect.any(Date) },
      ]);
      expect(acquire).toHaveBeenCalledTimes(1);
      const client = acquire.mock.calls[0][0];
      expect(client.query.mock.calls.map(([sql]) => sql).slice(2)).toEqual([
        "BEGIN",
        crlf.toString("utf8"),
        'INSERT INTO "kc_migrations" ("name", "checksum") VALUES ($1, $2)',
        "COMMIT",
      ]);
      expect(release).toHaveBeenCalledExactlyOnceWith(false, client);
      expect(onApplied).toHaveBeenCalledExactlyOnceWith(name);

      client.query.mockClear();
      await applyPostgresMigrations(pool, [{ name, sql: lf }], onApplied);
      expect(client.query).toHaveBeenCalledTimes(2);
      expect(release).toHaveBeenCalledTimes(2);
      expect(onApplied).toHaveBeenCalledTimes(1);
      expect(await inspectDatabase(database)).toEqual(original);
    } finally {
      await pool.end();
      await database.close();
    }
  });

  test("rolls back DDL when the ledger write fails and applies a clean rerun", async () => {
    const database = new PGlite();
    const { pool, acquire, release } = bindPool(database);
    try {
      await database.exec(`
        CREATE TABLE "kc_migrations" (
          "name" text PRIMARY KEY,
          "checksum" text NOT NULL,
          "applied_at" timestamptz NOT NULL DEFAULT CURRENT_TIMESTAMP,
          CONSTRAINT reject_probe CHECK ("name" <> '0001_probe.sql')
        );
      `);
      const onApplied = vi.fn();
      await expect(
        applyPostgresMigrations(pool, [{ name, sql: lf }], onApplied),
      ).rejects.toThrow("reject_probe");
      expect(acquire).toHaveBeenCalledTimes(1);
      const client = acquire.mock.calls[0][0];
      expect(client.query.mock.calls.at(-1)).toEqual(["ROLLBACK"]);
      expect(release).toHaveBeenCalledExactlyOnceWith(false, client);
      expect(onApplied).not.toHaveBeenCalled();
      expect(await inspectDatabase(database)).toEqual({ relation: null, ledger: [] });

      await database.exec('ALTER TABLE "kc_migrations" DROP CONSTRAINT reject_probe');
      await applyPostgresMigrations(pool, [{ name, sql: lf }], onApplied);
      expect((await inspectDatabase(database)).ledger[0].checksum).toBe(
        migrationChecksum(lf),
      );
      expect(onApplied).toHaveBeenCalledExactlyOnceWith(name);
    } finally {
      await pool.end();
      await database.close();
    }
  });

  test("destroys the checked-out connection if rollback fails", async () => {
    const migrationFailure = new Error("Migration failed");
    const client = {
      query: vi.fn(async (sql) => {
        if (sql === lf.toString("utf8")) throw migrationFailure;
        if (sql === "ROLLBACK") throw new Error("Disconnected");
        return { rows: [] };
      }),
      release: vi.fn(),
    };
    const pool = { connect: async () => client };
    await expect(
      applyPostgresMigrations(pool, [{ name, sql: lf }], vi.fn()),
    ).rejects.toBe(migrationFailure);
    expect(client.release).toHaveBeenCalledExactlyOnceWith(true);
  });
});
