import { z } from "zod";
import art03Plan from "../../public/world/art-03/club_plan.json";
import baselinePlan from "../../public/world/club_plan.json";
import type { PresenceIdentity } from "./presence";
import {
  getStudioSpawn,
  moveStudioPlayer,
  type StudioPlan,
  type StudioPose,
} from "./studio-motion";
import { WORLD_ART_03_MANIFEST, worldArtManifestForMode } from "./world-art-release";
import type { WorldGesture, WorldGuest, WorldSnapshot } from "./world-contract";
import { authorizeWorldGesture, getWorldGestureConfig } from "./world-gesture";

const leaseMs = 5_000;
const playerSpeed = 3.6;

const motion = z
  .object({
    x: z.number().finite().min(-30).max(30),
    y: z.number().finite().min(-40).max(40),
    heading: z.number().finite().min(-Math.PI).max(Math.PI),
    clip: z.enum(["Idle", "Walk"]),
  })
  .strict();
const sessionInput = { connectionId: z.string().uuid() };
export const worldMessage = z.discriminatedUnion("type", [
  z.object({ ...sessionInput, type: z.literal("join") }).strict(),
  z
    .object({ ...sessionInput, type: z.literal("sync"), pose: motion.optional() })
    .strict(),
  z.object({ ...sessionInput, type: z.literal("leave") }).strict(),
  z
    .object({ ...sessionInput, type: z.literal("consent"), consent: z.boolean() })
    .strict(),
  z.object({ ...sessionInput, type: z.literal("gesture") }).strict(),
]);
export type WorldMessage = z.infer<typeof worldMessage>;

type WorldMember = {
  guest: WorldGuest;
  pose: StudioPose;
  connectionId: string;
  expiresAt: number;
  movedAt: number;
  consent: boolean;
};
export type WorldRoomState = {
  members: Record<string, WorldMember>;
  gesture: WorldGesture | null;
  sequence?: number;
};
export function emptyWorldRoom(): WorldRoomState {
  return { members: {}, gesture: null, sequence: 0 };
}

function spawnFor(plan: StudioPlan, members: WorldMember[], role: WorldGuest["role"]) {
  const spawn = getStudioSpawn(plan);
  for (const offset of [0, -0.72, 0.72, -1.44, 1.44]) {
    const pose = moveStudioPlayer(plan, spawn, [offset, 0], role).pose;
    if (
      members.every(
        ({ guest }) => Math.hypot(guest.x - pose.x, guest.y - pose.y) >= 0.6,
      )
    )
      return pose;
  }
  return spawn;
}

