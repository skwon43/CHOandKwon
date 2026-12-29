import type { WorldArtManifestUrl } from "./world-art-release";

import type { ShowDesk, Style } from "./world-show";
export type WorldPose = {
  x: number;
  y: number;
  floor: number;
  heading: number;
  clip: "Idle" | "Walk";
  /** Omitted for automatic movement, 0 for still, 1–9 for a selected dance. */
  dance?: number;
};

export type WorldSeatState = {
  seatId: string;
  phase: "sitting" | "seated" | "standing";
  /** Authoritative epoch milliseconds for the start of this phase. */
  startedAt: number;
};

export type WorldSeatCommand = { type: "sit"; seatId: string } | { type: "stand" };

export type WorldSeatRejection =
  | "unavailable"
  | "invalid-seat"
  | "too-far"
  | "blocked"
  | "occupied"
  | "already-seated"
  | "not-seated"
  | "transition";

export type WorldGuest = WorldPose & {
  id: string;
  displayName: string;
  role: "audience" | "performer";
  sequence: number;
  style?: Style;
  seat?: WorldSeatState;
};

export type WorldGesture = {
  id: string;
  actorId: string;
  targetId: string;
  startedAt: number;
};

export type WorldSnapshot = {
  selfId: string;
  active: boolean;
  full?: boolean;
  guests: WorldGuest[];
  awaitingPose?: boolean;
  desk?: ShowDesk;
  crowd?: {
    performanceId: string;
    energy: number;
    ovation?: { kind: "encore" | "cheer"; at: number };
    encores?: number;
    requested?: boolean;
  };
  seatsEnabled?: boolean;
  serverTime?: number;
  seatRejection?: WorldSeatRejection;
  gesture?: WorldGesture | null;
  gestureAvailable?: boolean;
  gestureConsent?: boolean | null;
};

export type WorldRealtime = {
  url: string;
  publishableKey: string;
  topic: string;
  token: string;
};

export type WorldBootstrap = {
  assetManifest: WorldArtManifestUrl;
  realtime: WorldRealtime | null;
};

export const WORLD_PREVIEW_BRANCH = "world-multiplayer-preview";
export const WORLD_PREVIEW_TOPIC = "preview:release-world-01";
