import { z } from "zod";
import {
  authorizeWorldSocial,
  readWorldSocialJson,
  worldSocialError,
  worldSocialHeaders,
} from "../../../../../../venue/world-social-access";
import {
  markWorldSocialMessagesRead,
  parseWorldSocialMessageCursor,
  readWorldSocialMessages,
  sendWorldSocialMessage,
  worldSocialMessageInput,
} from "../../../../../../venue/world-social-messages";

const peerIdSchema = z.uuid().transform((id) => id.toLowerCase());

export async function GET(request: Request) {
  try {
    const viewer = await authorizeWorldSocial(request);
    if (viewer.error) return worldSocialError(viewer.error, "Conversation unavailable");
    const query = new URL(request.url).searchParams;
    const peers = query.getAll("peer");
    const peer = peerIdSchema.safeParse(peers[0]);
    const cursor = parseWorldSocialMessageCursor(query);
    if (!peer.success || peers.length !== 1 || cursor === false)
      return worldSocialError(400, "Invalid conversation query");
    const page = await readWorldSocialMessages(viewer, peer.data, cursor);
    if (!page) return worldSocialError(403, "Conversation unavailable");
    return Response.json(page, { headers: worldSocialHeaders });
  } catch {
    return worldSocialError(503, "Conversation unavailable");
  }
}

export async function POST(request: Request) {
  try {
    const viewer = await authorizeWorldSocial(request);
    if (viewer.error) return worldSocialError(viewer.error, "Conversation unavailable");
    const body = await readWorldSocialJson(request, worldSocialMessageInput);
    if (body.error) return worldSocialError(body.error, "Invalid message");
    if (body.data.action === "read") {
      const result = await markWorldSocialMessagesRead(viewer, body.data);
      if (result.status === "invalid") return worldSocialError(400, "Invalid message");
      if (result.status === "unavailable")
        return worldSocialError(403, "Conversation unavailable");
      return new Response(null, { status: 204, headers: worldSocialHeaders });
    }
    const result = await sendWorldSocialMessage(viewer, body.data);
    if (result.status === "unavailable")
      return worldSocialError(403, "Conversation unavailable");
    if (result.status === "conflict")
      return worldSocialError(409, "Message ID already used");
    if (result.status === "limited")
      return worldSocialError(429, "Please wait before sending", result.retrySeconds);
    return Response.json({ message: result.message }, { headers: worldSocialHeaders });
  } catch {
    return worldSocialError(503, "Conversation unavailable");
  }
}
