import "server-only";

import { database } from "../db/database";
import { publicArtistRows } from "../discovery/repository";
import { publicTrackRows } from "../tracks/public-query";

type ArtworkKind = "artist-avatar" | "artist-banner" | "track-cover";

export function publicArtworkHref(kind: ArtworkKind, publicId: string) {
  return `/api/media/${kind}/${encodeURIComponent(publicId)}`;
}

export type PublicArtworkLookup = (
  kind: ArtworkKind,
  publicId: string,
) => string | null;

export async function getPublicArtwork({
  artists = [],
  tracks = [],
}: {
  artists?: string[];
  tracks?: string[];
}): Promise<PublicArtworkLookup> {
  const [artistArt, trackArt] = await Promise.all([
    artists.length
      ? publicArtistRows(database)
          .innerJoin("media_assets", "media_assets.profile_user_id", "profiles.user_id")
          .select(["profiles.public_id as publicId", "media_assets.kind"])
          .where("profiles.public_id", "in", artists)
          .where("media_assets.kind", "in", ["artist-avatar", "artist-banner"])
          .where("media_assets.rights_confirmed", "=", true)
          .execute()
          .catch(() => [])
      : [],
    tracks.length
      ? publicTrackRows(database)
          .innerJoin("media_assets", "media_assets.track_id", "tracks.id")
          .select(["tracks.public_id as publicId", "media_assets.kind"])
          .where("tracks.public_id", "in", tracks)
          .where("media_assets.kind", "=", "track-cover")
          .where("media_assets.rights_confirmed", "=", true)
          .execute()
          .catch(() => [])
      : [],
  ]);

  const available = new Set(
    [...artistArt, ...trackArt].map(({ kind, publicId }) =>
      publicArtworkHref(kind, publicId),
    ),
  );
  return (kind, publicId) => {
    const href = publicArtworkHref(kind, publicId);
    return available.has(href) ? href : null;
  };
}
