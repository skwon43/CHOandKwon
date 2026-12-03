export const artworkKinds = ["artist-avatar", "artist-banner", "track-cover"] as const;
export type ArtworkKind = (typeof artworkKinds)[number];

export const artworkSpecs = {
  "artist-avatar": { width: 512, height: 512, ratioWidth: 1, ratioHeight: 1 },
  "artist-banner": { width: 1600, height: 600, ratioWidth: 8, ratioHeight: 3 },
  "track-cover": { width: 1024, height: 1024, ratioWidth: 1, ratioHeight: 1 },
} satisfies Record<ArtworkKind, Record<string, number>>;

export const MAX_ARTWORK_BYTES = 10 * 1024 * 1024;
export const MAX_ARTWORK_PIXELS = 24_000_000;

export type ArtworkCrop = { x: number; y: number; width: number; height: number };
