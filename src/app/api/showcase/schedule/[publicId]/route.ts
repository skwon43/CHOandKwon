import { getPublicPerformance } from "../../../../../showcase/public-schedule";

const headers = { "Cache-Control": "no-store" };

export async function GET(
  _request: Request,
  { params }: { params: Promise<{ publicId: string }> },
) {
  const performance = await getPublicPerformance((await params).publicId);
  return performance
    ? Response.json(performance, { headers })
    : Response.json({ code: "not-found" }, { status: 404, headers });
}
