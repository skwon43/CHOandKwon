import "server-only";

import { isSameOrigin } from "../auth/request-origin";
import { worldMember } from "./world-server";

export async function authorizeWorldSocial(request: Request) {
  if (
    request.headers.get("sec-fetch-site") === "cross-site" ||
    !isSameOrigin(request)
  ) {
    return { error: 403 } as const;
  }
  return worldMember(request.headers);
}

export type WorldSocialViewer = Extract<
  Awaited<ReturnType<typeof authorizeWorldSocial>>,
  { userId: string }
>;

type InputSchema<T> = {
  safeParse(value: unknown): { success: true; data: T } | { success: false };
};

export async function readWorldSocialJson<T>(
  request: Request,
  schema: InputSchema<T>,
  maximumBytes = 8192,
): Promise<{ data: T; error?: never } | { error: 400 | 413 | 415; data?: never }> {
  const media = request.headers.get("content-type")?.split(";")[0].trim().toLowerCase();
  if (media !== "application/json") return { error: 415 };
  const reader = request.body?.getReader();
  if (!reader) return { error: 400 };
  const decoder = new TextDecoder("utf-8", { fatal: true });
  let bytes = 0;
  let payload = "";
  try {
    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
      bytes += value.byteLength;
      if (bytes > maximumBytes) {
        void reader.cancel().catch(() => {});
        return { error: 413 };
      }
      payload += decoder.decode(value, { stream: true });
    }
    const input = schema.safeParse(JSON.parse(payload + decoder.decode()));
    return input.success ? { data: input.data } : { error: 400 };
  } catch {
    return { error: 400 };
  } finally {
    reader.releaseLock();
  }
}

export const worldSocialHeaders = { "Cache-Control": "private, no-store" };

export function worldSocialError(status: number, error: string, retrySeconds?: number) {
  return Response.json(
    { error },
    {
      status,
      headers: {
        ...worldSocialHeaders,
        ...(retrySeconds ? { "Retry-After": String(retrySeconds) } : {}),
      },
    },
  );
}
