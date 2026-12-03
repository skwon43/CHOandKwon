import { randomUUID } from "node:crypto";
import { readdir, readFile } from "node:fs/promises";
import { sql } from "kysely";
import { afterAll, describe, expect, test, vi } from "vitest";
import {
  DELETE as deleteFollow,
  GET as getFollow,
  PUT as putFollow,
} from "../src/app/api/engagement/follows/[publicId]/route";
import { GET as getFollows } from "../src/app/api/engagement/follows/route";
import {
  DELETE as deleteSavedTrack,
  GET as getSavedTrack,
  PUT as putSavedTrack,
} from "../src/app/api/engagement/saved-tracks/[publicId]/route";
import { GET as getSavedTracks } from "../src/app/api/engagement/saved-tracks/route";
import { database } from "../src/db/database";
import { getEngagementState } from "../src/engagement/repository";

vi.mock("../src/db/database", async () => {
  const { PGlite } = await import("@electric-sql/pglite");
  const { Kysely, PGliteDialect } = await import("kysely");
  const pglite = new PGlite();
  await pglite.exec(`
    CREATE ROLE anon;
    CREATE ROLE authenticated;
    ALTER DEFAULT PRIVILEGES IN SCHEMA public GRANT ALL ON TABLES TO anon, authenticated;
  `);
  const folder = "src/db/migrations";
  for (const file of (await readdir(folder))
    .filter((name) => name.endsWith(".sql"))
    .sort()) {
    await pglite.exec(await readFile(`${folder}/${file}`, "utf8"));
  }
  return {
    database: new Kysely({ dialect: new PGliteDialect({ pglite }) }),
    persistDatabase: async () => {},
  };
});

vi.mock("../src/auth/server", () => ({
  getSession: async (headers: Headers) => {
    const id = headers.get("x-test-user");
    return id ? { user: { id } } : null;
  },
}));

afterAll(() => database.destroy());

async function addAccount(artistName?: string) {
  const userId = randomUUID();
  const publicId = randomUUID();
  const now = new Date();
  await database
    .insertInto("user")
    .values({
      id: userId,
      name: "Listener",
      email: `${userId}@example.test`,
      emailVerified: false,
      image: null,
      createdAt: now,
      updatedAt: now,
    })
    .execute();
  await database
    .insertInto("profiles")
    .values({
      user_id: userId,
      public_id: publicId,
      display_name: "Public display name",
      location: null,
      time_zone: "UTC",
      preferred_locale: "en",
    })
    .execute();
  if (artistName) {
    await database
      .insertInto("artist_profiles")
      .values({ user_id: userId, artist_name: artistName, bio: "Public artist bio" })
      .execute();
  }
  return { userId, publicId };
}

async function addTrack(
  userId: string,
  options: { active?: boolean; rightsConfirmed?: boolean } = {},
) {
  const id = randomUUID();
  const publicId = randomUUID();
  await database
    .insertInto("tracks")
    .values({
      id,
      public_id: publicId,
      user_id: userId,
      title: "Published track",
      description: "Published description",
      original_filename: "private.wav",
      storage_key: `private/${id}.wav`,
      mime_type: "audio/wav",
      file_size: 1,
      duration_seconds: 12.5,
      content_type: "human",
      rights_confirmed: options.rightsConfirmed ?? true,
      active: options.active ?? true,
    })
    .execute();
  return { id, publicId };
}

function request(
  path: string,
  options: { userId?: string; method?: string; origin?: string; body?: object } = {},
) {
  const headers = new Headers();
  if (options.userId) headers.set("x-test-user", options.userId);
  if (options.origin) headers.set("origin", options.origin);
  return new Request(`http://localhost/api/engagement/${path}`, {
    method: options.method,
    headers,
    ...(options.body ? { body: JSON.stringify(options.body) } : {}),
  });
}

function context(publicId: string) {
  return { params: Promise.resolve({ publicId }) };
}

