import { sql } from "kysely";
import { database } from "../db/database";
import { publicTrackMetadata, publicTrackRows } from "../tracks/public-query";
import { DISCOVERY_MAX_PAGE, DISCOVERY_PAGE_SIZE, type DiscoveryQuery } from "./query";

const artistName = sql<string>`coalesce(${sql.ref("artist_profiles.artist_name")}, ${sql.ref("profiles.display_name")})`;

function containsLiteral(value: string) {
  return `%${value.replace(/[\\%_]/g, "\\$&")}%`;
}

function pageResult<Item>(rows: Item[], page: number) {
  return {
    items: rows.slice(0, DISCOVERY_PAGE_SIZE),
    page,
    pageSize: DISCOVERY_PAGE_SIZE,
    hasNextPage: page < DISCOVERY_MAX_PAGE && rows.length > DISCOVERY_PAGE_SIZE,
  };
}

async function findPublicTracks({ q, page }: DiscoveryQuery, artistPublicId?: string) {
  let query = publicTrackMetadata(database);
  if (artistPublicId) query = query.where("profiles.public_id", "=", artistPublicId);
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

function publicArtists() {
  return database
    .selectFrom("profiles")
    .leftJoin("artist_profiles", "artist_profiles.user_id", "profiles.user_id")
    .select([
      "profiles.public_id as publicId",
      "profiles.display_name as displayName",
      "artist_profiles.artist_name as artistName",
      "artist_profiles.bio as bio",
    ])
    .where(({ eb, exists, or }) =>
      or([
        eb("artist_profiles.artist_name", "is not", null),
        exists(
          publicTrackRows(database)
            .select("tracks.id")
            .where("tracks.user_id", "=", eb.ref("profiles.user_id")),
        ),
      ]),
    );
}

export async function listPublicArtists({ q, page }: DiscoveryQuery) {
  let query = publicArtists();
  if (q) query = query.where(artistName, "ilike", containsLiteral(q));
  const artists = await query
    .orderBy(sql<string>`lower(${artistName})`, "asc")
    .orderBy("profiles.public_id", "asc")
    .limit(DISCOVERY_PAGE_SIZE + 1)
    .offset((page - 1) * DISCOVERY_PAGE_SIZE)
    .execute();
  return pageResult(artists, page);
}

export function getDiscoveryArtist(publicId: string) {
  return publicArtists().where("profiles.public_id", "=", publicId).executeTakeFirst();
}
