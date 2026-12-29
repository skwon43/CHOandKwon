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
import {
  WORLD_ART_03_MANIFEST,
  type WorldArtManifestUrl,
  worldArtManifestForMode,
} from "./world-art-release";
import type {
  WorldGesture,
  WorldGuest,
  WorldSeatRejection,
  WorldSnapshot,
} from "./world-contract";
import { authorizeWorldGesture, getWorldGestureConfig } from "./world-gesture";
import {
  advanceWorldSeat,
  requestWorldSeat,
  seatReservationsBlockWalk,
} from "./world-seat-room";

import {
  advanceProgram,
  changeDesk,
  commands,
  liveCommands,
  type ShowDesk,
} from "./world-show";

const styleSchema = z
  .object({
    outfit: z.number().int().min(0).max(11),
    tone: z.number().int().min(0).max(7),
    hair: z.number().int().min(0).max(5),
    cut: z.number().int().min(0).max(3),
    shape: z.number().int().min(0).max(3),
  })
  .strict();

const programSchema = z
  .object({
    bpm: z.union([z.literal(0), z.number().min(72).max(180)]),
    offset: z.number().min(-0.5).max(0.5),
    drops: z.array(z.number().int().min(4).max(600)).max(10),
    cues: z
      .array(
        z
          .object({ at: z.number().int().min(0).max(600), action: z.enum(commands) })
          .strict(),
      )
      .max(12),
  })
  .strict()
  .refine(({ cues }) => cues.every((cue, i) => !i || cue.at > cues[i - 1].at));
const leaseMs = 5_000;
const playerSpeed = 3.6;

const motion = z
  .object({
    x: z.number().finite().min(-30).max(30),
    y: z.number().finite().min(-40).max(40),
    heading: z.number().finite().min(-Math.PI).max(Math.PI),
    clip: z.enum(["Idle", "Walk"]),
    dance: z.number().int().min(0).max(9).nullable().optional(),
  })
  .strict();
const sessionInput = { connectionId: z.string().uuid() };
export const worldMessage = z.discriminatedUnion("type", [
  z.object({ ...sessionInput, type: z.literal("join") }).strict(),
  z
    .object({
      ...sessionInput,
      type: z.literal("sync"),
      encoreFor: z.string().min(1).max(80).optional(),
      cheerFor: z.string().min(1).max(80).optional(),
      pose: motion.optional(),
      style: styleSchema.optional(),
      program: z
        .object({ performanceId: z.string().min(1).max(80), plan: programSchema })
        .strict()
        .optional(),
      command: z
        .object({
          performanceId: z.string().min(1).max(80),
          action: z.enum(liveCommands),
        })
        .strict()
        .optional(),
    })
    .strict(),
  z.object({ ...sessionInput, type: z.literal("leave") }).strict(),
  z
    .object({ ...sessionInput, type: z.literal("consent"), consent: z.boolean() })
    .strict(),
  z.object({ ...sessionInput, type: z.literal("gesture") }).strict(),
  z
    .object({
      ...sessionInput,
      type: z.literal("sit"),
      seatId: z.string().min(1).max(64),
    })
    .strict(),
  z.object({ ...sessionInput, type: z.literal("stand") }).strict(),
]);
export type WorldMessage = z.infer<typeof worldMessage>;

