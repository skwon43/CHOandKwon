import { isPublicId } from "../../../../discovery/query";
import { parseSchedulePage } from "../../../../showcase/performance-pages";
import { listPublicPerformances } from "../../../../showcase/public-schedule";

const headers = { "Cache-Control": "no-store" };

export async function GET(request: Request) {
  const params = new URL(request.url).searchParams;
  const page = parseSchedulePage(params.get("page"));
  const artist = params.get("artist");
  if (
    page === undefined ||
    params.getAll("page").length > 1 ||
    params.getAll("artist").length > 1 ||
    (artist !== null && !isPublicId(artist))
  )
    return Response.json({ code: "invalid-query" }, { status: 400, headers });

  return Response.json(
    await listPublicPerformances({ page, artistPublicId: artist ?? undefined }),
    { headers },
  );
}
