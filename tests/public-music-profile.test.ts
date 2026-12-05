import { afterEach, expect, test, vi } from "vitest";
import {
  readMusicProfile,
  readMusicProfileArtist,
  readMusicProfileSchedule,
} from "../src/venue/public-music-profile";

const artist = "9cd93a40-8764-43ff-92b7-32874cae29f9";
const other = "ca3f2ca1-6a69-4d2d-8284-53a04f410ca6";
const item = "4b7f28a4-e338-4043-80d7-a8514c2190ee";
const signal = new AbortController().signal;

afterEach(() => vi.unstubAllGlobals());

test("requests the venue projection and retains only the selected user's public bio", async () => {
  const request = vi.fn().mockResolvedValueOnce(
    Response.json({
      publicId: artist,
      bio: " A public introduction. ",
      location: "PRIVATE_LOCATION",
      timeZone: "PRIVATE_TIME_ZONE",
      email: "PRIVATE_EMAIL",
    }),
  );
  vi.stubGlobal("fetch", request);

  await expect(readMusicProfile(artist, signal)).resolves.toEqual({
    bio: "A public introduction.",
  });
  expect(request).toHaveBeenCalledExactlyOnceWith(
    `/api/profiles/${artist}?view=venue`,
    {
      signal,
    },
  );
});

test("distinguishes an audience member from an unavailable artist lookup", async () => {
  vi.stubGlobal(
    "fetch",
    vi
      .fn()
      .mockResolvedValueOnce(new Response(null, { status: 404 }))
      .mockResolvedValueOnce(new Response(null, { status: 503 })),
  );

  await expect(readMusicProfileArtist(artist, signal)).resolves.toBeNull();
  await expect(readMusicProfileArtist(artist, signal)).rejects.toThrow();
});

test("keeps only the selected artist's public songs and rejects a mismatched response", async () => {
  const track = {
    ownerPublicId: artist,
    publicId: item,
    title: "Public song",
    durationSeconds: 90,
    ownerDisplayName: "Ignored name",
  };
  vi.stubGlobal(
    "fetch",
    vi
      .fn()
      .mockResolvedValueOnce(
        Response.json({
          artist: { publicId: other },
          tracks: { items: [] },
        }),
      )
      .mockResolvedValueOnce(
        Response.json({
          artist: { publicId: artist, artistName: "Public artist", bio: null },
          tracks: { items: [track, { ...track, ownerPublicId: other }] },
        }),
      ),
  );

  await expect(readMusicProfileArtist(artist, signal)).rejects.toThrow();
  await expect(readMusicProfileArtist(artist, signal)).resolves.toEqual({
    name: "Public artist",
    bio: null,
    tracks: [{ id: item, title: "Public song", durationSeconds: 90 }],
  });
});

test("shows valid upcoming schedule entries for the selected artist only", async () => {
  const startsAt = "2026-12-05T20:30:00.000Z";
  const performance = {
    id: item,
    startsAt,
    artistPublicId: artist,
    title: "Upcoming public performance",
    status: "scheduled",
    artistName: "Ignored name",
  };
  vi.stubGlobal(
    "fetch",
    vi.fn().mockResolvedValueOnce(
      Response.json({
        items: [
          performance,
          { ...performance, status: "live" },
          { ...performance, status: "cancelled" },
          { ...performance, artistPublicId: other },
          { ...performance, startsAt: "invalid" },
        ],
      }),
    ),
  );

  await expect(readMusicProfileSchedule(artist, signal)).resolves.toEqual([
    { id: item, title: "Upcoming public performance", startsAt },
  ]);
});
