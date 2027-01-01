import path from "node:path";
import { fileURLToPath } from "node:url";
import pg from "pg";
import { checkOpening } from "./check-opening.mjs";
import { resetLinkReadiness } from "./check-reset-links.mjs";
import { loadMigrations, verifyMigrationChecksum } from "./migration-utils.mjs";

const connectionString =
  process.env.DATABASE_URL ??
  process.env.POSTGRES_URL ??
  process.env.SUPABASE_DATABASE_URL;

if (!connectionString) {
  throw new Error("Set DATABASE_URL, POSTGRES_URL, or SUPABASE_DATABASE_URL.");
}

const expectedTables = [
  "user",
  "session",
  "account",
  "verification",
  "profiles",
  "artist_profiles",
  "tracks",
  "track_upload_intents",
  "audio_sessions",
  "showcases",
  "showcase_metrics",
  "venue_retention_status",
  "performances",
  "artist_follows",
  "saved_tracks",
  "media_assets",
  "media_cleanup_jobs",
  "media_upload_intents",
  "showcase_operators",
  "showcase_editions",
  "performance_slots",
  "showcase_operation_audit",
  "performance_reservations",
  "showcase_content_operators",
  "showcase_control_actions",
  "world_preview_rooms",
  "world_chat_messages",
  "world_social_pairs",
  "world_social_preferences",
  "world_social_messages",
  "world_venue_reports",
  "world_venue_report_events",
  "showcase_live_signals",
  "legacy_venue_rooms",
  "venue_avatar_styles",
  "kc_migrations",
];

const clientLockedTables = [
  "showcase_metrics",
  "venue_retention_status",
  "artist_follows",
  "saved_tracks",
  "media_assets",
  "media_cleanup_jobs",
  "media_upload_intents",
  "showcase_operators",
  "showcase_editions",
  "performance_slots",
  "showcase_operation_audit",
  "performance_reservations",
  "showcase_content_operators",
  "showcase_control_actions",
  "world_chat_messages",
  "world_social_pairs",
  "world_social_preferences",
  "world_social_messages",
  "world_venue_reports",
  "world_venue_report_events",
  "showcase_live_signals",
  "legacy_venue_rooms",
  "venue_avatar_styles",
  "kc_migrations",
];

const expectedBuckets = [
  {
    id: process.env.SUPABASE_TRACK_BUCKET ?? "tracks",
    limit: 50 * 1024 * 1024,
    mimeTypes: ["audio/mpeg", "audio/wav"],
  },
  {
    id: process.env.SUPABASE_MEDIA_BUCKET ?? "artwork",
    limit: 10 * 1024 * 1024,
    mimeTypes: ["image/jpeg", "image/png", "image/webp"],
  },
];

function tlsOptions(url) {
  if (!/supabase\.(?:co|com)/.test(url)) return undefined;
  const encoded = process.env.SUPABASE_DB_CA_CERT_BASE64;
  const ca = encoded ? Buffer.from(encoded, "base64").toString("utf8") : undefined;
  if (encoded && !ca?.includes("-----BEGIN CERTIFICATE-----")) {
    throw new Error(
      "SUPABASE_DB_CA_CERT_BASE64 must contain a base64-encoded PEM certificate.",
    );
  }
  return { ...(ca ? { ca } : {}), rejectUnauthorized: true };
}

function pass(label, detail) {
  console.log(`PASS ${label}: ${detail}`);
}

function fail(failures, label, detail) {
  failures.push(`${label}: ${detail}`);
  console.error(`FAIL ${label}: ${detail}`);
}

