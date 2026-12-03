import { randomUUID } from "node:crypto";
import { readFile } from "node:fs/promises";
import { afterAll, describe, expect, test, vi } from "vitest";
import { GET as getArtist } from "../src/app/api/discovery/artists/[publicId]/route";
import { GET as getTracks } from "../src/app/api/discovery/tracks/route";
import { database } from "../src/db/database";
import { readDiscovery } from "../src/discovery/http";
import { parseDiscoveryQuery } from "../src/discovery/query";
import {
  getDiscoveryArtist,
  listPublicArtists,
  listPublicArtistTracks,
  listPublicTracks,
} from "../src/discovery/repository";

vi.mock("../src/db/database", async () => {
  const { PGlite } = await import("@electric-sql/pglite");
  const { Kysely, PGliteDialect } = await import("kysely");
  const pglite = new PGlite();
  for (const file of [
    "0001_phase03_auth.sql",
    "0002_phase04_tracks.sql",
    "0004_phase04_track_duration_float.sql",
  ]) {
    await pglite.exec(await readFile(`src/db/migrations/${file}`, "utf8"));
  }
  return { database: new Kysely({ dialect: new PGliteDialect({ pglite }) }) };
});

afterAll(() => database.destroy());

async function addProfile(displayName: string, artistName?: string) {
  const userId = randomUUID();
  const publicId = randomUUID();
  const now = new Date();
  await database
    .insertInto("user")
    .values({
      id: userId,
      name: displayName,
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
      display_name: displayName,
      location: "Private test location",
      time_zone: "UTC",
      preferred_locale: "en",
    })
    .execute();
  if (artistName) {
    await database
      .insertInto("artist_profiles")
      .values({ user_id: userId, artist_name: artistName, bio: "Artist bio" })
      .execute();
  }
  return { userId, publicId };
}

function trackValues(userId: string, title: string, id: string = randomUUID()) {
  return {
    id,
    public_id: id,
    user_id: userId,
    title,
    description: "Track description",
    original_filename: "private-fixture.wav",
    storage_key: `private/${id}.wav`,
    mime_type: "audio/wav" as const,
    file_size: 1,
    duration_seconds: 12.5,
    content_type: "human" as const,
    rights_confirmed: true,
    active: true,
    created_at: new Date("2026-01-01T00:00:00Z"),
  };
}

function request(path: string) {
  return new Request(`http://localhost/api/discovery/${path}`);
}

describe("discovery query boundaries", () => {
  test("normalizes optional Unicode text and permits bounded positive pages", () => {
    expect(parseDiscoveryQuery({})).toEqual({ q: "", page: 1 });
    expect(parseDiscoveryQuery({ q: "  파도 雪  ", page: "100" })).toEqual({
      q: "파도 雪",
      page: 100,
    });
  });

  test("rejects repeat fields, control characters, excess length and invalid pages", () => {
    for (const input of [
      { q: ["one", "two"] },
      { q: "music\u0000files" },
      { q: "x".repeat(101) },
      { page: ["1", "2"] },
      { page: "0" },
      { page: "-1" },
      { page: "1e1" },
      { page: "01" },
      { page: "101" },
    ]) {
      expect(parseDiscoveryQuery(input)).toBeNull();
    }
  });

  test("rejects polluted HTTP queries and returns a generic error for unavailable data", async () => {
    const read = vi
      .fn()
      .mockRejectedValue(new Error("Sensitive storage configuration"));
    const bad = await readDiscovery(request("tracks?q=one&q=two"), read);
    expect(bad.status).toBe(400);
    expect(read).not.toHaveBeenCalled();
    const unavailable = await readDiscovery(request("tracks"), read);
    expect(unavailable.status).toBe(503);
    expect(unavailable.headers.get("cache-control")).toBe("no-store");
    expect(await unavailable.json()).toEqual({ error: "Discovery unavailable" });
  });
});

