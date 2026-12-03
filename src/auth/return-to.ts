import { isPublicId, parseDiscoveryQuery } from "../discovery/query";

export const DEFAULT_AUTH_RETURN_TO = "/profile";

const artistPrefix = "/discover/artists/";

export function getAuthReturnTo(value: string | string[] | undefined) {
  if (
    typeof value !== "string" ||
    value.length > 2048 ||
    /[\\#\p{Cc}\p{Cs}]/u.test(value)
  ) {
    return DEFAULT_AUTH_RETURN_TO;
  }

  const separator = value.indexOf("?");
  const path = separator === -1 ? value : value.slice(0, separator);
  const params = new URLSearchParams(
    separator === -1 ? "" : value.slice(separator + 1),
  );
  const discoveryPage =
    path === "/discover" ||
    path === "/discover/artists" ||
    (path.startsWith(artistPrefix) && isPublicId(path.slice(artistPrefix.length)));
  const reservationsPage = path === "/showcases/reservations";
  const allowedKeys = reservationsPage
    ? ["slot"]
    : discoveryPage
      ? ["q", "page"]
      : path === "/library"
        ? ["followsPage", "tracksPage"]
        : [];

  if (
    !discoveryPage &&
    !reservationsPage &&
    path !== "/library" &&
    path !== "/venue" &&
    path !== "/showcases" &&
    path !== "/showcases/manage"
  ) {
    return DEFAULT_AUTH_RETURN_TO;
  }

  const validated = new URLSearchParams();
  for (const [name, input] of params) {
    if (!allowedKeys.includes(name) || validated.has(name))
      return DEFAULT_AUTH_RETURN_TO;
    if (name === "slot") {
      if (!isPublicId(input)) return DEFAULT_AUTH_RETURN_TO;
      validated.set(name, input.toLowerCase());
      continue;
    }
    const parsed = parseDiscoveryQuery(name === "q" ? { q: input } : { page: input });
    if (!parsed) return DEFAULT_AUTH_RETURN_TO;
    validated.set(name, name === "q" ? parsed.q : String(parsed.page));
  }

  return validated.size ? `${path}?${validated}` : path;
}