async function checkMigrations(client, migrations, failures) {
  const ledger = await client.query(
    "SELECT to_regclass('public.kc_migrations')::text AS name",
  );
  if (!ledger.rows[0]?.name) {
    fail(failures, "migrations", "kc_migrations ledger is missing");
    return;
  }

  const applied = await client.query(
    'SELECT "name", "checksum" FROM "kc_migrations" ORDER BY "name"',
  );
  const byName = new Map(applied.rows.map((row) => [row.name, row.checksum]));
  const localNames = new Set(migrations.map(({ name }) => name));
  const missing = [];
  const changed = [];
  for (const migration of migrations) {
    const checksum = byName.get(migration.name);
    if (!checksum) {
      missing.push(migration.name);
      continue;
    }
    try {
      verifyMigrationChecksum(migration.name, migration.sql, checksum);
    } catch {
      changed.push(migration.name);
    }
  }
  const unknown = [...byName.keys()].filter((name) => !localNames.has(name));
  if (missing.length) fail(failures, "migrations", `missing ${missing.join(", ")}`);
  if (changed.length)
    fail(failures, "migrations", `checksum mismatch ${changed.join(", ")}`);
  if (unknown.length)
    fail(failures, "migrations", `database is ahead of source: ${unknown.join(", ")}`);
  if (!missing.length && !changed.length && !unknown.length)
    pass("migrations", `${migrations.length} files match the ledger`);
}

async function checkTables(client, failures) {
  const result = await client.query(
    `SELECT c.relname AS name, c.relrowsecurity AS rls
       FROM pg_class c
       JOIN pg_namespace n ON n.oid = c.relnamespace
      WHERE n.nspname = 'public' AND c.relname = ANY($1::text[])`,
    [expectedTables],
  );
  const byName = new Map(result.rows.map((row) => [row.name, row.rls]));
  const missing = expectedTables.filter((name) => !byName.has(name));
  const withoutRls = expectedTables.filter((name) => byName.get(name) === false);
  if (missing.length) fail(failures, "tables", `missing ${missing.join(", ")}`);
  if (withoutRls.length) fail(failures, "RLS", `disabled on ${withoutRls.join(", ")}`);
  if (!missing.length && !withoutRls.length)
    pass("tables/RLS", `${expectedTables.length} expected tables are protected`);
}

async function checkClientPrivileges(client, failures) {
  const roles = await client.query(
    "SELECT rolname FROM pg_roles WHERE rolname = ANY($1::text[])",
    [["anon", "authenticated"]],
  );
  const roleNames = roles.rows.map(({ rolname }) => rolname);
  if (!roleNames.length) {
    pass("client grants", "anon/authenticated roles are not present on this database");
    return;
  }

  const existing = await client.query(
    `SELECT c.relname AS name
       FROM pg_class c
       JOIN pg_namespace n ON n.oid = c.relnamespace
      WHERE n.nspname = 'public' AND c.relname = ANY($1::text[])`,
    [clientLockedTables],
  );
  const existingLockedTables = existing.rows.map(({ name }) => name);
  if (!existingLockedTables.length) {
    fail(failures, "client grants", "no server-only tables were found");
    return;
  }

  const result = await client.query(
    `SELECT role_name, table_name, privilege
       FROM unnest($1::text[]) AS roles(role_name)
       CROSS JOIN unnest($2::text[]) AS tables(table_name)
       CROSS JOIN unnest(ARRAY['SELECT','INSERT','UPDATE','DELETE']::text[])
         AS privileges(privilege)
      WHERE has_table_privilege(role_name, format('%I.%I', 'public', table_name), privilege)`,
    [roleNames, existingLockedTables],
  );
  if (result.rows.length) {
    const samples = result.rows
      .slice(0, 8)
      .map((row) => `${row.role_name}:${row.table_name}:${row.privilege}`);
    fail(
      failures,
      "client grants",
      `${result.rows.length} unexpected grants (${samples.join(", ")})`,
    );
  } else {
    pass(
      "client grants",
      `${existingLockedTables.length} server-only tables have no direct client CRUD grants`,
    );
  }
}

