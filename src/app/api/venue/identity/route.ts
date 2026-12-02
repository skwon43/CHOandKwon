import { getSession } from "../../../../auth/server";
import { getPresenceProfile } from "../../../../profile/repository";
import { getSupabaseBrowserConfiguration } from "../../../../tracks/storage";

export async function GET(request: Request) {
  const session = await getSession(request.headers);
  const identity = session ? await getPresenceProfile(session.user) : null;
  const configuration = getSupabaseBrowserConfiguration();
  return Response.json(
    configuration
      ? {
          mode: "realtime",
          identity,
          supabaseUrl: configuration.url,
          publishableKey: configuration.publishableKey,
        }
      : { mode: "local", identity },
    { headers: { "Cache-Control": "private, no-store" } },
  );
}
