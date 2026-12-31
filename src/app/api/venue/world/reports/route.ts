import { z } from "zod";
import { WORLD_CHAT_CONNECTION_HEADER } from "../../../../../venue/world-chat-contract";
import {
  submitWorldReport,
  worldReportInput,
} from "../../../../../venue/world-moderation";
import { worldRoomKey } from "../../../../../venue/world-server";
import {
  authorizeWorldSocial,
  readWorldSocialJson,
  worldSocialError,
  worldSocialHeaders,
} from "../../../../../venue/world-social-access";

export async function POST(request: Request) {
  try {
    const member = await authorizeWorldSocial(request);
    if (member.error) return worldSocialError(member.error, "unavailable");
    const input = await readWorldSocialJson(request, worldReportInput);
    if (input.error) return worldSocialError(input.error, "invalid-request");

    const connection = z
      .uuid()
      .safeParse(request.headers.get(WORLD_CHAT_CONNECTION_HEADER));
    const result = await submitWorldReport(
      {
        ...member,
        roomKey: worldRoomKey(member.mode),
        connectionId: connection.success ? connection.data : undefined,
      },
      input.data,
    );
    if (result.kind === "unavailable") return worldSocialError(403, result.kind);
    if (result.kind === "conflict") return worldSocialError(409, result.kind);
    if (result.kind === "limited")
      return worldSocialError(429, result.kind, result.retrySeconds);
    return Response.json(
      { id: result.id, status: result.status },
      { status: 201, headers: worldSocialHeaders },
    );
  } catch {
    return worldSocialError(503, "unavailable");
  }
}
