export const WORLD_BASE_MANIFEST = "/world/manifest.json";
export const WORLD_ART_03_MANIFEST = "/world/art-03/manifest.json";

export type WorldArtManifestUrl =
  | typeof WORLD_BASE_MANIFEST
  | typeof WORLD_ART_03_MANIFEST;

export type WorldArtReleaseFlags = {
  previewEnabled?: boolean;
  productionEnabled?: boolean;
};

export function worldArtManifestForMode(
  mode: "local" | "preview" | "production",
  flags: WorldArtReleaseFlags = {},
): WorldArtManifestUrl {
  return mode === "local" ||
    (mode === "preview" && flags.previewEnabled) ||
    (mode === "production" && flags.productionEnabled)
    ? WORLD_ART_03_MANIFEST
    : WORLD_BASE_MANIFEST;
}

export function worldClientManifestMatches(
  expected: WorldArtManifestUrl,
  reported: string | null,
) {
  return (reported ?? WORLD_BASE_MANIFEST) === expected;
}
