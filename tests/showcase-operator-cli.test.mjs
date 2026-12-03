import { execFile } from "node:child_process";
import { mkdir, mkdtemp, readFile, rmdir, unlink, writeFile } from "node:fs/promises";
import path from "node:path";
import { promisify } from "node:util";
import { PGlite } from "@electric-sql/pglite";
import { Kysely, PGliteDialect } from "kysely";
import { expect, test, vi } from "vitest";
import { loadMigrations } from "../scripts/migration-utils.mjs";
import { isShowcaseOperator } from "../src/showcase/operators";

vi.mock("server-only", () => ({}));

const run = promisify(execFile);
const operatorId = "showcase-operator-fixture";
const operatorScript = "scripts/manage-showcase-operator.mjs";
const isolatedDirectory = path.join(".data", "service-03-b");

function invoke(action, userId, snapshot, flags = ["--isolated", "--server-stopped"]) {
  return run(
    process.execPath,
    [operatorScript, action, userId, "--snapshot", snapshot, ...flags],
    { windowsHide: true, timeout: 30_000 },
  );
}

async function withFixture(verify, setup = async () => {}) {
  await mkdir(isolatedDirectory, { recursive: true });
  const directory = await mkdtemp(path.join(isolatedDirectory, "operator-test-"));
  const snapshot = path.join(directory, "kc-fixture.tar.gz");
  try {
    const database = new PGlite();
    try {
      for (const { name, sql } of await loadMigrations("src/db/migrations")) {
        if (Number(name.slice(0, 4)) > 13) break;
        await database.exec(sql.toString("utf8"));
      }
      await database.query('INSERT INTO "user" (id, name, email) VALUES ($1, $2, $3)', [
        operatorId,
        "Fixture Operator",
        "showcase-operator@example.test",
      ]);
      await setup(database);
      const archive = await database.dumpDataDir("gzip");
      await writeFile(snapshot, Buffer.from(await archive.arrayBuffer()));
    } finally {
      await database.close();
    }
    await verify(snapshot, directory);
  } finally {
    await unlink(snapshot).catch((error) => {
      if (error.code !== "ENOENT") throw error;
    });
    await rmdir(directory);
  }
}

async function readFromRestart(snapshot) {
  const pg = new PGlite({ loadDataDir: new Blob([await readFile(snapshot)]) });
  const database = new Kysely({ dialect: new PGliteDialect({ pglite: pg }) });
  try {
    return {
      permission: await isShowcaseOperator(database, operatorId),
      audit: await database
        .selectFrom("showcase_operation_audit")
        .select(["action", "actor_user_id", "subject_user_id"])
        .orderBy("created_at")
        .execute(),
    };
  } finally {
    await database.destroy();
  }
}

test("isolated CLI grants and revokes server permission, with exactly one audit per change", async () => {
  await withFixture(async (snapshot) => {
    expect(await readFromRestart(snapshot)).toEqual({ permission: false, audit: [] });

    expect((await invoke("grant", operatorId, snapshot)).stdout).toContain("updated");
    const granted = await readFile(snapshot);
    expect((await invoke("grant", operatorId, snapshot)).stdout).toContain(
      "already matches",
    );
    expect((await readFile(snapshot)).equals(granted)).toBe(true);
    const grant = {
      action: "grant-operator",
      actor_user_id: null,
      subject_user_id: operatorId,
    };
    expect(await readFromRestart(snapshot)).toEqual({
      permission: true,
      audit: [grant],
    });

    expect((await invoke("revoke", operatorId, snapshot)).stdout).toContain("updated");
    const revoked = await readFile(snapshot);
    expect((await invoke("revoke", operatorId, snapshot)).stdout).toContain(
      "already matches",
    );
    expect((await readFile(snapshot)).equals(revoked)).toBe(true);
    expect(await readFromRestart(snapshot)).toEqual({
      permission: false,
      audit: [grant, { ...grant, action: "revoke-operator" }],
    });
  });
}, 60_000);

