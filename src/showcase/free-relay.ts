import { z } from "zod";
import { iceUrls } from "./ice-servers";

const usage = z.object({
  current_plan: z.string().trim().toUpperCase().pipe(z.literal("FREE")),
  is_overage_available: z.literal(false),
  current_period_usage_gb: z.number().nonnegative(),
  // Spelling is part of the provider's API.
  limit_before_avarage_gb: z.number().positive(),
});
const reply = z.object({
  expiresAt: z.string().datetime(),
  iceServers: z.tuple([
    z.object({ urls: z.array(z.string()) }),
    z.object({
      username: z.string().uuid(),
      credential: z.string().min(1).max(256),
      urls: z.array(z.string().max(256)).max(8),
    }),
  ]),
});
const endpoint = "https://turnix.io/api/v1/";
const relayUrl =
  /^(?:turn:[a-z0-9-]+\.turnix\.io:3478\?transport=(?:udp|tcp)|turns:[a-z0-9-]+\.turnix\.io:443\?transport=tcp)$/;

// Suppress bursts within one server instance. The provider enforces the
// account-wide free quota. Never share credentials between participants.
const attempts = new Map<string, number>();
export async function freeRelay(
  token: string | undefined,
  userId: string,
  preferredRegion?: string,
) {
  if (!token?.trim()) return;
  const now = Date.now();
  for (const [id, since] of attempts) {
    if (now - since < 60_000) break;
    attempts.delete(id);
  }
  const recent = attempts.get(userId);
  if ((recent !== undefined && now - recent < 3000) || attempts.size >= 512) return;
  attempts.delete(userId);
  attempts.set(userId, now);

  // One bounded budget for both requests. No user ID, IP or room is forwarded.
  const options = {
    headers: {
      Authorization: `Bearer ${token.trim()}`,
      "Content-Type": "application/json",
    },
    cache: "no-store",
    redirect: "error",
    // A cold plan lookup alone can take 3s before the credential POST.
    signal: AbortSignal.timeout(4000),
  } as const;
  try {
    const plan = await fetch(`${endpoint}usage/current`, options);
    if (!plan.ok) return;
    const quota = usage.parse(await plan.json());
    if (quota.current_period_usage_gb >= quota.limit_before_avarage_gb) return;
    const region = preferredRegion?.trim().toLowerCase();
    const preferred = region && /^[a-z0-9-]{1,40}$/.test(region) ? region : undefined;
    const issued = await fetch(`${endpoint}credentials/ice`, {
      ...options,
      method: "POST",
      body: JSON.stringify({ ttl: 900, preferred_region: preferred }),
    });
    if (!issued.ok) return;
    const result = reply.parse(await issued.json());
    const remaining = Date.parse(result.expiresAt) - Date.now();
    if (!(remaining >= 600_000 && remaining <= 930_000)) return;
    const { username, credential, urls } = result.iceServers[1];
    const approved = iceUrls(
      urls.filter((url) => relayUrl.test(url)).join(","),
      "turn",
    );
    if (!approved.length || credential === token.trim()) return;
    return { urls: approved, username, credential };
  } catch {
    // No provider error bodies or credentials in logs. STUN is independent.
    return;
  }
}
