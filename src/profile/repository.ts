import "server-only";

import { randomUUID } from "node:crypto";
import { database, persistDatabase } from "../db/database";
import type { ProfileInput } from "./schema";

export type SessionUser = {
  id: string;
  name: string;
  email: string;
};

async function createDefaultProfile(user: SessionUser) {
  const result = await database
    .insertInto("profiles")
    .values({
      user_id: user.id,
      public_id: randomUUID(),
      display_name: user.name,
      location: null,
      time_zone: "UTC",
      preferred_locale: "en",
    })
    .onConflict((conflict) => conflict.column("user_id").doNothing())
    .executeTakeFirst();
  if (result.numInsertedOrUpdatedRows && result.numInsertedOrUpdatedRows > 0n) {
    await persistDatabase();
  }
}

export async function getOwnProfile(user: SessionUser) {
  await createDefaultProfile(user);
  const profile = await database
    .selectFrom("profiles")
    .leftJoin("artist_profiles", "artist_profiles.user_id", "profiles.user_id")
    .select([
      "profiles.public_id as publicId",
      "profiles.display_name as displayName",
      "profiles.location as location",
      "profiles.time_zone as timeZone",
      "profiles.preferred_locale as preferredLocale",
      "artist_profiles.artist_name as artistName",
      "artist_profiles.bio as bio",
    ])
    .where("profiles.user_id", "=", user.id)
    .executeTakeFirstOrThrow();

  return { email: user.email, ...profile };
}

export async function getPublicProfile(publicId: string) {
  return database
    .selectFrom("profiles")
    .leftJoin("artist_profiles", "artist_profiles.user_id", "profiles.user_id")
    .select([
      "profiles.public_id as publicId",
      "profiles.display_name as displayName",
      "profiles.location as location",
      "profiles.time_zone as timeZone",
      "profiles.preferred_locale as preferredLocale",
      "artist_profiles.artist_name as artistName",
      "artist_profiles.bio as bio",
    ])
    .where("profiles.public_id", "=", publicId)
    .executeTakeFirst();
}

export async function updateOwnProfile(user: SessionUser, input: ProfileInput) {
  await createDefaultProfile(user);
  await database.transaction().execute(async (transaction) => {
    const now = new Date();
    await transaction
      .updateTable("user")
      .set({ name: input.displayName, updatedAt: now })
      .where("id", "=", user.id)
      .executeTakeFirstOrThrow();
    await transaction
      .updateTable("profiles")
      .set({
        display_name: input.displayName,
        location: input.location,
        time_zone: input.timeZone,
        preferred_locale: input.preferredLocale,
        updated_at: now,
      })
      .where("user_id", "=", user.id)
      .executeTakeFirstOrThrow();
    await transaction
      .insertInto("artist_profiles")
      .values({
        user_id: user.id,
        artist_name: input.artistName,
        bio: input.bio,
      })
      .onConflict((conflict) =>
        conflict.column("user_id").doUpdateSet({
          artist_name: input.artistName,
          bio: input.bio,
          updated_at: now,
        }),
      )
      .execute();
  });
  await persistDatabase();

  return getOwnProfile({ ...user, name: input.displayName });
}

export async function getPresenceProfile(user: SessionUser) {
  const profile = await getOwnProfile(user);
  return { publicId: profile.publicId, displayName: profile.displayName };
}
