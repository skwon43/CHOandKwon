import { parseSchedulePage } from "../../../../../../showcase/performance-pages";
import { getPublicEdition } from "../../../../../../showcase/public-schedule";

const headers = { "Cache-Control": "no-store" };

export async function GET(
  request: Request,
  { params }: { params: Promise<{ publicId: string }> },
) {
  const pages = new URL(request.url).searchParams.getAll("page");
  const page = parseSchedulePage(pages[0]);
  if (pages.length > 1 || page === undefined)
    return Response.json({ code: "invalid-query" }, { status: 400, headers });
  const detail = await getPublicEdition((await params).publicId, new Date(), page);
  return detail
    ? Response.json(detail, { headers })
    : Response.json({ code: "not-found" }, { status: 404, headers });
}
