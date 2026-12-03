import { readFile } from "node:fs/promises";
import { PGlite } from "@electric-sql/pglite";
import { expect, test } from "vitest";

const migration = (name) =>
  readFile(new URL(`../src/db/migrations/${name}`, import.meta.url), "utf8");

test("0011 protects ownership and schedules replacement and cascade cleanup", async () => {
  const database = new PGlite();
  try {
    await database.exec(await migration("0001_phase03_auth.sql"));
    await database.exec(await migration("0002_phase04_tracks.sql"));
    await database.exec(`
      CREATE ROLE anon;
      CREATE ROLE authenticated;
      ALTER DEFAULT PRIVILEGES GRANT SELECT ON TABLES TO anon, authenticated;
      INSERT INTO "user" (id, name, email) VALUES
        ('media-owner', 'Owner', 'owner@example.test'),
        ('other-owner', 'Other', 'other@example.test');
      INSERT INTO profiles (user_id, public_id, display_name)
        VALUES ('media-owner', '01a00000-0000-4000-8000-000000000001', 'Owner');
      INSERT INTO tracks (id, public_id, user_id, title, original_filename,
        storage_key, mime_type, file_size, duration_seconds, content_type, rights_confirmed)
        VALUES ('media-track', '01a00000-0000-4000-8000-000000000002', 'media-owner',
          'Original', 'original.wav', 'original.wav', 'audio/wav', 1024, 12, 'human', true);
    `);
    await database.exec(await migration("0011_media01_artwork.sql"));

    const access = await database.query(`
      SELECT relname, relrowsecurity,
        has_table_privilege('anon', oid, 'SELECT') AS anon_read,
        has_table_privilege('authenticated', oid, 'SELECT') AS member_read
      FROM pg_class
      WHERE relname IN ('media_assets', 'media_cleanup_jobs', 'media_upload_intents')
      ORDER BY relname
    `);
    expect(access.rows).toEqual(
      ["media_assets", "media_cleanup_jobs", "media_upload_intents"].map((relname) => ({
        relname,
        relrowsecurity: true,
        anon_read: false,
        member_read: false,
      })),
    );

    await database.exec(`
      INSERT INTO media_assets (kind, owner_user_id, profile_user_id, track_id,
        storage_key, storage_backend, mime_type, width, height, byte_size, rights_confirmed)
      VALUES
        ('artist-avatar', 'media-owner', 'media-owner', NULL,
          'avatar-old', 'local', 'image/webp', 512, 512, 123, true),
        ('track-cover', 'media-owner', NULL, 'media-track',
          'track-cover', 'supabase', 'image/webp', 1024, 1024, 123, true);
    `);
    await expect(
      database.exec(
        "UPDATE media_assets SET owner_user_id = 'other-owner' WHERE kind = 'track-cover'",
      ),
    ).rejects.toThrow(/foreign key constraint/i);
    await expect(
      database.exec(
        "UPDATE media_assets SET width = 1024 WHERE kind = 'artist-avatar'",
      ),
    ).rejects.toThrow(/media_asset_dimensions/i);
    await expect(
      database.exec(
        "UPDATE media_assets SET rights_confirmed = false WHERE kind = 'artist-avatar'",
      ),
    ).rejects.toThrow(/check constraint/i);

    await database.exec(
      "UPDATE media_assets SET storage_key = 'avatar-new' WHERE kind = 'artist-avatar'",
    );
    const replaced = await database.query(
      "SELECT storage_key, storage_backend FROM media_cleanup_jobs",
    );
    expect(replaced.rows).toEqual([
      { storage_key: "avatar-old", storage_backend: "local" },
    ]);
    await database.exec(
      "DELETE FROM tracks WHERE id = 'media-track'; DELETE FROM profiles WHERE user_id = 'media-owner';",
    );
    const retired = await database.query(
      "SELECT storage_key, storage_backend FROM media_cleanup_jobs ORDER BY storage_key",
    );
    expect(retired.rows).toEqual([
      { storage_key: "avatar-new", storage_backend: "local" },
      { storage_key: "avatar-old", storage_backend: "local" },
      { storage_key: "track-cover", storage_backend: "supabase" },
    ]);
    expect((await database.query("SELECT storage_key FROM media_assets")).rows).toEqual(
      [],
    );

    await database.exec(`
      INSERT INTO media_cleanup_jobs (storage_key, storage_backend) VALUES ('incoming', 'supabase');
      INSERT INTO media_upload_intents (id, owner_user_id, target_public_id, kind, storage_key,
        content_type, byte_size, expires_at, rights_confirmed)
      VALUES ('01a00000-0000-4000-8000-000000000003', 'media-owner',
        '01a00000-0000-4000-8000-000000000001', 'artist-avatar', 'incoming',
        'image/png', 123, CURRENT_TIMESTAMP, true);
      DELETE FROM media_cleanup_jobs WHERE storage_key = 'incoming';
    `);
    expect((await database.query("SELECT id FROM media_upload_intents")).rows).toEqual(
      [],
    );
  } finally {
    await database.close();
  }
}, 20_000);
