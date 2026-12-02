import { getPersistentDemoSession } from "../../../../audio/persistent-demo-session";

export async function GET() {
  return Response.json(await getPersistentDemoSession(), {
    headers: { "Cache-Control": "no-store" },
  });
}
