import { z } from "zod";
import { isSameOrigin } from "../../../../../auth/request-origin";
import { WORLD_CHAT_CONNECTION_HEADER } from "../../../../../venue/world-chat-contract";
import {
  parseWorldChatCursor,
  readWorldChatPage,
  sendWorldChatMessage,
  worldChatInput,
} from "../../../../../venue/world-chat-server";
import { worldMember, worldRoomKey } from "../../../../../venue/world-server";

const headers = { "Cache-Control": "private, no-store" };
const maximumPayloadBytes = 4096;
const connectionIdSchema = z.uuid();
const deny = (status: number, error: string, retry?: number) =>
  Response.json(
    { error },
    {
      status,
      headers: { ...headers, ...(retry ? { "Retry-After": String(retry) } : {}) },
    },
  );

async function authorize(request: Request) {
  if (
    request.headers.get("sec-fetch-site") === "cross-site" ||
    !isSameOrigin(request)
  ) {
    return { error: 403 } as const;
  }
  const member = await worldMember(request.headers);
  if (member.error) return { error: member.error };
  const connectionId = connectionIdSchema.safeParse(
    request.headers.get(WORLD_CHAT_CONNECTION_HEADER),
  );
  if (!connectionId.success) return { error: 403 } as const;
  return {
    access: {
      ...member.identity,
      userId: member.userId,
      roomKey: worldRoomKey(member.mode),
      connectionId: connectionId.data,
    },
  } as const;
}

async function readInput(request: Request) {
  const reader = request.body?.getReader();
  if (!reader) return { error: 400 } as const;
  const decoder = new TextDecoder("utf-8", { fatal: true });
  let bytes = 0;
  let payload = "";
  try {
    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
      bytes += value.byteLength;
      if (bytes > maximumPayloadBytes) {
        void reader.cancel().catch(() => {});
        return { error: 413 } as const;
      }
      payload += decoder.decode(value, { stream: true });
    }
    const input = worldChatInput.safeParse(JSON.parse(payload + decoder.decode()));
    return input.success ? { input: input.data } : ({ error: 400 } as const);
  } catch {
    return { error: 400 } as const;
  } finally {
    reader.releaseLock();
  }
}

export async function GET(request: Request) {
  try {
    const auth = await authorize(request);
    if (!auth.access) return deny(auth.error, "Chat unavailable");
    const cursor = parseWorldChatCursor(new URL(request.url).searchParams);
    if (cursor === false) return deny(400, "Invalid chat cursor");
    const page = await readWorldChatPage(auth.access, cursor);
    if (!page) return deny(403, "Chat unavailable");
    return Response.json(page, { headers });
  } catch {
    return deny(503, "Chat unavailable");
  }
}

export async function POST(request: Request) {
  try {
    const auth = await authorize(request);
    if (!auth.access) return deny(auth.error, "Chat unavailable");
    const contentType = request.headers
      .get("content-type")
      ?.split(";")[0]
      .trim()
      .toLowerCase();
    if (contentType !== "application/json") return deny(415, "Expected JSON");
    const body = await readInput(request);
    if (body.error) return deny(body.error, "Invalid chat message");
    const result = await sendWorldChatMessage(auth.access, body.input);
    if (result.status === "inactive") return deny(403, "Chat unavailable");
    if (result.status === "limited")
      return deny(429, "Please wait before sending", result.retrySeconds);
    if (result.status === "conflict") return deny(409, "Message ID already used");
    return Response.json(
      { message: result.message, serverTime: result.serverTime },
      { headers },
    );
  } catch {
    return deny(503, "Chat unavailable");
  }
}
