import "server-only";

import type { Kysely, Selectable } from "kysely";
import { database, persistDatabase } from "../db/database";
import type { Database, MediaUploadIntentTable } from "../db/types";
import { publicArtistRows } from "../discovery/repository";
import { publicTrackRows } from "../tracks/public-query";
import type { ArtworkKind } from "./artwork";
import type { MediaObject } from "./storage";

type MediaTarget = { kind: ArtworkKind; publicId: string };
type OwnedMediaTarget = MediaTarget & { ownerId: string };
type UploadIntent = Selectable<MediaUploadIntentTable>;
type ImageMetadata = {
  mimeType: "image/webp";
  width: number;
  height: number;
  byteSize: number;
};

const objectColumns = [
  "media_assets.storage_key as storageKey",
  "media_assets.storage_backend as storageBackend",
  "media_assets.byte_size as byteSize",
] as const;

export function getPublicArtwork({ kind, publicId }: MediaTarget) {
  const assets = database
    .selectFrom("media_assets")
    .select(objectColumns)
    .where("media_assets.kind", "=", kind)
    .where("media_assets.rights_confirmed", "=", true);
  if (kind === "track-cover") {
    const track = publicTrackRows(database)
      .select("tracks.id")
      .where("tracks.public_id", "=", publicId);
    return assets.where("track_id", "in", track).executeTakeFirst();
  }

  const artist = publicArtistRows(database)
    .select("profiles.user_id")
    .where("profiles.public_id", "=", publicId);
  return assets.where("profile_user_id", "in", artist).executeTakeFirst();
}

export function getOwnedArtwork({ kind, publicId, ownerId }: OwnedMediaTarget) {
  const assets = database
    .selectFrom("media_assets")
    .select(objectColumns)
    .where("media_assets.kind", "=", kind)
    .where("media_assets.owner_user_id", "=", ownerId);
  if (kind === "track-cover") {
    return assets
      .innerJoin("tracks", "tracks.id", "media_assets.track_id")
      .where("tracks.public_id", "=", publicId)
      .executeTakeFirst();
  }

  return assets
    .innerJoin("profiles", "profiles.user_id", "media_assets.profile_user_id")
    .where("profiles.public_id", "=", publicId)
    .executeTakeFirst();
}

async function resolveOwnedTarget(
  connection: Kysely<Database>,
  { kind, publicId, ownerId }: OwnedMediaTarget,
  lock = false,
) {
  if (kind === "track-cover") {
    const query = connection
      .selectFrom("tracks")
      .select("id")
      .where("public_id", "=", publicId)
      .where("user_id", "=", ownerId);
    const track = await (lock ? query.forUpdate() : query).executeTakeFirst();
    return track ? { profile_user_id: null, track_id: track.id } : null;
  }

  const query = connection
    .selectFrom("profiles")
    .select("user_id")
    .where("public_id", "=", publicId)
    .where("user_id", "=", ownerId);
  const profile = await (lock ? query.forUpdate() : query).executeTakeFirst();
  return profile ? { profile_user_id: profile.user_id, track_id: null } : null;
}

export function getOwnedMediaTarget(target: OwnedMediaTarget) {
  return resolveOwnedTarget(database, target);
}

function cleanupValues(object: MediaObject, nextAttemptAt: Date) {
  return {
    storage_key: object.storageKey,
    storage_backend: object.storageBackend,
    next_attempt_at: nextAttemptAt,
    lease_until: null,
  };
}

export async function reserveMediaCandidate(object: MediaObject, expiresAt: Date) {
  await database
    .insertInto("media_cleanup_jobs")
    .values(cleanupValues(object, expiresAt))
    .execute();
  await persistDatabase();
}

export async function abandonMediaCandidate(object: MediaObject) {
  // A committed publication consumes its reservation. Never delete the object directly on error.
  const updated = await database
    .updateTable("media_cleanup_jobs")
    .set({ next_attempt_at: new Date() })
    .where("storage_key", "=", object.storageKey)
    .where("attempt_count", "=", 0)
    .where("lease_until", "is", null)
    .executeTakeFirst();
  if (updated.numUpdatedRows > 0n) await persistDatabase();
}