describe("private engagement routes", () => {
  test("requires authentication for lists and item methods and rejects foreign origins", async () => {
    const publicId = randomUUID();
    const calls = await Promise.all([
      getFollows(request("follows")),
      getSavedTracks(request("saved-tracks")),
      getFollow(request("follows/id"), context(publicId)),
      putFollow(request("follows/id", { method: "PUT" }), context(publicId)),
      deleteFollow(request("follows/id", { method: "DELETE" }), context(publicId)),
      getSavedTrack(request("saved-tracks/id"), context(publicId)),
      putSavedTrack(request("saved-tracks/id", { method: "PUT" }), context(publicId)),
      deleteSavedTrack(
        request("saved-tracks/id", { method: "DELETE" }),
        context(publicId),
      ),
    ]);
    for (const response of calls) {
      expect(response.status).toBe(401);
      expect(response.headers.get("cache-control")).toBe("private, no-store");
    }

    const user = await addAccount();
    const foreign = await putFollow(
      request("follows/id", {
        method: "PUT",
        userId: user.userId,
        origin: "https://untrusted.test",
      }),
      context(publicId),
    );
    expect(foreign.status).toBe(403);
    expect(foreign.headers.get("cache-control")).toBe("private, no-store");
    const invalidPage = await getFollows(
      request("follows?page=1&page=2", { userId: user.userId }),
    );
    expect(invalidPage.status).toBe(400);
    const invalidId = await getSavedTrack(
      request("saved-tracks/id", { userId: user.userId }),
      context("invalid"),
    );
    expect(invalidId.status).toBe(400);
  });

  test("deduplicates a concurrent follow, preserves the relation across a rename and isolates the library by account", async () => {
    const follower = await addAccount("Listener alias");
    const stranger = await addAccount();
    const artist = await addAccount("Artist before rename");
    const write = () =>
      putFollow(
        request("follows/id", {
          method: "PUT",
          userId: follower.userId,
          origin: "http://localhost",
          body: { userId: stranger.userId },
        }),
        context(artist.publicId),
      );
    for (const response of await Promise.all([write(), write()])) {
      expect(response.status).toBe(200);
      expect(response.headers.get("cache-control")).toBe("private, no-store");
      expect(await response.json()).toEqual({ following: true });
    }
    const rows = await database
      .selectFrom("artist_follows")
      .selectAll()
      .where("artist_user_id", "=", artist.userId)
      .execute();
    expect(rows.map((row) => row.follower_user_id)).toEqual([follower.userId]);

    await database
      .updateTable("artist_profiles")
      .set({ artist_name: "Artist after rename" })
      .where("user_id", "=", artist.userId)
      .execute();
    const list = await getFollows(request("follows", { userId: follower.userId }));
    expect(await list.json()).toEqual({
      items: [
        {
          publicId: artist.publicId,
          displayName: "Public display name",
          artistName: "Artist after rename",
          bio: "Public artist bio",
        },
      ],
      page: 1,
      pageSize: 20,
      hasNextPage: false,
    });
    const strangersList = await getFollows(
      request("follows", { userId: stranger.userId }),
    );
    expect((await strangersList.json()).items).toEqual([]);
    const strangersState = await getFollow(
      request("follows/id", { userId: stranger.userId }),
      context(artist.publicId),
    );
    expect(await strangersState.json()).toEqual({ following: false });

    const batched = await getEngagementState(follower.userId, {
      artistPublicIds: [follower.publicId, artist.publicId, stranger.publicId],
    });
    expect(batched).toEqual({
      followedArtistIds: [artist.publicId],
      ownArtistPublicId: follower.publicId,
      savedTrackIds: [],
    });
    const remove = () =>
      deleteFollow(
        request("follows/id", { method: "DELETE", userId: follower.userId }),
        context(artist.publicId),
      );
    for (const response of await Promise.all([remove(), remove()])) {
      expect(response.status).toBe(200);
      expect(await response.json()).toEqual({ following: false });
    }
  });

  test("rejects self-follow and unavailable targets and removes relations on target profile deletion", async () => {
    const follower = await addAccount();
    const artist = await addAccount("Artist to remove");
    const ordinary = await addAccount();
    const write = (publicId: string) =>
      putFollow(
        request("follows/id", { method: "PUT", userId: follower.userId }),
        context(publicId),
      );
    const self = await write(follower.publicId);
    expect(self.status).toBe(400);
    expect((await self.json()).code).toBe("SELF_FOLLOW");
    expect((await write(ordinary.publicId)).status).toBe(404);
    expect((await write(randomUUID())).status).toBe(404);
    expect((await write(artist.publicId)).status).toBe(200);

    await database
      .deleteFrom("profiles")
      .where("user_id", "=", artist.userId)
      .execute();
    expect(
      await database
        .selectFrom("artist_follows")
        .selectAll()
        .where("artist_user_id", "=", artist.userId)
        .execute(),
    ).toEqual([]);
  });

  test("deduplicates concurrent saves, hides private tracks and restores saved state on republication", async () => {
    const listener = await addAccount();
    const stranger = await addAccount();
    const artist = await addAccount("Public artist");
    const track = await addTrack(artist.userId);
    const inactive = await addTrack(artist.userId, { active: false });
    const write = (publicId: string) =>
      putSavedTrack(
        request("saved-tracks/id", { method: "PUT", userId: listener.userId }),
        context(publicId),
      );
    const state = (userId = listener.userId) =>
      getSavedTrack(request("saved-tracks/id", { userId }), context(track.publicId));
    const savedList = async () =>
      (
        await getSavedTracks(request("saved-tracks", { userId: listener.userId }))
      ).json();

    expect((await write(inactive.publicId)).status).toBe(404);
    for (const response of await Promise.all([
      write(track.publicId),
      write(track.publicId),
    ])) {
      expect(response.status).toBe(200);
      expect(await response.json()).toEqual({ saved: true });
    }
    expect(await (await state(stranger.userId)).json()).toEqual({ saved: false });
    expect((await savedList()).items).toEqual([
      {
        publicId: track.publicId,
        title: "Published track",
        description: "Published description",
        durationSeconds: 12.5,
        contentType: "human",
        ownerPublicId: artist.publicId,
        ownerDisplayName: "Public display name",
        artistName: "Public artist",
      },
    ]);
    expect(
      await database
        .selectFrom("saved_tracks")
        .select("track_id")
        .where("user_id", "=", listener.userId)
        .execute(),
    ).toEqual([{ track_id: track.id }]);

    for (const flag of ["active", "rights_confirmed"] as const) {
      await database
        .updateTable("tracks")
        .set({ [flag]: false })
        .where("id", "=", track.id)
        .execute();
      expect((await savedList()).items).toEqual([]);
      expect(await (await state()).json()).toEqual({ saved: false });
      expect((await write(track.publicId)).status).toBe(404);
      await database
        .updateTable("tracks")
        .set({ [flag]: true })
        .where("id", "=", track.id)
        .execute();
      expect(await (await state()).json()).toEqual({ saved: true });
    }

    await database.deleteFrom("tracks").where("id", "=", track.id).execute();
    expect((await savedList()).items).toEqual([]);
    expect(
      await database
        .selectFrom("saved_tracks")
        .selectAll()
        .where("track_id", "=", track.id)
        .execute(),
    ).toEqual([]);
    const deleted = await deleteSavedTrack(
      request("saved-tracks/id", { method: "DELETE", userId: listener.userId }),
      context(track.publicId),
    );
    expect(deleted.status).toBe(200);
    expect(await deleted.json()).toEqual({ saved: false });
  });

  test("keeps RLS enabled and revokes hosted client roles' default grants", async () => {
    const { rows } = await sql<{
      name: string;
      rls: boolean;
      anonymous: boolean;
      member: boolean;
    }>`
      SELECT c.relname AS name, c.relrowsecurity AS rls,
        has_table_privilege('anon', c.oid, 'select, insert, update, delete, truncate, references, trigger') AS anonymous,
        has_table_privilege('authenticated', c.oid, 'select, insert, update, delete, truncate, references, trigger') AS member
      FROM pg_class AS c
      WHERE c.relname IN ('artist_follows', 'saved_tracks')
      ORDER BY c.relname
    `.execute(database);
    expect(rows).toEqual([
      { name: "artist_follows", rls: true, anonymous: false, member: false },
      { name: "saved_tracks", rls: true, anonymous: false, member: false },
    ]);
    const user = await addAccount();
    await expect(
      database
        .insertInto("artist_follows")
        .values({ follower_user_id: user.userId, artist_user_id: user.userId })
        .execute(),
    ).rejects.toThrow("artist_follows_not_self");
  });
});
