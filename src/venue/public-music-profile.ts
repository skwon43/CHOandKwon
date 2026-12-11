import { isPublicId } from "../discovery/query";

export type MusicProfileTrack = {
  id: string;
  title: string;
  durationSeconds: number | null;
};

export type MusicProfilePerformance = {
  id: string;
  title: string | null;
  startsAt: string;
};

function record(value: unknown): Record<string, unknown> | null {
  return value !== null && typeof value === "object" && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : null;
}

function publicText(value: unknown) {
  return typeof value === "string" ? value.trim() || null : null;
}

async function readPublicResponse(response: Response): Promise<unknown> {
  if (!response.ok) throw new Error("Public profile request failed");
  return response.json();
}

export async function readMusicProfile(publicId: string, signal: AbortSignal) {
  const response = await fetch(
    `/api/profiles/${encodeURIComponent(publicId)}?view=venue`,
    {
      signal,
    },
  );
  const profile = record(await readPublicResponse(response));
  if (profile?.publicId !== publicId) throw new Error("Unexpected public profile");
  return { bio: publicText(profile.bio) };
}

export async function readMusicProfileArtist(publicId: string, signal: AbortSignal) {
  const response = await fetch(
    `/api/discovery/artists/${encodeURIComponent(publicId)}`,
    {
      signal,
    },
  );
  if (response.status === 404) return null;
  const data = record(await readPublicResponse(response));
  const artist = record(data?.artist);
  const items = record(data?.tracks)?.items;
  if (artist?.publicId !== publicId || !Array.isArray(items)) {
    throw new Error("Unexpected public artist");
  }

  const tracks = items.flatMap((item: unknown): MusicProfileTrack[] => {
    const track = record(item);
    const title = publicText(track?.title);
    if (
      track?.ownerPublicId !== publicId ||
      typeof track.publicId !== "string" ||
      !isPublicId(track.publicId) ||
      !title
    ) {
      return [];
    }
    const duration = track.durationSeconds;
    return [
      {
        id: track.publicId,
        title,
        durationSeconds:
          typeof duration === "number" && Number.isFinite(duration) && duration > 0
            ? duration
            : null,
      },
    ];
  });

  return {
    name: publicText(artist.artistName),
    bio: publicText(artist.bio),
    tracks,
  };
}

export async function readMusicProfileSchedule(publicId: string, signal: AbortSignal) {
  const response = await fetch(
    `/api/showcase/schedule?artist=${encodeURIComponent(publicId)}`,
    {
      signal,
    },
  );
  const items = record(await readPublicResponse(response))?.items;
  if (!Array.isArray(items)) throw new Error("Unexpected public schedule");

  return items.flatMap((item: unknown): MusicProfilePerformance[] => {
    const performance = record(item);
    if (
      performance?.artistPublicId !== publicId ||
      performance.status !== "scheduled" ||
      typeof performance.id !== "string" ||
      !isPublicId(performance.id) ||
      typeof performance.startsAt !== "string" ||
      !Number.isFinite(Date.parse(performance.startsAt))
    ) {
      return [];
    }
    return [
      {
        id: performance.id,
        title: publicText(performance.title),
        startsAt: performance.startsAt,
      },
    ];
  });
}