export async function reserveMediaUpload(
  target: OwnedMediaTarget,
  object: MediaObject,
  intent: Pick<UploadIntent, "id" | "content_type" | "byte_size" | "expires_at">,
  cleanupAfter: Date,
) {
  const result = await database.transaction().execute(async (tx) => {
    if (!(await resolveOwnedTarget(tx, target, true))) return false;
    await tx
      .insertInto("media_cleanup_jobs")
      .values(cleanupValues(object, cleanupAfter))
      .execute();
    await tx
      .insertInto("media_upload_intents")
      .values({
        ...intent,
        owner_user_id: target.ownerId,
        target_public_id: target.publicId,
        kind: target.kind,
        storage_key: object.storageKey,
        rights_confirmed: true,
      })
      .execute();
    return true;
  });
  if (result) await persistDatabase();
  return result;
}

function mediaIntentQuery(
  connection: Kysely<Database>,
  target: OwnedMediaTarget,
  id: string,
) {
  return connection
    .selectFrom("media_upload_intents")
    .selectAll()
    .where("id", "=", id)
    .where("owner_user_id", "=", target.ownerId)
    .where("target_public_id", "=", target.publicId)
    .where("kind", "=", target.kind)
    .where("rights_confirmed", "=", true);
}

export function getMediaUpload(target: OwnedMediaTarget, id: string) {
  return mediaIntentQuery(database, target, id).executeTakeFirst();
}

export async function publishArtwork(
  target: OwnedMediaTarget,
  object: MediaObject,
  metadata: ImageMetadata,
  write: () => Promise<void>,
  intentId?: string,
) {
  const result = await database.transaction().execute(async (tx) => {
    const candidate = await tx
      .selectFrom("media_cleanup_jobs")
      .select("storage_key")
      .where("storage_key", "=", object.storageKey)
      .where("storage_backend", "=", object.storageBackend)
      .where("next_attempt_at", ">", new Date())
      .where("lease_until", "is", null)
      .where("attempt_count", "=", 0)
      .forUpdate()
      .executeTakeFirst();
    if (!candidate) return "conflict";

    const owned = await resolveOwnedTarget(tx, target, true);
    if (!owned) return "not-found";
    if (intentId) {
      const intent = await mediaIntentQuery(tx, target, intentId)
        .where("expires_at", ">", new Date())
        .forUpdate()
        .executeTakeFirst();
      if (!intent) return "conflict";
    }

    // Lock the reservation through the write and reference swap so cleanup cannot reclaim it.
    await write();
    const media = {
      storage_key: object.storageKey,
      storage_backend: object.storageBackend,
      mime_type: metadata.mimeType,
      byte_size: metadata.byteSize,
      width: metadata.width,
      height: metadata.height,
      rights_confirmed: true,
      created_at: new Date(),
    };

    await tx
      .insertInto("media_assets")
      .values({ ...media, ...owned, kind: target.kind, owner_user_id: target.ownerId })
      .onConflict((conflict) =>
        conflict
          .columns(["kind", owned.track_id ? "track_id" : "profile_user_id"])
          .doUpdateSet(media),
      )
      .execute();
    await tx
      .deleteFrom("media_cleanup_jobs")
      .where("storage_key", "=", object.storageKey)
      .execute();
    if (intentId)
      await tx.deleteFrom("media_upload_intents").where("id", "=", intentId).execute();
    return "published";
  });
  if (result === "published") await persistDatabase();
  return result;
}

export async function removeArtwork(target: OwnedMediaTarget) {
  const result = await database.transaction().execute(async (tx) => {
    const owned = await resolveOwnedTarget(tx, target, true);
    if (!owned) return null;
    const removal = tx.deleteFrom("media_assets").where("kind", "=", target.kind);
    if (owned.track_id)
      return removal.where("track_id", "=", owned.track_id).executeTakeFirst();
    return removal
      .where("profile_user_id", "=", owned.profile_user_id)
      .executeTakeFirst();
  });
  if (result?.numDeletedRows) await persistDatabase();
  return result !== null;
}
