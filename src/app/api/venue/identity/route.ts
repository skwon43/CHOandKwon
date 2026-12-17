import { getSession } from "../../../../auth/server";
import { getPresenceProfile } from "../../../../profile/repository";

export async function GET(request: Request) {
  const session = await getSession(request.headers);
  const identity = session ? await getPresenceProfile(session.user) : null;
  const iceServers = (process.env.WEBRTC_STUN_URLS ?? "")
    .split(",")
    .map((entry) => entry.trim())
    .filter((entry) => /^stuns?:\/\//.test(entry));
  return Response.json(
    { mode: "local", identity, iceServers },
    { headers: { "Cache-Control": "private, no-store" } },
  );
}
