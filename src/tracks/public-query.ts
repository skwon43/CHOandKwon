import type { Kysely } from "kysely";
import type { Database } from "../db/types";

export function publicTrackRows(connection: Kysely<Database>) {
  return connection
    .selectFrom("tracks")
    .where("tracks.active", "=", true)
    .where("tracks.rights_confirmed", "=", true);
}

export function publicTrackMetadata(connection: Kysely<Database>) {
  return publicTrackRows(connection)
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
    ]);
}
