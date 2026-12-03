import { listPublicShowcaseEditions } from "../../../../showcase/editions";

export const dynamic = "force-dynamic";

export async function GET() {
  const editions = await listPublicShowcaseEditions();
  return Response.json({ editions }, { headers: { "Cache-Control": "no-store" } });
}
