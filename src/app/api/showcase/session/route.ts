import { getShowcaseSession } from "../../../../showcase/repository";

export async function GET() {
  const start = performance.now();
  const session = await getShowcaseSession(new Date());
  return Response.json(
    { ...session, serverProcessingMs: performance.now() - start },
    { headers: { "Cache-Control": "no-store" } },
  );
}