export function updateWorldRoom({
  state,
  identity,
  role,
  message,
  mode,
  now,
  eventId,
  env = process.env,
}: {
  state: WorldRoomState;
  identity: PresenceIdentity;
  role: WorldGuest["role"];
  message: WorldMessage;
  mode: "local" | "preview" | "production";
  now: number;
  eventId: string;
  env?: Readonly<Record<string, string | undefined>>;
}) {
  const plan: StudioPlan =
    worldArtManifestForMode(mode) === WORLD_ART_03_MANIFEST ? art03Plan : baselinePlan;
  const { publicId, displayName } = identity;
  const { members } = state;
  let sequence =
    state.sequence ??
    Math.max(0, ...Object.values(members).map(({ guest }) => guest.sequence));
  function nextSequence() {
    sequence += 1;
    state.sequence = sequence;
    return sequence;
  }
  let changed = false;
  for (const [id, member] of Object.entries(members)) {
    if (member.expiresAt > now) continue;
    delete members[id];
    changed = true;
  }

  const gestureEnv = {
    VERCEL: env.VERCEL,
    VERCEL_ENV: env.VERCEL_ENV,
    WORLD_EASTER_ENABLED: env.WORLD_EASTER_ENABLED,
    WORLD_EASTER_ALLOW_LOCAL: env.WORLD_EASTER_ALLOW_LOCAL,
    WORLD_EASTER_DEVELOPER_ID: env.WORLD_EASTER_DEVELOPER_ID,
    WORLD_EASTER_PARTNER_ID: env.WORLD_EASTER_PARTNER_ID,
  };
  const access = getWorldGestureConfig(mode, gestureEnv);
  let self: WorldMember | undefined = members[publicId];
  if (
    message.type === "join" &&
    (!self || self.connectionId !== message.connectionId)
  ) {
    const pose = self?.pose ?? spawnFor(plan, Object.values(members), role);
    self = members[publicId] = {
      connectionId: message.connectionId,
      pose,
      expiresAt: now + leaseMs,
      movedAt: now,
      consent: false,
      guest: {
        id: publicId,
        displayName,
        role,
        x: pose.x,
        y: pose.y,
        floor: pose.floor,
        heading: self?.guest.heading ?? 0,
        clip: "Idle",
        sequence: nextSequence(),
      },
    };
    changed = true;
  }

  let rejected: string | null = null;
  if (self?.connectionId === message.connectionId) {
    if (message.type === "leave") {
      delete members[publicId];
      changed = true;
      self = undefined;
    } else {
      self.expiresAt = now + leaseMs;
      const intent =
        message.type === "sync" && now - self.movedAt >= 80 ? message.pose : undefined;
      let dx = (intent?.x ?? self.pose.x) - self.pose.x;
      let dy = (intent?.y ?? self.pose.y) - self.pose.y;
      const displacement = Math.hypot(dx, dy);
      if (intent && displacement > 0) {
        const cap = playerSpeed * Math.min(0.3, (now - self.movedAt) / 1000) + 0.04;
        const scale = Math.min(1, cap / displacement);
        dx *= scale;
        dy *= scale;
      }
      const placement = moveStudioPlayer(plan, self.pose, [dx, dy], role).pose;
      const walked =
        Math.hypot(placement.x - self.pose.x, placement.y - self.pose.y) > 0.001;
      const heading = intent?.heading ?? self.guest.heading;
      const clip =
        walked && intent?.clip === "Walk"
          ? "Walk"
          : intent || now - self.movedAt > 280
            ? "Idle"
            : self.guest.clip;
      const previous = self.guest;
      if (intent) self.movedAt = now;
      if (
        walked ||
        placement.floor !== previous.floor ||
        previous.role !== role ||
        previous.clip !== clip ||
        Math.abs(previous.heading - heading) > 0.003 ||
        previous.displayName !== displayName
      ) {
        self.pose = placement;
        self.guest = {
          ...previous,
          displayName,
          role,
          heading,
          clip,
          x: placement.x,
          y: placement.y,
          floor: placement.floor,
          sequence: nextSequence(),
        };
        changed = true;
      }
      if (message.type === "consent" && access?.partnerId === publicId) {
        self.consent = message.consent;
        changed = true;
      }
      if (message.type === "gesture") {
        const partner = access && members[access.partnerId];
        const result =
          partner &&
          authorizeWorldGesture({
            mode,
            env: gestureEnv,
            now,
            lastAt: state.gesture?.startedAt ?? null,
            actor: { ...self.guest, connected: true, consent: self.consent },
            target: { ...partner.guest, connected: true, consent: partner.consent },
          });
        if (result?.ok) {
          state.gesture = {
            id: eventId,
            actorId: result.actorId,
            targetId: result.targetId,
            startedAt: result.at,
          };
          changed = true;
        } else rejected = result?.reason ?? "disconnected";
      }
    }
  }

  const active = self?.connectionId === message.connectionId;
  const relevantGesture =
    state.gesture &&
    now - state.gesture.startedAt < 1800 &&
    (state.gesture.actorId === publicId || state.gesture.targetId === publicId)
      ? state.gesture
      : null;
  const snapshot: WorldSnapshot = {
    selfId: publicId,
    active,
    guests: Object.values(members).map(({ guest }) => guest),
    gesture: active ? relevantGesture : null,
    gestureAvailable: Boolean(
      active && access?.developerId === publicId && members[access.partnerId]?.consent,
    ),
    gestureConsent:
      active && access?.partnerId === publicId ? Boolean(self?.consent) : null,
  };
  return { state, snapshot, changed, rejected };
}
