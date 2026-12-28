import { timingSafeEqual } from "node:crypto";
import { purgeExpiredLiveSignals } from "../../../../showcase/live-room";
import { purgeExpiredWorldChat } from "../../../../venue/world-chat-retention";

export const dynamic = "force-dynamic";
export const maxDuration = 60;

export async function GET(request: Request) {
  const secret = process.env.CRON_SECRET;
  const authorization = request.headers.get("authorization") ?? "";
  const expected = `Bearer ${secret ?? ""}`;
  if (
    !secret ||
    Buffer.byteLength(authorization) !== Buffer.byteLength(expected) ||
    !timingSafeEqual(Buffer.from(authorization), Buffer.from(expected))
  ) {
    return Response.json({ error: "Unauthorized" }, { status: 401 });
  }
  await purgeExpiredLiveSignals();
  const scheduled = request.headers.get("user-agent") === "vercel-cron/1.0";
  const result = await purgeExpiredWorldChat(scheduled);
  console.info("Venue retention completed", {
    scheduled,
    ...result,
  });
  return Response.json(result, {
    headers: { "Cache-Control": "private, no-store" },
  });
}
