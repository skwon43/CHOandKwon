export type Position = { x: number; z: number };

export type Guest = Position & {
  id: string;
  colorIndex: number;
  displayName: string | null;
  authenticated: boolean;
};

export type PresenceIdentity = {
  publicId: string;
  displayName: string;
};

export type PresenceSnapshot = { selfId: string; guests: Guest[] };

export type PresenceMessage =
  | { type: "sync"; key: string; position?: Position }
  | { type: "leave"; key: string };

export const venueBounds = {
  minX: -5,
  maxX: 5,
  minZ: -1.9,
  maxZ: 4.6,
};

export const avatarColors = ["#bea4e5", "#7bbaba", "#d99e77", "#9cacf0", "#cd8da1"];

export function clampPosition({ x, z }: Position): Position {
  return {
    x: Math.max(venueBounds.minX, Math.min(venueBounds.maxX, x)),
    z: Math.max(venueBounds.minZ, Math.min(venueBounds.maxZ, z)),
  };
}

export function parsePresenceMessage(value: unknown): PresenceMessage | null {
  if (!value || typeof value !== "object" || !("key" in value)) return null;
  const { key } = value;
  if (
    typeof key !== "string" ||
    !/^[a-f0-9]{8}-[a-f0-9]{4}-4[a-f0-9]{3}-[89ab][a-f0-9]{3}-[a-f0-9]{12}$/.test(
      key,
    ) ||
    !("type" in value)
  ) {
    return null;
  }

  if (value.type === "leave") return { type: "leave", key };
  if (value.type !== "sync") return null;
  if (!("position" in value)) return { type: "sync", key };

  const { position } = value;
  if (
    !position ||
    typeof position !== "object" ||
    !("x" in position) ||
    !("z" in position) ||
    typeof position.x !== "number" ||
    typeof position.z !== "number" ||
    !Number.isFinite(position.x) ||
    !Number.isFinite(position.z)
  ) {
    return null;
  }

  return {
    type: "sync",
    key,
    position: clampPosition({ x: position.x, z: position.z }),
  };
}