// The ledger can still match after an accidental schema edit. Inspect the
// deployed columns and keys without creating a test profile in production.
async function checkArtistSpotlight(client, failures) {
  const {
    rows: [checks],
  } = await client.query(`
    SELECT
      (SELECT count(*) = 5
         FROM pg_attribute
        WHERE attrelid = to_regclass('public.artist_profiles')
          AND NOT attisdropped AND NOT attnotnull
          AND (attname::text, format_type(atttypid, atttypmod)) IN (
            ('genre','character varying(40)'),
            ('featured_track_id','uuid'),
            ('instagram_handle','character varying(30)'),
            ('youtube_handle','character varying(30)'),
            ('soundcloud_handle','character varying(50)')
          )) AS columns,
      EXISTS (
        SELECT 1 FROM pg_constraint c
          JOIN pg_attribute a ON a.attrelid = c.conrelid AND c.conkey = ARRAY[a.attnum]
          JOIN pg_attribute b ON b.attrelid = c.confrelid AND c.confkey = ARRAY[b.attnum]
         WHERE c.conrelid = to_regclass('public.artist_profiles')
           AND c.confrelid = to_regclass('public.tracks')
           AND c.contype = 'f' AND c.convalidated AND c.confdeltype = 'n'
           AND a.attname = 'featured_track_id' AND b.attname = 'public_id'
      ) AS track_fk,
      EXISTS (
        SELECT 1 FROM pg_index i
          JOIN pg_attribute a ON a.attrelid = i.indrelid AND a.attnum = i.indkey[0]
         WHERE i.indrelid = to_regclass('public.artist_profiles')
           AND i.indexrelid = to_regclass('public.artist_profiles_featured_track_idx')
           AND i.indisready AND i.indisvalid AND a.attname = 'featured_track_id'
           AND pg_get_expr(i.indpred, i.indrelid) = '(featured_track_id IS NOT NULL)'
      ) AS track_index
  `);
  const missing = Object.keys(checks).filter((field) => checks[field] !== true);
  if (missing.length)
    fail(failures, "artist spotlight", `verify ${missing.join(", ")}`);
  else pass("artist spotlight", "five nullable columns, track FK and partial index");
}

async function checkBuckets(client, failures) {
  const result = await client.query(
    `SELECT id, public, file_size_limit, allowed_mime_types
       FROM storage.buckets
      WHERE id = ANY($1::text[])`,
    [expectedBuckets.map(({ id }) => id)],
  );
  const byId = new Map(result.rows.map((row) => [row.id, row]));
  for (const expected of expectedBuckets) {
    const actual = byId.get(expected.id);
    if (!actual) {
      fail(failures, "storage", `bucket ${expected.id} is missing`);
      continue;
    }
    const actualMimes = actual.allowed_mime_types ?? [];
    const valid =
      !actual.public &&
      Number(actual.file_size_limit) === expected.limit &&
      actualMimes.length === expected.mimeTypes.length &&
      expected.mimeTypes.every((mime) => actualMimes.includes(mime));
    if (!valid) {
      fail(
        failures,
        "storage",
        `bucket ${expected.id} does not match private size/MIME requirements`,
      );
    } else {
      pass("storage", `${expected.id} is private with the required limits`);
    }
  }
}

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const migrations = await loadMigrations(path.join(root, "src", "db", "migrations"));
const pool = new pg.Pool({
  connectionString,
  ssl: tlsOptions(connectionString),
  max: 1,
});
const failures = [];

try {
  const client = await pool.connect();
  try {
    await checkMigrations(client, migrations, failures);
    await checkTables(client, failures);
    await checkClientPrivileges(client, failures);
    await checkArtistSpotlight(client, failures);
    const reset = await resetLinkReadiness(client);
    if (!reset.password_trigger)
      fail(failures, "password reset", "verify the 0028 credential trigger");
    if (!reset.reset_index)
      fail(failures, "password reset", "verify the 0028 partial index");
    if (reset.password_trigger && reset.reset_index)
      pass("password reset", "enabled password trigger and partial index");
    await checkBuckets(client, failures);
    if (process.argv.includes("--opening")) {
      if (failures.length)
        fail(failures, "opening", "resolve readiness failures and run again");
      else
        await checkOpening(client, pass, (label, detail) =>
          fail(failures, label, detail),
        );
    }
  } finally {
    client.release();
  }
} finally {
  await pool.end();
}

if (failures.length) {
  console.error(`Supabase readiness failed with ${failures.length} issue(s).`);
  process.exitCode = 1;
} else {
  console.log("Supabase readiness checks passed.");
}