type WorldMember = {
  guest: WorldGuest;
  pose: StudioPose;
  connectionId: string;
  expiresAt: number;
  movedAt: number;
  encoreFor?: string;
  cheer?: { performanceId: string; at: number };
  consent: boolean;
};
export type WorldRoomState = {
  ovation?: {
    performanceId: string;
    at: number;
    kind: "encore" | "cheer";
    encoreShown: boolean;
  };
  measured?: { id: string; peak: number };
  members: Record<string, WorldMember>;
  gesture: WorldGesture | null;
  sequence?: number;
  desk?: ShowDesk;
  assetManifest?: WorldArtManifestUrl;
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
  performanceId,
  artistId,
  showStart,
  showEnd,
  savedStyle,
  message,
  mode,
  now,
  eventId,
  env = process.env,
}: {
  state: WorldRoomState;
  identity: PresenceIdentity;
  role: WorldGuest["role"];
  performanceId?: string;
  artistId?: string;
  showStart?: number;
  showEnd?: number;
  savedStyle?: WorldGuest["style"];
  message: WorldMessage;
  mode: "local" | "preview" | "production";
  now: number;
  eventId: string;
  env?: Readonly<Record<string, string | undefined>>;
}) {
  const assetManifest = worldArtManifestForMode(mode, {
    previewEnabled: env.WORLD_ART_03_PREVIEW_ENABLED === "1",
    productionEnabled: env.WORLD_ART_03_PRODUCTION_ENABLED === "1",
  });
  const seatsEnabled = assetManifest === WORLD_ART_03_MANIFEST;
  const plan: StudioPlan = seatsEnabled ? art03Plan : baselinePlan;
  const { publicId, displayName } = identity;
  let changed = false;
  if (state.assetManifest !== assetManifest) {
    const resetRoom = state.assetManifest !== undefined || seatsEnabled;
    if (resetRoom) {
      state.members = {};
      state.gesture = null;
    }
    state.assetManifest = assetManifest;
    changed = true;
  }
  if (state.desk && state.desk.performanceId !== performanceId) {
    delete state.desk;
    changed = true;
  }
  if (state.desk && showStart !== undefined) {
    const next = advanceProgram(state.desk, showStart, now);
    changed ||= next !== state.desk;
    state.desk = next;
  }
  const { members } = state;
  let sequence =
    state.sequence ??
    Math.max(0, ...Object.values(members).map(({ guest }) => guest.sequence));
  function nextSequence() {
    sequence += 1;
    state.sequence = sequence;
    return sequence;
  }
  for (const [id, member] of Object.entries(members)) {
    if (member.expiresAt > now) continue;
    delete members[id];
    changed = true;
  }

  function applySeatUpdate(
    member: WorldMember,
    update: NonNullable<ReturnType<typeof advanceWorldSeat>>,
  ) {
    if (update.pose) member.pose = update.pose;
    member.movedAt = now;
    member.guest = {
      ...member.guest,
      x: member.pose.x,
      y: member.pose.y,
      floor: member.pose.floor,
      heading: update.heading ?? member.guest.heading,
      clip: "Idle",
      seat: update.seat ?? undefined,
      sequence: nextSequence(),
    };
    changed = true;
  }

  if (seatsEnabled) {
    for (const member of Object.values(members)) {
      const update = advanceWorldSeat(plan, member, now);
      if (update) applySeatUpdate(member, update);
    }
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
  // Checked after expired leases are removed, under the same room lock as join.
  const limit = Number(env.WORLD_AUDIENCE_LIMIT);
  if (
    message.type === "join" &&
    !self &&
    role === "audience" &&
    Number.isSafeInteger(limit) &&
    limit > 0 &&
    Object.keys(members).filter((id) => id !== artistId).length >= limit
  ) {
    const snapshot: WorldSnapshot = {
      selfId: publicId,
      active: false,
      full: true,
      guests: [],
    };
    return { state, snapshot, changed, rejected: null, audience: 0 };
  }
  const entrance =
    seatsEnabled &&
    role === "performer" &&
    performanceId &&
    self?.guest.role !== "performer";
  const leavingDeck =
    self?.guest.role === "performer" &&
    role === "audience" &&
    self.pose.surface.startsWith("Stage");
  const arrival = entrance
    ? moveStudioPlayer(
        plan,
        { x: 0, y: 8.54, floor: 0.75, surface: "Stage" },
        [0, 0],
        role,
      ).pose
    : leavingDeck
      ? spawnFor(plan, Object.values(members), role)
      : undefined;
  if (
    message.type === "join" &&
    (!self || self.connectionId !== message.connectionId)
  ) {
    const pose = arrival ?? self?.pose ?? spawnFor(plan, Object.values(members), role);
    self = members[publicId] = {
      connectionId: message.connectionId,
      pose,
      expiresAt: now + leaseMs,
      movedAt: now,
      consent: false,
      guest: {
        id: publicId,
        ...(savedStyle ? { style: savedStyle } : {}),
        displayName,
        role,
        x: pose.x,
        y: pose.y,
        floor: pose.floor,
        heading: arrival ? (entrance ? Math.PI : 0) : (self?.guest.heading ?? 0),
        clip: "Idle",
        ...(!arrival && seatsEnabled && self?.guest.seat
          ? { seat: self.guest.seat }
          : {}),
        sequence: nextSequence(),
      },
    };
    changed = true;
  }

  let rejected: string | null = null;
  const seatCommand = message.type === "sit" || message.type === "stand";
  let seatRejection: WorldSeatRejection | undefined = seatCommand
    ? "unavailable"
    : undefined;
  if (self?.connectionId === message.connectionId) {
    if (message.type === "leave") {
      delete members[publicId];
      changed = true;
      self = undefined;
    } else {
      self.expiresAt = now + leaseMs;
      if (arrival && self.pose !== arrival) {
        self.pose = arrival;
        self.movedAt = now;
        const { x, y, floor } = arrival;
        self.guest = {
          ...self.guest,
          role,
          x,
          y,
          floor,
          heading: entrance ? Math.PI : 0,
          clip: "Idle",
          sequence: nextSequence(),
        };
        delete self.guest.seat;
        changed = true;
      }
      if (
        message.type === "sync" &&
        performanceId &&
        message.cheerFor === performanceId &&
        role === "audience" &&
        (self.cheer?.performanceId !== performanceId || now - self.cheer.at >= 3000)
      ) {
        self.cheer = { performanceId, at: now };
        changed = true;
      }
      if (
        message.type === "sync" &&
        performanceId &&
        message.encoreFor === performanceId &&
        role === "audience" &&
        self.encoreFor !== performanceId
      ) {
        self.encoreFor = performanceId;
        changed = true;
      }
      if (message.type === "sync" && message.program) {
        const { plan } = message.program;
        if (
          role === "performer" &&
          performanceId &&
          message.program.performanceId === performanceId &&
          showStart !== undefined &&
          showEnd !== undefined &&
          plan.drops.every(
            (t, i) =>
              showStart + 1000 * t < showEnd && (!i || t - plan.drops[i - 1] >= 4),
          ) &&
          plan.cues.every((c) => showStart + 1000 * c.at < showEnd)
        ) {
          const current =
            state.desk ?? changeDesk(undefined, performanceId, "Auto", now);
          state.desk = {
            ...current,
            program: plan,
            cursor: plan.cues.filter((c) => showStart + 1000 * c.at <= now).length,
          };
          changed = true;
        } else rejected = "invalid-program";
      }
      if (message.type === "sync" && message.command) {
        if (
          role === "performer" &&
          performanceId &&
          message.command.performanceId === performanceId
        ) {
          const desk = changeDesk(
            state.desk,
            performanceId,
            message.command.action,
            now,
          );
          changed ||=
            desk.rallyAt !== state.desk?.rallyAt ||
            desk.changedAt !== state.desk?.changedAt ||
            desk.gesture?.at !== state.desk?.gesture?.at;
          state.desk = desk;
        } else rejected = "not-performing";
      }
      if (message.type === "sync" && message.style) {
        self.guest = { ...self.guest, style: message.style, sequence: nextSequence() };
        changed = true;
      }
      if (seatCommand && seatsEnabled) {
        const { update, rejection } = requestWorldSeat(
          plan,
          self,
          Object.values(members),
          message,
          role,
          now,
        );
        seatRejection = rejection;
        if (update) {
          applySeatUpdate(self, update);
          if (
            state.gesture &&
            (state.gesture.actorId === publicId || state.gesture.targetId === publicId)
          ) {
            state.gesture = null;
          }
        }
      }
      const intent =
        !self.guest.seat && message.type === "sync" && now - self.movedAt >= 80
          ? message.pose
          : undefined;
      let dx = (intent?.x ?? self.pose.x) - self.pose.x;
      let dy = (intent?.y ?? self.pose.y) - self.pose.y;
      const displacement = Math.hypot(dx, dy);
      if (intent && displacement > 0) {
        const cap = playerSpeed * Math.min(0.3, (now - self.movedAt) / 1000) + 0.04;
        const scale = Math.min(1, cap / displacement);
        dx *= scale;
        dy *= scale;
      }
      let placement = self.guest.seat
        ? self.pose
        : moveStudioPlayer(plan, self.pose, [dx, dy], role).pose;
      if (
        seatsEnabled &&
        seatReservationsBlockWalk(plan, self, placement, Object.values(members))
      ) {
        placement = self.pose;
      }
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
      // An omitted field is a heartbeat, explicit null restores automatic motion.
      const selected = message.type === "sync" ? message.pose?.dance : undefined;
      const dance = selected === null ? undefined : (selected ?? previous.dance);
      if (intent) self.movedAt = now;
      if (
        walked ||
        placement.floor !== previous.floor ||
        previous.role !== role ||
        previous.clip !== clip ||
        previous.dance !== dance ||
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
          dance,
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
        const seatEngaged = self.guest.seat || partner?.guest.seat;
        const result =
          seatEngaged || !partner
            ? null
            : authorizeWorldGesture({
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
        } else {
          rejected = result
            ? result.reason
            : seatEngaged
              ? "seat-engaged"
              : "disconnected";
        }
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
  // Only the aggregate leaves the room. One audience account gets at most
  // one point, even when it changes dance and sends multiple reactions.
  let encores = 0;
  let cheering = 0;
  let points = 0,
    audience = 0;
  if (active && performanceId)
    for (const member of Object.values(members)) {
      const guest = member.guest;
      // The first audience poll may precede the artist's role transition.
      if (artistId ? guest.id === artistId : guest.role !== "audience") continue;
      audience++;
      if (member.encoreFor === performanceId) encores++;
      const moving = guest.seat
        ? 0
        : guest.clip === "Walk"
          ? 0.15
          : guest.dance
            ? 0.45
            : 0;
      const recent =
        member.cheer?.performanceId === performanceId
          ? Math.min(1, Math.max(0, (12000 - (now - member.cheer.at)) / 9000))
          : 0;
      if (recent === 1) cheering++;
      points += moving + (1 - moving) * recent;
    }
  // One vote per active audience account. A new cue requires a fresh signal,
  // so polling and late joins cannot restart the effect.
  if (active && performanceId && message.type === "sync" && role === "audience") {
    const previous =
      state.ovation?.performanceId === performanceId ? state.ovation : undefined;
    const encore =
      encores >= 3 && !previous?.encoreShown && message.encoreFor === performanceId;
    const wave =
      cheering >= 3 &&
      self?.cheer?.at === now &&
      message.cheerFor === performanceId &&
      (!previous || now - previous.at >= 12000);
    if (encore || wave) {
      state.ovation = {
        performanceId,
        at: now,
        kind: encore ? "encore" : "cheer",
        encoreShown: encore || !!previous?.encoreShown,
      };
      changed = true;
    }
  }
  const cue = state.ovation;
  const snapshot: WorldSnapshot = {
    ...(active && performanceId
      ? {
          crowd: {
            performanceId,
            ...(cue &&
            cue.performanceId === performanceId &&
            now >= cue.at &&
            now - cue.at < 3200
              ? { ovation: { kind: cue.kind, at: cue.at } }
              : {}),
            ...(encores
              ? {
                  encores,
                  ...(self?.encoreFor === performanceId ? { requested: true } : {}),
                }
              : {}),
            energy: audience ? Math.round((100 * points) / audience) : 0,
          },
        }
      : {}),
    selfId: publicId,
    ...(active && state.desk ? { desk: state.desk } : {}),
    active,
    guests: Object.values(members).map(({ guest }) => guest),
    ...(seatsEnabled ? { seatsEnabled: true, serverTime: now } : {}),
    ...(seatRejection ? { seatRejection } : {}),
    gesture: active ? relevantGesture : null,
    gestureAvailable: Boolean(
      active &&
        !self?.guest.seat &&
        access?.developerId === publicId &&
        !members[access.partnerId]?.guest.seat &&
        members[access.partnerId]?.consent,
    ),
    gestureConsent:
      active && access?.partnerId === publicId ? Boolean(self?.consent) : null,
  };
  return { state, snapshot, changed, rejected, audience };
}
