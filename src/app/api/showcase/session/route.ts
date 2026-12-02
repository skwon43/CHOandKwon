import { getShowcaseSession } from "../../../../showcase/repository";

export async function GET() {
  return Response.json(await getShowcaseSession(), {
    headers: { "Cache-Control": "no-store" },
  });
}
