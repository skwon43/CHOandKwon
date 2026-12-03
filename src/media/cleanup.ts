import "server-only";

import { sql } from "kysely";
import { database, persistDatabase } from "../db/database";
import { mediaStorageBackend, removeMediaObject } from "./storage";

const cleanupBatchSize = 4;
const cleanupLeaseMs = 60_000;

export async function drainMediaCleanup() {
  const now = new Date();
  const claimed = await database.transaction().execute(async (tx) => {
    const due = await tx
      .selectFrom("media_cleanup_jobs")
      .select("storage_key")
      .where("storage_backend", "=", mediaStorageBackend)
      .where("next_attempt_at", "<=", now)
      .where(({ eb, or }) =>
        or([eb("lease_until", "is", null), eb("lease_until", "<=", now)]),
      )
      .orderBy("next_attempt_at")
      .limit(cleanupBatchSize)
      .forUpdate()
      .skipLocked()
      .execute();
    if (!due.length) return [];
    return tx
      .updateTable("media_cleanup_jobs")
      .set({
        lease_until: new Date(now.getTime() + cleanupLeaseMs),
        attempt_count: sql`attempt_count + 1`,
      })
      .where(
        "storage_key",
        "in",
        due.map(({ storage_key }) => storage_key),
      )
      .returning(["storage_key", "storage_backend", "attempt_count"])
      .execute();
  });
  if (!claimed.length) return;

  // A local restart must not restore an older image reference after its object is removed.
  await persistDatabase();
  await Promise.all(
    claimed.map(async (job) => {
      try {
        await removeMediaObject({
          storageKey: job.storage_key,
          storageBackend: job.storage_backend,
        });
      } catch {
        const retryMs = Math.min(
          3_600_000,
          30_000 * 2 ** Math.min(job.attempt_count - 1, 7),
        );
        await database
          .updateTable("media_cleanup_jobs")
          .set({ lease_until: null, next_attempt_at: new Date(Date.now() + retryMs) })
          .where("storage_key", "=", job.storage_key)
          .where("attempt_count", "=", job.attempt_count)
          .execute();
        return;
      }
      await database
        .deleteFrom("media_cleanup_jobs")
        .where("storage_key", "=", job.storage_key)
        .where("attempt_count", "=", job.attempt_count)
        .execute();
    }),
  );
  await persistDatabase();
}
