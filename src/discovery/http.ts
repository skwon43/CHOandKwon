import { type DiscoveryQuery, parseDiscoveryQuery } from "./query";

export function discoveryResponse(body: unknown, status = 200) {
  return Response.json(body, { status, headers: { "Cache-Control": "no-store" } });
}

export async function readDiscovery<T>(
  request: Request,
  read: (query: DiscoveryQuery) => Promise<T | undefined>,
) {
  const searchParams = new URL(request.url).searchParams;
  const q = searchParams.getAll("q");
  const page = searchParams.getAll("page");
  const query = parseDiscoveryQuery({
    q: q.length > 1 ? q : q[0],
    page: page.length > 1 ? page : page[0],
  });
  if (!query) return discoveryResponse({ error: "Invalid discovery query" }, 400);

  try {
    const result = await read(query);
    if (result === undefined) return discoveryResponse({ error: "Not found" }, 404);
    return discoveryResponse(result);
  } catch {
    return discoveryResponse({ error: "Discovery unavailable" }, 503);
  }
}
