export const WORLD_SOCIAL_MESSAGE_MAX_LENGTH = 1000;

export const WORLD_SOCIAL_RELATION_ACTIONS = [
  "request",
  "accept",
  "decline",
  "cancel",
  "remove",
  "block",
  "unblock",
] as const;

export type WorldSocialRelationAction = (typeof WORLD_SOCIAL_RELATION_ACTIONS)[number];

export type WorldSocialRelation =
  | "none"
  | "incoming"
  | "outgoing"
  | "friends"
  | "blocked"
  | "unavailable";

export type WorldSocialPerson = {
  publicId: string;
  displayName: string;
  online: boolean;
  venue: string | null;
  unread: number;
};

export type WorldSocialSummary = {
  incomingCount: number;
  unreadCount: number;
  visibilityKey: string;
};

export type WorldSocialSnapshot = WorldSocialSummary & {
  friends: WorldSocialPerson[];
  incoming: WorldSocialPerson[];
  outgoing: WorldSocialPerson[];
  blocked: WorldSocialPerson[];
  shareVenue: boolean;
};

export type WorldSocialMessage = {
  id: number;
  senderId: string;
  text: string;
  sentAt: number;
  clientId?: string;
};

export type WorldSocialMessagePage = {
  messages: WorldSocialMessage[];
  hasMore: boolean;
};

export function worldSocialMessageLength(text: string) {
  return Array.from(text).length;
}
