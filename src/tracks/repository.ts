import "server-only";
import { randomUUID } from "node:crypto";
import { database, persistDatabase } from "../db/database";
import { lockCommunityShowcase } from "../showcase/lifecycle";
import { publicTrackMetadata } from "./public-query";
import type { TrackInput, TrackUploadIntentInput } from "./schema";

export type TrackOwner = { id: string };

export async function createTrackUploadIntent(
  user: TrackOwner,
  input: TrackUploadIntentInput & { storageKey: string; expiresAt: Date },
) {
  const id = randomUUID();
  await database
    .insertInto("track_upload_intents")
    .values({
      id,
      user_id: user.id,
      storage_key: input.storageKey,
      original_filename: input.filename,
      declared_mime_type: input.mimeType,
      file_size: input.fileSize,
      title: input.title,
      description: input.description || null,
      content_type: input.contentType,
      rights_confirmed: true,
      expires_at: input.expiresAt,
    })
    .executeTakeFirstOrThrow();
  await persistDatabase();
  return id;
}

export async function getOwnedTrackUploadIntent(user: TrackOwner, id: string) {
  return database
    .selectFrom("track_upload_intents")
    .selectAll()
    .where("id", "=", id)
    .where("user_id", "=", user.id)
    .executeTakeFirst();
}

export async function deleteTrackUploadIntent(user: TrackOwner, id: string) {
  const deleted = await database
    .deleteFrom("track_upload_intents")
    .where("id", "=", id)
    .where("user_id", "=", user.id)
    .returning("storage_key")
    .executeTakeFirst();
  if (deleted) await persistDatabase();
  return deleted?.storage_key ?? null;
}

export async function deleteExpiredTrackUploadIntents(now = new Date()) {
  const deleted = await database
    .deleteFrom("track_upload_intents")
    .where("expires_at", "<=", now)
    .returning("storage_key")
    .execute();
  if (deleted.length) await persistDatabase();
  return deleted.map((entry) => entry.storage_key);
}

export async function finalizeTrackUpload(
  user: TrackOwner,
  intentId: string,
  audio: {
    mimeType: "audio/mpeg" | "audio/wav";
    durationSeconds: number;
  },
) {
  const publicId = await database.transaction().execute(async (transaction) => {
    const intent = await transaction
      .deleteFrom("track_upload_intents")
      .where("id", "=", intentId)
      .where("user_id", "=", user.id)
      .where("expires_at", ">", new Date())
      .returningAll()
      .executeTakeFirst();
    if (!intent) return null;
    const publicId = randomUUID();
    await transaction
      .insertInto("tracks")
      .values({
        id: randomUUID(),
        public_id: publicId,
        user_id: user.id,
        title: intent.title,
        description: intent.description,
        original_filename: intent.original_filename,
        storage_key: intent.storage_key,
        mime_type: audio.mimeType,
        file_size: intent.file_size,
        duration_seconds: audio.durationSeconds,
        content_type: intent.content_type,
        rights_confirmed: true,
        active: true,
      })
      .executeTakeFirstOrThrow();
    return publicId;
  });
  if (publicId) await persistDatabase();
  return publicId;
}

export async function listOwnTracks(user: TrackOwner) {
  return database
    .selectFrom("tracks")
    .select([
      "public_id as publicId",
      "title",
      "description",
      "original_filename as filename",
      "mime_type as mimeType",
      "file_size as fileSize",
      "duration_seconds as durationSeconds",
      "content_type as contentType",
      "rights_confirmed as rightsConfirmed",
      "rights_withdrawn_at as rightsWithdrawnAt",
      "rights_blocked_at as rightsBlockedAt",
      "active",
      "created_at as createdAt",
      "updated_at as updatedAt",
    ])
    .where("user_id", "=", user.id)
    .orderBy("created_at", "desc")
    .execute();
}

export async function getPublicTrack(publicId: string) {
  return publicTrackMetadata(database)
    .where("tracks.public_id", "=", publicId)
    .executeTakeFirst();
}

