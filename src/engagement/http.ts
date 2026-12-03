import { getSession } from "../auth/server";
import { isPublicId, parseDiscoveryQuery } from "../discovery/query";

export type EngagementItemContext = { params: Promise<{ publicId: string }> };

export function engagementResponse(body: unknown, status = 200) {
  return Response.json(body, {
    status,
    headers: { "Cache-Control": "private, no-store" },
  });
}

function isSameOrigin(request: Request) {
  const origin = request.headers.get("origin");
  if (!origin) return true;
  const url = new URL(request.url);
  const host = request.headers.get("host") ?? url.host;
  return origin === `${url.protocol}//${host}`;
}

async function withEngagementUser(
  request: Request,
  handle: (userId: string) => Promise<Response>,
) {
  if (request.method !== "GET" && !isSameOrigin(request)) {
    return engagementResponse({ error: "Forbidden" }, 403);
  }

  try {
    const session = await getSession(request.headers);
    if (!session) return engagementResponse({ error: "Unauthorized" }, 401);
    return await handle(session.user.id);
  } catch {
    return engagementResponse({ error: "Library unavailable" }, 503);
  }
}

export function readEngagementPage(
  request: Request,
  read: (userId: string, page: number) => Promise<unknown>,
) {
  return withEngagementUser(request, async (userId) => {
    const pages = new URL(request.url).searchParams.getAll("page");
    const query = parseDiscoveryQuery({ page: pages.length > 1 ? pages : pages[0] });
    if (!query) return engagementResponse({ error: "Invalid library page" }, 400);
    return engagementResponse(await read(userId, query.page));
  });
}

export function engagementItem(
  request: Request,
  { params }: EngagementItemContext,
  handle: (userId: string, publicId: string) => Promise<Response>,
) {
  return withEngagementUser(request, async (userId) => {
    const { publicId } = await params;
    if (!isPublicId(publicId)) {
      return engagementResponse({ error: "Invalid public identifier" }, 400);
    }
    return handle(userId, publicId);
  });
}
