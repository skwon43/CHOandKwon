import "server-only";
import { randomUUID } from "node:crypto";
import { database, persistDatabase } from "../db/database";
import type { TrackInput } from "./schema";

export type TrackOwner = { id: string };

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
      "active",
      "created_at as createdAt",
      "updated_at as updatedAt",
    ])
    .where("user_id", "=", user.id)
    .orderBy("created_at", "desc")
    .execute();
}

export async function getPublicTrack(publicId: string) {
  return database
    .selectFrom("tracks")
    .innerJoin("profiles", "profiles.user_id", "tracks.user_id")
    .leftJoin("artist_profiles", "artist_profiles.user_id", "tracks.user_id")
    .select([
      "tracks.public_id as publicId",
      "tracks.title",
      "tracks.description",
      "tracks.duration_seconds as durationSeconds",
      "tracks.content_type as contentType",
      "profiles.public_id as ownerPublicId",
      "profiles.display_name as ownerDisplayName",
      "artist_profiles.artist_name as artistName",
    ])
    .where("tracks.public_id", "=", publicId)
    .where("tracks.active", "=", true)
    .where("tracks.rights_confirmed", "=", true)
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
  const updated = await database
    .updateTable("tracks")
    .set({
      title: input.title,
      description: input.description || null,
      content_type: input.contentType,
      rights_confirmed: input.rightsConfirmed,
      ...(input.active === undefined ? {} : { active: input.active }),
      updated_at: new Date(),
    })
    .where("public_id", "=", publicId)
    .where("user_id", "=", user.id)
    .returning("public_id")
    .executeTakeFirst();
  if (!updated) return null;
  await persistDatabase();
  return updated.public_id;
}

export async function deleteTrack(user: TrackOwner, publicId: string) {
  const deleted = await database
    .deleteFrom("tracks")
    .where("public_id", "=", publicId)
    .where("user_id", "=", user.id)
    .returning("storage_key")
    .executeTakeFirst();
  if (!deleted) return null;
  await persistDatabase();
  return deleted.storage_key;
}
