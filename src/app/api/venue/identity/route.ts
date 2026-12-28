import { getSession } from "../../../../auth/server";
import { getPresenceProfile } from "../../../../profile/repository";
import { iceUrls } from "../../../../showcase/ice-servers";

export async function GET(request: Request) {
  const session = await getSession(request.headers);
  const identity = session ? await getPresenceProfile(session.user) : null;
  const iceServers = iceUrls(process.env.WEBRTC_STUN_URLS, "stun");
  return Response.json(
    { mode: "local", identity, iceServers },
    { headers: { "Cache-Control": "private, no-store" } },
  );
}
