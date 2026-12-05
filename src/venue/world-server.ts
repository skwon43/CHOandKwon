import "server-only";

import { createHmac } from "node:crypto";
import { getSession } from "../auth/server";
import { database } from "../db/database";
import { getPresenceProfile } from "../profile/repository";
import { getSupabaseBrowserConfiguration } from "../tracks/storage";
import { WORLD_PREVIEW_TOPIC } from "./world-contract";
import { worldMode, worldPreviewAccounts } from "./world-environment";

export function worldRoomKey(mode: NonNullable<ReturnType<typeof worldMode>>) {
  if (mode === "preview") return WORLD_PREVIEW_TOPIC;
  return mode === "production" ? "production:community" : "local:release-world-01";
}

export async function worldMember(headers: Headers) {
  const mode = worldMode();
  if (!mode) return { error: 404 } as const;
  if (
    mode === "local" &&
    !/^(?:127\.0\.0\.1|localhost|\[::1\])(?::\d+)?$/i.test(headers.get("host") ?? "")
  )
    return { error: 404 } as const;
  const session = await getSession(headers);
  if (!session) return { error: 401 } as const;
  const identity =
    (await database
      .selectFrom("profiles")
      .where("user_id", "=", session.user.id)
      .select(["public_id as publicId", "display_name as displayName"])
      .executeTakeFirst()) ?? (await getPresenceProfile(session.user));
  if (mode === "preview" && !worldPreviewAccounts()?.has(identity.publicId))
    return { error: 403 } as const;
  return { mode, identity, userId: session.user.id } as const;
}

export function worldRealtime(publicId: string) {
  const configuration = getSupabaseBrowserConfiguration();
  const secret = process.env.WORLD_PREVIEW_REALTIME_JWT_SECRET;
  if (!configuration || !secret) throw new Error("Preview Realtime is not configured.");
  const time = Math.floor(Date.now() / 1000);
  const encode = (value: object) =>
    Buffer.from(JSON.stringify(value)).toString("base64url");
  const claims = encode({
    sub: publicId,
    aud: "authenticated",
    role: "authenticated",
    iat: time,
    exp: time + 900,
    iss: `${configuration.url.replace(/\/$/, "")}/auth/v1`,
    world_room: WORLD_PREVIEW_TOPIC,
  });
  const unsigned = `${encode({ alg: "HS256", typ: "JWT" })}.${claims}`;
  const signature = createHmac("sha256", secret).update(unsigned).digest("base64url");
  return {
    ...configuration,
    topic: WORLD_PREVIEW_TOPIC,
    token: `${unsigned}.${signature}`,
  };
}

export async function notifyWorldChange() {
  const url = process.env.SUPABASE_URL;
  const key = process.env.SUPABASE_SECRET_KEY ?? process.env.SUPABASE_SERVICE_ROLE_KEY;
  if (!url || !key) return;
  try {
    await fetch(new URL("/realtime/v1/api/broadcast", url), {
      method: "POST",
      cache: "no-store",
      signal: AbortSignal.timeout(500),
      headers: {
        apikey: key,
        "Content-Type": "application/json",
        ...(key.startsWith("eyJ") ? { Authorization: `Bearer ${key}` } : {}),
      },
      body: JSON.stringify({
        messages: [
          { topic: WORLD_PREVIEW_TOPIC, event: "changed", private: true, payload: {} },
        ],
      }),
    });
  } catch {
    // The authenticated state endpoint also supplies snapshots on its heartbeat.
  }
}
