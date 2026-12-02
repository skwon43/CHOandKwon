import { PGlite } from "@electric-sql/pglite";
import { createPgConfig } from "@electric-sql/pglite/node-postgres";
import pg from "pg";
import { describe, expect, test, vi } from "vitest";
import {
  applyPostgresMigrations,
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
