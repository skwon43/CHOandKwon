import { isPublicId, parseDiscoveryQuery } from "../discovery/query";
import { parseSchedulePage } from "../showcase/performance-pages";

export const DEFAULT_AUTH_RETURN_TO = "/profile";

const artistPrefix = "/discover/artists/";
const scheduleDetailPrefixes = ["/showcases/performances/", "/showcases/editions/"];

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
  const scheduleDetail = scheduleDetailPrefixes.some(
    (prefix) => path.startsWith(prefix) && isPublicId(path.slice(prefix.length)),
  );
  const allowedKeys = reservationsPage
    ? ["slot", "reservation", "action"]
    : discoveryPage
      ? ["q", "page", ...(path.startsWith(artistPrefix) ? ["schedulePage"] : [])]
      : path === "/library"
        ? ["followsPage", "tracksPage", "schedulePage"]
        : path === "/tracks"
          ? ["performancePage", "performanceKind", "guide"]
          : path === "/showcases" || scheduleDetail
            ? ["page"]
            : [];

  if (
    !discoveryPage &&
    !reservationsPage &&
    !scheduleDetail &&
    path !== "/library" &&
    path !== "/tracks" &&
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
    if (name === "guide") {
      if (input !== "first") return DEFAULT_AUTH_RETURN_TO;
      validated.set(name, input);
      continue;
    }
    if (name === "slot" || name === "reservation") {
      if (!isPublicId(input)) return DEFAULT_AUTH_RETURN_TO;
      validated.set(name, input.toLowerCase());
      continue;
    }
    if (name === "action" || name === "performanceKind") {
      const allowed =
        name === "action" ? ["change", "cancel"] : ["open-stage", "scheduled-showcase"];
      if (!allowed.includes(input)) return DEFAULT_AUTH_RETURN_TO;
      validated.set(name, input);
      continue;
    }
    if (name === "schedulePage" || name === "performancePage") {
      const page = parseSchedulePage(input);
      if (!page) return DEFAULT_AUTH_RETURN_TO;
      validated.set(name, String(page));
      continue;
    }
    const parsed = parseDiscoveryQuery(name === "q" ? { q: input } : { page: input });
    if (!parsed) return DEFAULT_AUTH_RETURN_TO;
    validated.set(name, name === "q" ? parsed.q : String(parsed.page));
  }
  if (
    (validated.has("action") && !validated.has("reservation")) ||
    (validated.has("slot") && validated.has("reservation"))
  )
    return DEFAULT_AUTH_RETURN_TO;

  return validated.size ? `${path}?${validated}` : path;
}
