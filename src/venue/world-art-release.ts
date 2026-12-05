export const WORLD_BASE_MANIFEST = "/world/manifest.json";
export const WORLD_ART_03_MANIFEST = "/world/art-03/manifest.json";

export type WorldArtManifestUrl =
  | typeof WORLD_BASE_MANIFEST
  | typeof WORLD_ART_03_MANIFEST;

export function worldArtManifestForMode(
  mode: "local" | "preview" | "production",
): WorldArtManifestUrl {
  return mode === "local" ? WORLD_ART_03_MANIFEST : WORLD_BASE_MANIFEST;
}