describe("public discovery with isolated PGlite", () => {
  test("projects only public metadata and removes inactive, withdrawn and deleted tracks", async () => {
    const artist = await addProfile("Account display", "Cloud Artist");
    const track = trackValues(artist.userId, "Upper CLOUDS");
    const withdrawn = trackValues(artist.userId, "Cloud rights withdrawn");
    const removed = trackValues(artist.userId, "Cloud removed");
    await database
      .insertInto("tracks")
      .values([
        track,
        { ...trackValues(artist.userId, "Cloud inactive"), active: false },
        { ...withdrawn, rights_confirmed: false },
        removed,
      ])
      .execute();
    await database.deleteFrom("tracks").where("id", "=", removed.id).execute();

    const response = await getTracks(request("tracks?q=upper%20clouds"));
    expect(response.status).toBe(200);
    expect(response.headers.get("cache-control")).toBe("no-store");
    expect(await response.json()).toEqual({
      items: [
        {
          publicId: track.public_id,
          title: track.title,
          description: track.description,
          durationSeconds: 12.5,
          contentType: "human",
          ownerPublicId: artist.publicId,
          ownerDisplayName: "Account display",
          artistName: "Cloud Artist",
        },
      ],
      page: 1,
      pageSize: 20,
      hasNextPage: false,
    });
    expect((await listPublicTracks({ q: "cloud artist", page: 1 })).items).toHaveLength(
      1,
    );
    expect((await listPublicTracks({ q: "account display", page: 1 })).items).toEqual(
      [],
    );
    expect(
      (await listPublicArtistTracks(artist.publicId, { q: "", page: 1 })).items,
    ).toHaveLength(1);

    await database
      .updateTable("tracks")
      .set({ rights_confirmed: false })
      .where("id", "=", track.id)
      .execute();
    expect((await listPublicTracks({ q: "upper clouds", page: 1 })).items).toEqual([]);
  });

  test("searches %, underscores, backslashes and Unicode literally", async () => {
    const artist = await addProfile("Special Search");
    const literal = trackValues(artist.userId, "파도 100%_\\雪");
    await database
      .insertInto("tracks")
      .values([literal, trackValues(artist.userId, "파도 100XAB雪")])
      .execute();

    for (const q of ["%", "_", "\\", "100%_\\雪"]) {
      const { items } = await listPublicTracks({ q, page: 1 });
      expect(items.map((item) => item.publicId)).toEqual([literal.public_id]);
    }
    expect((await listPublicTracks({ q: "파도", page: 1 })).items).toHaveLength(2);
    expect(
      (await listPublicTracks({ q: "special search", page: 1 })).items,
    ).toHaveLength(2);
  });

  test("finds named artists and fallback track owners without listing ordinary accounts", async () => {
    const named = await addProfile("Private account label", "Stage Name");
    const fallback = await addProfile("Stage Fallback");
    const track = trackValues(fallback.userId, "Fallback song");
    await database.insertInto("tracks").values(track).execute();
    const ordinary = await addProfile("Stage Listener");
    await database
      .insertInto("tracks")
      .values({ ...trackValues(ordinary.userId, "Inactive"), active: false })
      .execute();
    const artists = await listPublicArtists({ q: "stage", page: 1 });
    expect(artists.items.map((item) => item.publicId)).toEqual([
      fallback.publicId,
      named.publicId,
    ]);
    expect(
      (await listPublicArtists({ q: "private account label", page: 1 })).items,
    ).toEqual([]);
    expect(await getDiscoveryArtist(ordinary.publicId)).toBeUndefined();

    const response = await getArtist(request(`artists/${fallback.publicId}`), {
      params: Promise.resolve({ publicId: fallback.publicId }),
    });
    expect(response.status).toBe(200);
    expect(response.headers.get("cache-control")).toBe("no-store");
    const body = await response.json();
    expect(body.artist).toEqual({
      publicId: fallback.publicId,
      displayName: "Stage Fallback",
      artistName: null,
      bio: null,
    });
    expect(
      body.tracks.items.map((item: { publicId: string }) => item.publicId),
    ).toEqual([track.public_id]);
    for (const publicId of ["not-a-uuid", ordinary.publicId, randomUUID()]) {
      const missing = await getArtist(request(`artists/${publicId}`), {
        params: Promise.resolve({ publicId }),
      });
      expect(missing.status).toBe(404);
    }
  });

  test("limits rows, breaks timestamp ties consistently and stops at the page ceiling", async () => {
    const artist = await addProfile("Paging Artist");
    const rows = Array.from({ length: 2001 }, (_, index) => {
      const id = `00000000-0000-4000-8000-${String(index + 1).padStart(12, "0")}`;
      return trackValues(artist.userId, "Paging Fixture", id);
    });
    await database.insertInto("tracks").values(rows.toReversed()).execute();

    const readPage = (page: number) => listPublicTracks({ q: "Paging Fixture", page });
    const first = await readPage(1);
    const second = await readPage(2);
    const last = await readPage(100);
    expect(first.hasNextPage).toBe(true);
    expect(first.items.map((item) => item.publicId)).toEqual(
      rows.slice(0, 20).map((row) => row.public_id),
    );
    expect(second.items.map((item) => item.publicId)).toEqual(
      rows.slice(20, 40).map((row) => row.public_id),
    );
    expect(last.items).toHaveLength(20);
    expect(last.hasNextPage).toBe(false);
  });
});
