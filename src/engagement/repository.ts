import { database, persistDatabase } from "../db/database";
import { DISCOVERY_PAGE_SIZE, pageResult } from "../discovery/query";
import { publicArtistMetadata } from "../discovery/repository";
import { publicTrackMetadata } from "../tracks/public-query";

// Count retained relationships created while this artist was on stage, not tap events.
export async function setFollowerCount(
  userId: string,
  publicId: string,
  now = new Date(),
) {
  const row = await database
    .selectFrom("performances as show")
    .where("show.artist_user_id", "=", userId)
    .where("show.public_id", "=", publicId)
    .where("show.starts_at", "<=", now)
    .where("show.status", "in", ["scheduled", "live", "completed"])
    .select(({ selectFrom }) =>
      selectFrom("artist_follows as follows")
        .whereRef("follows.artist_user_id", "=", "show.artist_user_id")
        .whereRef("follows.created_at", ">=", "show.starts_at")
        .whereRef("follows.created_at", "<", "show.ends_at")
        .where("follows.created_at", "<=", now)
        .select(({ fn }) => fn.countAll().as("count"))
        .as("newFollowers"),
    )
    .executeTakeFirst();
  return row ? Number(row.newFollowers) : null;
}

type FollowResult = "followed" | "self" | "not-found";

export async function followArtist(userId: string, publicId: string) {
  const result = await database
    .transaction()
    .execute<FollowResult>(async (transaction) => {
      const profile = await transaction
        .selectFrom("profiles")
        .select("user_id")
        .where("public_id", "=", publicId)
        .forShare()
        .executeTakeFirst();
      if (!profile) return "not-found";
      if (profile.user_id === userId) return "self";

      const artist = await publicArtistMetadata(transaction)
        .clearSelect()
        .select("profiles.user_id")
        .where("profiles.public_id", "=", publicId)
        .executeTakeFirst();
      if (!artist) return "not-found";

      await transaction
        .insertInto("artist_follows")
        .values({ follower_user_id: userId, artist_user_id: artist.user_id })
        .onConflict((conflict) =>
          conflict.columns(["follower_user_id", "artist_user_id"]).doNothing(),
        )
        .execute();
      return "followed";
    });
  if (result === "followed") await persistDatabase();
  return result;
}

export async function unfollowArtist(userId: string, publicId: string) {
  await database
    .deleteFrom("artist_follows")
    .where("follower_user_id", "=", userId)
    .where("artist_user_id", "=", (eb) =>
      eb.selectFrom("profiles").select("user_id").where("public_id", "=", publicId),
    )
    .execute();
  await persistDatabase();
}

export async function saveTrack(userId: string, publicId: string) {
  const saved = await database.transaction().execute(async (transaction) => {
    const track = await publicTrackMetadata(transaction)
      .clearSelect()
      .select("tracks.id")
      .where("tracks.public_id", "=", publicId)
      .forShare("tracks")
      .executeTakeFirst();
    if (!track) return false;

    await transaction
      .insertInto("saved_tracks")
      .values({ user_id: userId, track_id: track.id })
      .onConflict((conflict) => conflict.columns(["user_id", "track_id"]).doNothing())
      .execute();
    return true;
  });
  if (saved) await persistDatabase();
  return saved;
}

export async function unsaveTrack(userId: string, publicId: string) {
  await database
    .deleteFrom("saved_tracks")
    .where("user_id", "=", userId)
    .where("track_id", "=", (eb) =>
      eb.selectFrom("tracks").select("id").where("public_id", "=", publicId),
    )
    .execute();
  await persistDatabase();
}

export async function listFollowedArtists(userId: string, page: number) {
  const artists = await publicArtistMetadata(database)
    .innerJoin("artist_follows", "artist_follows.artist_user_id", "profiles.user_id")
    .where("artist_follows.follower_user_id", "=", userId)
    .orderBy("artist_follows.created_at", "desc")
    .orderBy("artist_follows.artist_user_id", "asc")
    .limit(DISCOVERY_PAGE_SIZE + 1)
    .offset((page - 1) * DISCOVERY_PAGE_SIZE)
    .execute();
  return pageResult(artists, page);
}

function ownPublicSavedTracks(userId: string) {
  return publicTrackMetadata(database)
    .innerJoin("saved_tracks", "saved_tracks.track_id", "tracks.id")
    .where("saved_tracks.user_id", "=", userId);
}

export async function listSavedTracks(userId: string, page: number) {
  const tracks = await ownPublicSavedTracks(userId)
    .orderBy("saved_tracks.created_at", "desc")
    .orderBy("saved_tracks.track_id", "asc")
    .limit(DISCOVERY_PAGE_SIZE + 1)
    .offset((page - 1) * DISCOVERY_PAGE_SIZE)
    .execute();
  return pageResult(tracks, page);
}

export async function getEngagementState(
  userId: string,
  {
    artistPublicIds = [],
    trackPublicIds = [],
  }: { artistPublicIds?: readonly string[]; trackPublicIds?: readonly string[] },
) {
  const [artists, tracks] = await Promise.all([
    artistPublicIds.length
      ? publicArtistMetadata(database)
          .leftJoin("artist_follows", (join) =>
            join
              .onRef("artist_follows.artist_user_id", "=", "profiles.user_id")
              .on("artist_follows.follower_user_id", "=", userId),
          )
          .clearSelect()
          .select("profiles.public_id as publicId")
          .select((eb) => [
            eb("profiles.user_id", "=", userId).as("isOwn"),
            eb("artist_follows.follower_user_id", "is not", null).as("isFollowed"),
          ])
          .where("profiles.public_id", "in", artistPublicIds)
          .where(({ eb, or }) =>
            or([
              eb("profiles.user_id", "=", userId),
              eb("artist_follows.follower_user_id", "is not", null),
            ]),
          )
          .execute()
      : [],
    trackPublicIds.length
      ? ownPublicSavedTracks(userId)
          .clearSelect()
          .select("tracks.public_id as publicId")
          .where("tracks.public_id", "in", trackPublicIds)
          .execute()
      : [],
  ]);

  return {
    followedArtistIds: artists
      .filter((artist) => artist.isFollowed)
      .map(({ publicId }) => publicId),
    ownArtistPublicId: artists.find((artist) => artist.isOwn)?.publicId ?? null,
    savedTrackIds: tracks.map(({ publicId }) => publicId),
  };
}
