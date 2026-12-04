export type WorldPose = {
  x: number;
  y: number;
  floor: number;
  heading: number;
  clip: "Idle" | "Walk";
};

export type WorldGuest = WorldPose & {
  id: string;
  displayName: string;
  role: "audience" | "performer";
  sequence: number;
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
  guests: WorldGuest[];
  awaitingPose?: boolean;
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

export type WorldBootstrap = { realtime: WorldRealtime | null };

export const WORLD_PREVIEW_BRANCH = "world-multiplayer-preview";
export const WORLD_PREVIEW_TOPIC = "preview:release-world-01";
