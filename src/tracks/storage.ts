import "server-only";
import path from "node:path";

export const trackStorageRoot = path.resolve(
  /* turbopackIgnore: true */
  process.cwd(),
  process.env.KC_TRACK_STORAGE_DIR ?? ".data/tracks",
);

export function trackFilePath(storageKey: string) {
  const resolved = path.resolve(
    /* turbopackIgnore: true */
    trackStorageRoot,
    storageKey,
  );
  const relative = path.relative(trackStorageRoot, resolved);
  if (relative.startsWith("..") || path.isAbsolute(relative)) {
    throw new Error("Invalid track storage key");
  }
  return resolved;
}
