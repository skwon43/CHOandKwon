export const WORLD_CHAT_MAX_LENGTH = 200;
export const WORLD_CHAT_CONNECTION_HEADER = "x-world-connection-id";

export function worldChatPollDelay(emptyReads: number, background: boolean) {
  if (background) return 3600;
  return emptyReads >= 4 ? 1800 : 900;
}

export function shouldSubmitWorldChatKey({
  key,
  shiftKey,
  repeat,
  isComposing,
}: {
  key: string;
  shiftKey: boolean;
  repeat: boolean;
  isComposing: boolean;
}) {
  return key === "Enter" && !shiftKey && !repeat && !isComposing;
}

export type WorldChatMessage = {
  id: number;
  senderId: string;
  displayName: string;
  text: string;
  sentAt: number;
  clientId?: string;
};

export type WorldChatPage = {
  messages: WorldChatMessage[];
  hasMore: boolean;
  serverTime: number;
};

export function worldChatTextLength(text: string) {
  return Array.from(text).length;
}
