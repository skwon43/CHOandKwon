import { type Kysely, sql } from "kysely";
import { database } from "../db/database";
import type { Database } from "../db/types";
import { spotlightReady } from "../profile/spotlight-ready";
import { publicTrackMetadata, publicTrackRows } from "../tracks/public-query";
import { DISCOVERY_PAGE_SIZE, type DiscoveryQuery, pageResult } from "./query";

const artistName = sql<string>`coalesce(${sql.ref("artist_profiles.artist_name")}, ${sql.ref("profiles.display_name")})`;

function containsLiteral(value: string) {
  return `%${value.replace(/[\\%_]/g, "\\$&")}%`;
}

async function findPublicTracks({ q, page }: DiscoveryQuery, artistPublicId?: string) {
  let query = publicTrackMetadata(database);
  if (artistPublicId) {
    query = query.where("profiles.public_id", "=", artistPublicId);
    if (await spotlightReady())
      query = query.orderBy(
        sql`case when tracks.public_id=artist_profiles.featured_track_id then 0 else 1 end`,
      );
  }
  if (q) {
    const pattern = containsLiteral(q);
    query = query.where(({ eb, or }) =>
      or([eb("tracks.title", "ilike", pattern), eb(artistName, "ilike", pattern)]),
    );
  }
  const tracks = await query
    .orderBy("tracks.created_at", "desc")
    .orderBy("tracks.public_id", "asc")
    .limit(DISCOVERY_PAGE_SIZE + 1)
    .offset((page - 1) * DISCOVERY_PAGE_SIZE)
    .execute();
  return pageResult(tracks, page);
}

export function listPublicTracks(query: DiscoveryQuery) {
  return findPublicTracks(query);
}

export function listPublicArtistTracks(publicId: string, query: DiscoveryQuery) {
  return findPublicTracks(query, publicId);
}

export function publicArtistRows(connection: Kysely<Database>) {
  return connection
    .selectFrom("profiles")
    .leftJoin("artist_profiles", "artist_profiles.user_id", "profiles.user_id")
    .where(({ eb, exists, or }) =>
      or([
        eb("artist_profiles.artist_name", "is not", null),
        exists(
          publicTrackRows(connection)
            .select("tracks.id")
            .where("tracks.user_id", "=", eb.ref("profiles.user_id")),
        ),
      ]),
    );
}

export function publicArtistMetadata(connection: Kysely<Database>) {
  return publicArtistRows(connection).select([
    "profiles.public_id as publicId",
    "profiles.display_name as displayName",
    "artist_profiles.artist_name as artistName",
    "artist_profiles.bio as bio",
  ]);
}

export async function listPublicArtists({ q, page }: DiscoveryQuery) {
  let query = publicArtistMetadata(database);
  if (q) query = query.where(artistName, "ilike", containsLiteral(q));
  const artists = await query
    .orderBy(sql<string>`lower(${artistName})`, "asc")
    .orderBy("profiles.public_id", "asc")
    .limit(DISCOVERY_PAGE_SIZE + 1)
    .offset((page - 1) * DISCOVERY_PAGE_SIZE)
    .execute();
  return pageResult(artists, page);
}

export async function getDiscoveryArtist(publicId: string) {
  if (!(await spotlightReady())) {
    const basic = await publicArtistMetadata(database)
      .where("profiles.public_id", "=", publicId)
      .executeTakeFirst();
    return basic
      ? {
          ...basic,
          genre: undefined,
          featuredTitle: undefined,
          featuredTrackId: undefined,
          instagram: undefined,
          youtube: undefined,
          soundcloud: undefined,
        }
      : undefined;
  }
  return publicArtistMetadata(database)
    .leftJoin("tracks as pick", (join) =>
      join
        .onRef("pick.public_id", "=", "artist_profiles.featured_track_id")
        .onRef("pick.user_id", "=", "profiles.user_id")
        .on("pick.active", "=", true)
        .on("pick.rights_confirmed", "=", true)
        .on("pick.rights_blocked_at", "is", null)
        .on("pick.rights_withdrawn_at", "is", null),
    )
    .select([
      "artist_profiles.genre as genre",
      "artist_profiles.instagram_handle as instagram",
      "artist_profiles.youtube_handle as youtube",
      "artist_profiles.soundcloud_handle as soundcloud",
      "pick.title as featuredTitle",
      "pick.public_id as featuredTrackId",
    ])
    .where("profiles.public_id", "=", publicId)
    .executeTakeFirst();
}