export async function getOwnedTrackAudio(user: TrackOwner, publicId: string) {
  return database
    .selectFrom("tracks")
    .select([
      "public_id as publicId",
      "storage_key as storageKey",
      "mime_type as mimeType",
      "file_size as fileSize",
    ])
    .where("public_id", "=", publicId)
    .where("user_id", "=", user.id)
    .where("rights_withdrawn_at", "is", null)
    .where("rights_blocked_at", "is", null)
    .executeTakeFirst();
}

export async function createTrack(
  user: TrackOwner,
  input: TrackInput & {
    filename: string;
    storageKey: string;
    mimeType: "audio/mpeg" | "audio/wav";
    fileSize: number;
    durationSeconds: number;
  },
) {
  const row = await database
    .insertInto("tracks")
    .values({
      id: randomUUID(),
      public_id: randomUUID(),
      user_id: user.id,
      title: input.title,
      description: input.description || null,
      original_filename: input.filename.slice(0, 255),
      storage_key: input.storageKey,
      mime_type: input.mimeType,
      file_size: input.fileSize,
      duration_seconds: input.durationSeconds,
      content_type: input.contentType,
      rights_confirmed: true,
      active: true,
    })
    .returning("public_id")
    .executeTakeFirstOrThrow();
  await persistDatabase();
  return row.public_id;
}

export async function updateTrack(
  user: TrackOwner,
  publicId: string,
  input: {
    title: string;
    description?: string;
    contentType: "human" | "ai_assisted" | "ai_generated";
    rightsConfirmed: boolean;
    active?: boolean;
  },
) {
  const limitsTrackAvailability = !input.rightsConfirmed || input.active === false;
  const result = await database.transaction().execute(async (transaction) => {
    await lockCommunityShowcase(transaction);
    const track = await transaction
      .selectFrom("tracks")
      .select(["id", "rights_withdrawn_at", "rights_blocked_at"])
      .where("public_id", "=", publicId)
      .where("user_id", "=", user.id)
      .forUpdate()
      .executeTakeFirst();
    if (!track) return null;
    if (
      (track.rights_withdrawn_at || track.rights_blocked_at) &&
      (input.rightsConfirmed || input.active)
    )
      return { status: "rights-restricted" } as const;

    const now = new Date();
    if (limitsTrackAvailability) {
      const queued = await transaction
        .selectFrom("performances")
        .select("id")
        .where("track_id", "=", track.id)
        .where("status", "in", ["scheduled", "live"])
        .where("ends_at", ">", now)
        .executeTakeFirst();
      if (queued) return { status: "in-showcase" } as const;
    }

    const updated = await transaction
      .updateTable("tracks")
      .set({
        title: input.title,
        description: input.description || null,
        content_type: input.contentType,
        rights_confirmed: input.rightsConfirmed,
        ...(input.active === undefined ? {} : { active: input.active }),
        updated_at: now,
      })
      .where("id", "=", track.id)
      .returning("public_id")
      .executeTakeFirst();
    return updated
      ? ({ status: "updated", publicId: updated.public_id } as const)
      : null;
  });
  if (result?.status === "updated") await persistDatabase();
  return result;
}

export async function deleteTrack(user: TrackOwner, publicId: string) {
  const result = await database.transaction().execute(async (transaction) => {
    await lockCommunityShowcase(transaction);
    const track = await transaction
      .selectFrom("tracks")
      .select(["id", "storage_key as storageKey"])
      .where("public_id", "=", publicId)
      .where("user_id", "=", user.id)
      .forUpdate()
      .executeTakeFirst();
    if (!track) return null;

    const now = new Date();
    const scheduled = await transaction
      .selectFrom("performances")
      .select("id")
      .where("track_id", "=", track.id)
      .where("status", "in", ["scheduled", "live"])
      .where("ends_at", ">", now)
      .executeTakeFirst();
    if (scheduled) return { status: "in-showcase" } as const;

    await transaction
      .updateTable("performances")
      .set({ status: "completed", updated_at: now })
      .where("track_id", "=", track.id)
      .where("status", "in", ["scheduled", "live"])
      .where("ends_at", "<=", now)
      .execute();
    await transaction.deleteFrom("tracks").where("id", "=", track.id).execute();
    return { status: "deleted", storageKey: track.storageKey } as const;
  });
  if (result?.status === "deleted") await persistDatabase();
  return result;
}
