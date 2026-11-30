import { performance } from "node:perf_hooks";
import { parsePresenceMessage } from "../../../../venue/presence";
import { createPresenceRoom } from "../../../../venue/presence-room";

const room = createPresenceRoom();
const headers = { "Cache-Control": "no-store" };

export async function POST(request: Request) {
  const contentType = request.headers.get("content-type")?.split(";")[0]?.trim();
  if (contentType !== "application/json") {
    return Response.json({ error: "Expected JSON" }, { status: 415, headers });
  }

  const body: unknown = await request.json().catch(() => null);
  const message = parsePresenceMessage(body);
  if (!message) {
    return Response.json(
      { error: "Invalid presence message" },
      { status: 400, headers },
    );
  }

  if (message.type === "leave") {
    room.leave(message.key);
    return new Response(null, { status: 204, headers });
  }

  const snapshot = room.sync(message.key, message.position, performance.now());
  if (!snapshot) {
    return Response.json({ error: "Venue is full" }, { status: 503, headers });
  }
  return Response.json(snapshot, { headers });
}
