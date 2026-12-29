import { createHash } from "node:crypto";
import { isSameOrigin } from "../../../../auth/request-origin";
import { getSession } from "../../../../auth/server";
import { limitedJson } from "../../../../http/limited-json";
import { getPresenceProfile } from "../../../../profile/repository";
import { freeRelay } from "../../../../showcase/free-relay";
import { voiceRelay } from "../../../../showcase/ice-servers";
import { publishLiveSignal, readLiveSignals } from "../../../../showcase/live-room";
import { liveSignalSchema } from "../../../../showcase/live-signals";
import { liveSignalArtist } from "../../../../showcase/repository";

const headers = { "Cache-Control": "private, no-store" };
const uuid =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
const v4 = /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/;

function error(message: string, status: number) {
  return Response.json({ error: message }, { status, headers });
}

function connectionId(request: Request, performanceId: string, sessionId?: string) {
  const key = request.headers.get("x-kc-voice-key");
  if (!key || !v4.test(key)) return null;
  const bytes = createHash("sha256")
    .update(JSON.stringify([key, performanceId, sessionId ?? null]))
    .digest()
    .subarray(0, 16);
  bytes[6] = (bytes[6] & 15) | 64;
  bytes[8] = (bytes[8] & 63) | 128;
  const hex = bytes.toString("hex");
  return [
    hex.slice(0, 8),
    hex.slice(8, 12),
    hex.slice(12, 16),
    hex.slice(16, 20),
    hex.slice(20),
  ].join("-");
}

export async function GET(request: Request) {
  const query = new URL(request.url).searchParams;
  const performanceId = query.get("performanceId");
  const after = Number(query.get("after") ?? "0");
  if (
    !performanceId ||
    !uuid.test(performanceId) ||
    !Number.isInteger(after) ||
    after < 0 ||
    after > 2147483647
  )
    return error("Invalid live room query", 400);
  const [show, session] = await Promise.all([
    liveSignalArtist(performanceId),
    getSession(request.headers),
  ]);
  if (!show) return error("Performance is not live", 404);
  const id = connectionId(request, performanceId, session?.session.id);
  if (!id) return error("Missing live connection", 403);
  const expected = query.get("connectionId");
  if (expected && expected !== id) return error("Live connection changed", 403);
  const [signals, relay] = await Promise.all([
    readLiveSignals(performanceId, id, after),
    !query.has("connectionId") &&
    after === 0 &&
    session &&
    isSameOrigin(request) &&
    ["same-origin", null].includes(request.headers.get("sec-fetch-site"))
      ? (voiceRelay(
          {
            urls: process.env.WEBRTC_TURN_URLS,
            secret: process.env.WEBRTC_TURN_SECRET,
          },
          id,
        ) ??
        freeRelay(
          process.env.TURNIX_API_TOKEN,
          session.user.id,
          process.env.TURNIX_PREFERRED_REGION,
        ))
      : undefined,
  ]);
  return Response.json({ connectionId: id, relay, ...signals }, { headers });
}

export async function POST(request: Request) {
  if (request.headers.get("sec-fetch-site") === "cross-site" || !isSameOrigin(request))
    return error("Forbidden", 403);
  const payload = await limitedJson(request, 131072);
  if (payload.status !== 200) return error("Invalid live signal", payload.status);
  const parsed = liveSignalSchema.safeParse(payload.value);
  if (!parsed.success) return error("Invalid live signal", 400);
  const message = parsed.data;
  const [show, session] = await Promise.all([
    liveSignalArtist(message.performanceId),
    getSession(request.headers),
  ]);
  if (!show) return error("Performance is not live", 404);
  const artist = !!session && show.artist_user_id === session.user.id;
  if ((message.type === "performer-ready" || message.type === "offer") && !artist)
    return error("Only the live artist may broadcast", 403);
  if ((message.type === "answer" || message.type === "listener-ready") && artist)
    return error("Only listeners may send this signal", 403);
  const id = connectionId(request, message.performanceId, session?.session.id);
  if (!id || message.senderId !== id) return error("Live connection changed", 403);
  if (message.type === "reaction")
    message.displayName = session
      ? (await getPresenceProfile(session.user)).displayName
      : "Audience";
  const result = await publishLiveSignal(message, artist);
  if (result.status === "ended") return error("Performance is not live", 404);
  if (result.status === "limited") return error("Too many live signals", 429);
  return Response.json({ sequence: result.sequence }, { status: 201, headers });
}
