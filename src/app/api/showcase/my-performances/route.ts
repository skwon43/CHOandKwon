import { isSameOrigin } from "../../../../auth/request-origin";
import { getSession } from "../../../../auth/server";
import { listMyPerformances } from "../../../../showcase/artist-performances";
import { parseSchedulePage } from "../../../../showcase/performance-pages";

const headers = { "Cache-Control": "private, no-store" };

export async function GET(request: Request) {
  if (!isSameOrigin(request))
    return Response.json({ code: "forbidden" }, { status: 403, headers });
  const session = await getSession(request.headers);
  if (!session)
    return Response.json({ code: "unauthorized" }, { status: 401, headers });

  const params = new URL(request.url).searchParams;
  const page = parseSchedulePage(params.get("page"));
  const kind = params.get("kind");
  if (
    [...params.keys()].some((key) => key !== "page" && key !== "kind") ||
    params.getAll("page").length > 1 ||
    params.getAll("kind").length > 1 ||
    page === undefined ||
    (kind !== null && kind !== "open-stage" && kind !== "scheduled-showcase")
  )
    return Response.json({ code: "invalid-query" }, { status: 400, headers });

  return Response.json(
    await listMyPerformances(session.user.id, { page, kind: kind ?? undefined }),
    { headers },
  );
}
