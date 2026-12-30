import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { createHash, randomUUID } from "node:crypto";
import { copyFile, mkdir, mkdtemp, readFile, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { setTimeout as delay } from "node:timers/promises";
import { fileURLToPath } from "node:url";
import sharp from "sharp";
import {
  createMigrationLedger,
  loadMigrations,
  migrationChecksum,
} from "./migration-utils.mjs";

const root = fileURLToPath(new URL("../", import.meta.url));
const wav = join(root, "public", "audio", "basement-signal.wav");
const fixture = await mkdtemp(join(tmpdir(), "kc-restore-"));
const container = `kc-restore-${randomUUID().slice(0, 8)}`;
const source = "kc_source";
const restored = "kc_restored";
const key = "tracks/restore-test.wav";
const asset = await readFile(wav);
const sha256 = (bytes) => createHash("sha256").update(bytes).digest("hex");
const checksum = sha256(asset);
const coverKey = "artwork/restore-test.webp";
const cover = await sharp({
  create: { width: 1024, height: 1024, channels: 3, background: "#dc623b" },
})
  .webp()
  .toBuffer();
const coverHash = sha256(cover);
const migrations = await loadMigrations(join(root, "src", "db", "migrations"));
const docker = (args, input) =>
  execFileSync("docker", args, {
    input,
    maxBuffer: 16 * 1024 * 1024,
    stdio: ["pipe", "pipe", "pipe"],
  });
const exec = (args, input) => docker(["exec", "-i", container, ...args], input);
const embedded = process.argv.includes("--embedded");
let db;
const sql = async (database, text) => {
  if (embedded) {
    const rows = await db.exec(text);
    return JSON.stringify(rows.at(-1)?.rows[0]?.row_to_json);
  }
  return exec(
    [
      "psql",
      "-XqAt",
      "-h",
      "127.0.0.1",
      "-U",
      "postgres",
      "-d",
      database,
      "-v",
      "ON_ERROR_STOP=1",
    ],
    text,
  )
    .toString("utf8")
    .trim();
};
if (embedded) {
  const { PGlite } = await import("@electric-sql/pglite");
  db = new PGlite();
} else
  docker([
    "run",
    "-d",
    "--name",
    container,
    "--network",
    "none",
    "-e",
    "POSTGRES_HOST_AUTH_METHOD=trust",
    "postgres:17",
  ]);
try {
  if (!embedded)
    for (let attempts = 0; ; attempts++) {
      try {
        exec(["pg_isready", "-h", "127.0.0.1", "-U", "postgres"]);
        break;
      } catch (error) {
        if (attempts > 40) throw error;
        await delay(500);
      }
    }
  await sql("postgres", "CREATE ROLE anon; CREATE ROLE authenticated;");
  if (!embedded)
    await sql("postgres", `CREATE DATABASE ${source}; CREATE DATABASE ${restored};`);
  await sql(source, createMigrationLedger);
  for (const { name, sql: code } of migrations) {
    assert.match(name, /^[a-z0-9_]+\.sql$/);
    await sql(
      source,
      `BEGIN;\n${code}\nINSERT INTO kc_migrations (name, checksum) VALUES ('${name}', '${migrationChecksum(code)}');\nCOMMIT;`,
    );
  }
  await sql(
    source,
    `
    INSERT INTO "user" (id, name, email) VALUES ('restore-user','Restore Fixture','restore@example.test');
    INSERT INTO profiles (user_id, public_id, display_name)
    VALUES ('restore-user','13090105-41db-4b45-b923-c05df8fc590c','Restore Fixture');
    INSERT INTO tracks (id, public_id, user_id, title, original_filename, storage_key,
                       mime_type, file_size, duration_seconds, content_type, rights_confirmed)
    VALUES ('restore-track','ad600b9a-17ab-4460-aaaf-10ab8e44def1','restore-user','Restore Fixture','restore-test.wav',
            '${key}','audio/wav',${asset.length},48,'human',true);
    INSERT INTO artist_profiles(user_id,genre,featured_track_id,youtube_handle)
    VALUES('restore-user','Garage','ad600b9a-17ab-4460-aaaf-10ab8e44def1','restore-artist');
    INSERT INTO media_assets(kind,owner_user_id,track_id,storage_key,storage_backend,mime_type,width,height,byte_size,rights_confirmed)
    VALUES ('track-cover','restore-user','restore-track','${coverKey}','local','image/webp',1024,1024,${cover.length},true);
  `,
  );
  const stamp = Date.now();
  const dump = embedded
    ? Buffer.from(await (await db.dumpDataDir("none")).arrayBuffer())
    : exec(["pg_dump", "-h", "127.0.0.1", "-U", "postgres", "-Fc", "-d", source]);
  await writeFile(join(fixture, "database.dump"), dump);
  await mkdir(join(fixture, "object-backup", "tracks"), { recursive: true });
  await mkdir(join(fixture, "object-backup", "artwork"), { recursive: true });
  await writeFile(join(fixture, "object-backup", coverKey), cover);
  await copyFile(wav, join(fixture, "object-backup", key));
  await writeFile(
    join(fixture, "objects.json"),
    JSON.stringify([
      { key, checksum, bytes: asset.length },
      { key: coverKey, checksum: coverHash, bytes: cover.length },
    ]),
  );
  if (embedded) {
    await db.close();
    const { PGlite } = await import("@electric-sql/pglite");
    db = new PGlite({
      loadDataDir: new Blob([await readFile(join(fixture, "database.dump"))]),
    });
  } else
    exec(
      [
        "pg_restore",
        "--exit-on-error",
        "--single-transaction",
        "-h",
        "127.0.0.1",
        "-U",
        "postgres",
        "-d",
        restored,
      ],
      await readFile(join(fixture, "database.dump")),
    );
  const restoredRow = JSON.parse(
    await sql(
      restored,
      `
    SELECT row_to_json(checked) FROM (
      SELECT t.storage_key, t.file_size,
        exists(select 1 from artist_profiles a where a.user_id=t.user_id and a.featured_track_id=t.public_id and a.genre='Garage' and a.youtube_handle='restore-artist') as spotlight,
        (SELECT relrowsecurity FROM pg_class WHERE oid = 'public.artist_profiles'::regclass) AS artist_rls,
        (SELECT storage_key FROM media_assets WHERE track_id=t.id and owner_user_id=t.user_id) as cover_key,
        (SELECT byte_size FROM media_assets WHERE track_id=t.id) as cover_bytes,
        (SELECT count(*) FROM kc_migrations) AS migration_count,
        (SELECT json_object_agg(name, checksum) FROM kc_migrations) AS migration_checksums,
        (SELECT relrowsecurity FROM pg_class WHERE oid = 'public.tracks'::regclass) AS track_rls,
        (SELECT relrowsecurity FROM pg_class WHERE oid = 'public.world_venue_reports'::regclass) AS report_rls,
        has_table_privilege('anon','public.world_venue_reports','SELECT') AS anon_report_access,
        has_table_privilege('authenticated','public.world_venue_reports','UPDATE') AS member_report_access
      FROM tracks t JOIN profiles p ON p.user_id = t.user_id WHERE t.id = 'restore-track'
    ) checked;
  `,
    ),
  );
  assert.equal(restoredRow.migration_count, migrations.length);
  assert.deepEqual(
    restoredRow.migration_checksums,
    Object.fromEntries(
      migrations.map(({ name, sql: code }) => [name, migrationChecksum(code)]),
    ),
  );
  assert.equal(restoredRow.storage_key, key);
  assert.equal(restoredRow.file_size, asset.length);
  assert.equal(restoredRow.cover_key, coverKey);
  assert.equal(restoredRow.cover_bytes, cover.length);
  await mkdir(join(fixture, "objects-restored", "artwork"), { recursive: true });
  const dest = join(fixture, "objects-restored", coverKey);
  await copyFile(join(fixture, "object-backup", coverKey), dest);
  assert.equal(sha256(await readFile(dest)), coverHash);
  const image = await sharp(dest).metadata();
  assert.deepEqual([image.width, image.height, image.format], [1024, 1024, "webp"]);
  assert.equal(restoredRow.spotlight, true);
  assert.equal(restoredRow.artist_rls, true);
  assert.equal(restoredRow.track_rls, true);
  assert.equal(restoredRow.report_rls, true);
  assert.equal(restoredRow.anon_report_access, false);
  assert.equal(restoredRow.member_report_access, false);
  await mkdir(join(fixture, "objects-restored", "tracks"), { recursive: true });
  await copyFile(
    join(fixture, "object-backup", key),
    join(fixture, "objects-restored", restoredRow.storage_key),
  );
  const object = await readFile(
    join(fixture, "objects-restored", restoredRow.storage_key),
  );
  assert.equal(object.length, asset.length);
  assert.equal(sha256(object), checksum);
  assert.equal(object.toString("ascii", 0, 4), "RIFF");
  console.log(
    JSON.stringify(
      {
        engine: embedded ? "PGlite data directory" : "PostgreSQL pg_dump",
        fixture,
        migrationCount: restoredRow.migration_count,
        permissionsRestored: true,
        spotlightRestored: true,
        mediaBytes: object.length,
        mediaChecksumMatched: true,
        coverChecksumMatched: true,
        backupAndRestoreMs: Date.now() - stamp,
      },
      null,
      2,
    ),
  );
} finally {
  if (embedded) await db?.close();
  else docker(["rm", "-f", "-v", container]);
}
