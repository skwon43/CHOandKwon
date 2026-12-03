import { randomUUID } from "node:crypto";
import { lstat, open, readFile, realpath, rename, unlink } from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { parseArgs } from "node:util";
import { PGlite } from "@electric-sql/pglite";

const root = fileURLToPath(new URL("../", import.meta.url));
const stageFixturePrefix = path.join(".data", "service-03-b") + path.sep;
const controlFixturePrefix = path.join(".data", "service-03-d") + path.sep;
const usage =
  "Usage: node scripts/manage-showcase-operator.mjs <grant|revoke> <user-id> --snapshot <path> --isolated --server-stopped [--role stage|content]";

class CommandError extends Error {}

function readCommand() {
  const { values, positionals } = parseArgs({
    allowPositionals: true,
    options: {
      snapshot: { type: "string" },
      isolated: { type: "boolean" },
      "server-stopped": { type: "boolean" },
      role: { type: "string", default: "stage" },
    },
  });
  const [action, userId] = positionals;
  if (
    positionals.length !== 2 ||
    (action !== "grant" && action !== "revoke") ||
    !values.snapshot ||
    !values.isolated ||
    !values["server-stopped"] ||
    (values.role !== "stage" && values.role !== "content")
  ) {
    throw new CommandError(usage);
  }
  if (!/^[a-zA-Z0-9_-]{1,128}$/.test(userId)) {
    throw new CommandError(
      "Provide the internal Better Auth user ID of a fixture account.",
    );
  }
  return { action, userId, snapshot: values.snapshot, role: values.role };
}

async function resolveSnapshot(snapshot, role) {
  const target = path.resolve(root, snapshot);
  const relative = path.relative(root, target);
  const allowedFixture =
    relative.startsWith(controlFixturePrefix) ||
    (role === "stage" && relative.startsWith(stageFixturePrefix));
  if (!allowedFixture || !relative.endsWith(".tar.gz")) {
    throw new CommandError(
      role === "stage"
        ? "Use an isolated .tar.gz snapshot under .data/service-03-b/ or .data/service-03-d/."
        : "Use an isolated .tar.gz snapshot under .data/service-03-d/.",
    );
  }

  const canonical = await realpath(target);
  const expected = path.join(await realpath(root), relative);
  const metadata = await lstat(target);
  if (
    path.relative(expected, canonical) ||
    !metadata.isFile() ||
    metadata.nlink !== 1
  ) {
    throw new CommandError(
      "The isolated snapshot must be a regular file without aliases.",
    );
  }
  return { target: canonical, metadata };
}

async function updateOperator(snapshot, action, userId, role) {
  const database = new PGlite({ loadDataDir: new Blob([snapshot]) });
  try {
    const changed = await database.transaction(async (transaction) => {
      const showcase = await transaction.query(
        "SELECT id FROM showcases WHERE id = 'community' FOR UPDATE",
      );
      if (!showcase.rows.length)
        throw new CommandError("Initialize the isolated showcase first.");

      const user = await transaction.query('SELECT id FROM "user" WHERE id = $1', [
        userId,
      ]);
      if (!user.rows.length) throw new CommandError("Fixture account not found.");

      const table =
        role === "stage" ? "showcase_operators" : "showcase_content_operators";
      const statement =
        action === "grant"
          ? `INSERT INTO ${table} (user_id) VALUES ($1) ON CONFLICT DO NOTHING RETURNING user_id`
          : `DELETE FROM ${table} WHERE user_id = $1 RETURNING user_id`;
      const result = await transaction.query(statement, [userId]);
      if (!result.rows.length) return false;

      await transaction.query(
        "INSERT INTO showcase_operation_audit (id, action, subject_user_id) VALUES ($1, $2, $3)",
        [
          randomUUID(),
          role === "stage" ? `${action}-operator` : `${action}-content-operator`,
          userId,
        ],
      );
      return true;
    });

    return changed ? await database.dumpDataDir("gzip") : null;
  } finally {
    await database.close();
  }
}

async function replaceSnapshot(target, before, metadata, dump, role) {
  const stagingPath = `${target}.${randomUUID()}.tmp`;
  const staging = await open(stagingPath, "wx");
  try {
    try {
      await staging.writeFile(Buffer.from(await dump.arrayBuffer()));
      await staging.sync();
    } finally {
      await staging.close();
    }

    const current = await resolveSnapshot(target, role);
    if (
      current.metadata.dev !== metadata.dev ||
      current.metadata.ino !== metadata.ino ||
      !(await readFile(target)).equals(before)
    ) {
      throw new CommandError(
        "Snapshot changed during the command. Stop the server and retry.",
      );
    }
    await rename(stagingPath, target);
  } finally {
    await unlink(stagingPath).catch((error) => {
      if (error.code !== "ENOENT") throw error;
    });
  }
}

async function main() {
  const { action, userId, snapshot, role } = readCommand();
  const { target } = await resolveSnapshot(snapshot, role);
  const lockPath = `${target}.operator.lock`;
  const lock = await open(lockPath, "wx").catch((error) => {
    if (error.code === "EEXIST") {
      throw new CommandError(
        "An operator command already holds the isolated snapshot lock.",
      );
    }
    throw error;
  });

  try {
    const { metadata } = await resolveSnapshot(target, role);
    const before = await readFile(target);
    const dump = await updateOperator(before, action, userId, role);
    if (dump) await replaceSnapshot(target, before, metadata, dump, role);
    console.log(
      dump
        ? "Operator access updated and audited."
        : "Operator access already matches.",
    );
  } finally {
    await lock.close();
    await unlink(lockPath);
  }
}

try {
  await main();
} catch (error) {
  console.error(
    error instanceof CommandError
      ? error.message
      : "Operator command failed. Check the snapshot, migration, and offline server state.",
  );
  process.exitCode = 1;
}