test("offline CLI rejects non-isolated paths, missing consent, email and absent accounts", async () => {
  await expect(
    invoke("grant", operatorId, ".data/kc-postgres.tar.gz"),
  ).rejects.toMatchObject({
    code: 1,
    stderr: expect.stringContaining("under .data/service-03-b/"),
  });
  await expect(
    invoke("grant", operatorId, path.join(isolatedDirectory, "synthetic.tar.gz"), [
      "--isolated",
    ]),
  ).rejects.toMatchObject({
    code: 1,
    stderr: expect.stringContaining("--server-stopped"),
  });
  await expect(
    invoke(
      "grant",
      "showcase-operator@example.test",
      path.join(isolatedDirectory, "synthetic.tar.gz"),
    ),
  ).rejects.toMatchObject({
    code: 1,
    stderr: expect.stringContaining("internal Better Auth user ID"),
  });

  await withFixture(async (snapshot, directory) => {
    const original = await readFile(snapshot);
    await expect(
      invoke("grant", "missing-fixture-account", snapshot),
    ).rejects.toMatchObject({
      code: 1,
      stderr: expect.stringContaining("Fixture account not found"),
    });

    const notAFile = path.join(directory, "not-a-file.tar.gz");
    await mkdir(notAFile);
    try {
      await expect(invoke("grant", operatorId, notAFile)).rejects.toMatchObject({
        code: 1,
        stderr: expect.stringContaining("regular file"),
      });
    } finally {
      await rmdir(notAFile);
    }

    const lease = `${snapshot}.operator.lock`;
    await writeFile(lease, "", { flag: "wx" });
    try {
      await expect(invoke("grant", operatorId, snapshot)).rejects.toMatchObject({
        code: 1,
        stderr: expect.stringContaining("already holds"),
      });
    } finally {
      await unlink(lease);
    }
    expect((await readFile(snapshot)).equals(original)).toBe(true);
  });
}, 45_000);

test("an audit failure leaves the isolated snapshot and permission unchanged", async () => {
  await withFixture(
    async (snapshot) => {
      const before = await readFile(snapshot);
      await expect(invoke("grant", operatorId, snapshot)).rejects.toMatchObject({
        code: 1,
      });
      expect((await readFile(snapshot)).equals(before)).toBe(true);
      expect(await readFromRestart(snapshot)).toEqual({ permission: false, audit: [] });
    },
    async (database) => {
      await database.exec(`
        ALTER TABLE showcase_operation_audit
        ADD CONSTRAINT fixture_block_grant CHECK (action <> 'grant-operator')
      `);
    },
  );
}, 35_000);

test("0013 enables RLS and removes default table access for direct clients", async () => {
  const db = new PGlite();
  try {
    for (const { name, sql } of await loadMigrations("src/db/migrations")) {
      const version = Number(name.slice(0, 4));
      if (version > 13) break;
      if (version === 13) {
        await db.exec(`
          CREATE ROLE anon;
          CREATE ROLE authenticated;
          ALTER DEFAULT PRIVILEGES IN SCHEMA public
          GRANT SELECT, INSERT, UPDATE, DELETE ON TABLES TO anon, authenticated;
        `);
      }
      await db.exec(sql.toString("utf8"));
    }

    const { rows } = await db.query(`
      SELECT c.relname AS relation, r.rolname AS role, c.relrowsecurity AS rls,
        has_table_privilege(r.oid, c.oid, 'SELECT') AS can_read,
        has_table_privilege(r.oid, c.oid, 'INSERT') AS can_insert,
        has_table_privilege(r.oid, c.oid, 'UPDATE') AS can_update,
        has_table_privilege(r.oid, c.oid, 'DELETE') AS can_delete
      FROM pg_class AS c
      JOIN pg_namespace AS n ON n.oid = c.relnamespace
      CROSS JOIN pg_roles AS r
      WHERE n.nspname = 'public'
        AND c.relname IN ('showcase_operators', 'showcase_editions', 'performance_slots', 'showcase_operation_audit')
        AND r.rolname IN ('anon', 'authenticated')
    `);
    expect(rows).toHaveLength(8);
    for (const row of rows) {
      expect(row).toMatchObject({
        rls: true,
        can_read: false,
        can_insert: false,
        can_update: false,
        can_delete: false,
      });
    }
  } finally {
    await db.close();
  }
}, 20_000);
