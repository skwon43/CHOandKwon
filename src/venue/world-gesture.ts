export type WorldGestureMode = "local" | "preview" | "production";

export type WorldGestureEnv = Readonly<Record<string, string | undefined>>;

type WorldGestureParticipant = Readonly<{
  id: string;
  x: number;
  y: number;
  floor: number;
  heading: number;
  connected: boolean;
  consent: boolean;
}>;

type WorldGestureRequest = {
  mode: WorldGestureMode;
  env: WorldGestureEnv;
  actor: WorldGestureParticipant;
  target: WorldGestureParticipant | null;
  now: number;
  lastAt: number | null;
};

type DenialReason =
  | "disabled"
  | "forbidden"
  | "disconnected"
  | "consent_required"
  | "invalid_state"
  | "out_of_range"
  | "cooldown";

type WorldGestureAuthorization =
  | { ok: true; actorId: string; targetId: string; at: number }
  | { ok: false; reason: DenialReason };

const uuid =
  /^[a-f0-9]{8}-[a-f0-9]{4}-[1-8][a-f0-9]{3}-[89ab][a-f0-9]{3}-[a-f0-9]{12}$/i;
const gestureRange = 1.5;
const gestureCooldownMs = 2_000;

export function getWorldGestureConfig(mode: WorldGestureMode, env: WorldGestureEnv) {
  if (env.WORLD_EASTER_ENABLED !== "true" || env.VERCEL_ENV === "production")
    return null;
  const isPreview = mode === "preview" && env.VERCEL_ENV === "preview";
  const isLocal =
    mode === "local" &&
    env.WORLD_EASTER_ALLOW_LOCAL === "true" &&
    env.VERCEL !== "1" &&
    (env.VERCEL_ENV === undefined || env.VERCEL_ENV === "development");
  if (!isPreview && !isLocal) return null;

  const developerId = env.WORLD_EASTER_DEVELOPER_ID?.toLowerCase();
  const partnerId = env.WORLD_EASTER_PARTNER_ID?.toLowerCase();
  if (
    !developerId ||
    !partnerId ||
    developerId === partnerId ||
    !uuid.test(developerId) ||
    !uuid.test(partnerId)
  ) {
    return null;
  }
  return { developerId, partnerId };
}

/** Use the server's latest participant records and apply the result in the room's locked action update. */
export function authorizeWorldGesture({
  mode,
  env,
  actor,
  target,
  now,
  lastAt,
}: WorldGestureRequest): WorldGestureAuthorization {
  const config = getWorldGestureConfig(mode, env);
  if (!config) return { ok: false, reason: "disabled" };
  if (
    actor.id.toLowerCase() !== config.developerId ||
    (target && target.id.toLowerCase() !== config.partnerId)
  ) {
    return { ok: false, reason: "forbidden" };
  }
  if (actor.connected !== true || target?.connected !== true) {
    return { ok: false, reason: "disconnected" };
  }
  if (target.consent !== true) return { ok: false, reason: "consent_required" };
  if (
    ![
      actor.x,
      actor.y,
      actor.floor,
      actor.heading,
      target.x,
      target.y,
      target.floor,
      target.heading,
      now,
    ].every(Number.isFinite) ||
    now < 0 ||
    (lastAt !== null && (!Number.isFinite(lastAt) || lastAt < 0))
  ) {
    return { ok: false, reason: "invalid_state" };
  }
  if (
    Math.hypot(actor.x - target.x, actor.y - target.y, actor.floor - target.floor) >
    gestureRange
  ) {
    return { ok: false, reason: "out_of_range" };
  }
  if (lastAt !== null && now - lastAt < gestureCooldownMs)
    return { ok: false, reason: "cooldown" };
  return { ok: true, actorId: config.developerId, targetId: config.partnerId, at: now };
}
