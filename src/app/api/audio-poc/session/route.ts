import { getDemoSession } from "../../../../audio/demo-session";

export function GET() {
  return Response.json(getDemoSession(), {
    headers: { "Cache-Control": "no-store" },
  });
}
