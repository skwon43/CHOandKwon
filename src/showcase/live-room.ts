import type { LiveSignal } from "./live-signals";

type StoredSignal = {
  sequence: number;
  createdAt: number;
  message: LiveSignal;
};
type LiveRoom = { sequence: number; messages: StoredSignal[] };
type LiveRoomGlobals = typeof globalThis & {
  kcShowcaseLiveRooms?: Map<string, LiveRoom>;
};

const globals = globalThis as LiveRoomGlobals;
const rooms = globals.kcShowcaseLiveRooms ?? new Map<string, LiveRoom>();
const retentionMs = 60_000;
const maximumMessages = 500;

export function publishLiveSignal(message: LiveSignal) {
  const room = rooms.get(message.performanceId) ?? { sequence: 0, messages: [] };
  room.sequence += 1;
  const now = Date.now();
  room.messages.push({ sequence: room.sequence, createdAt: now, message });
  room.messages = room.messages
    .filter((entry) => entry.createdAt > now - retentionMs)
    .slice(-maximumMessages);
  rooms.set(message.performanceId, room);
  return room.sequence;
}

export function readLiveSignals(
  performanceId: string,
  connectionId: string,
  after: number,
) {
  const room = rooms.get(performanceId);
  if (!room) return { cursor: 0, messages: [] as LiveSignal[] };
  return {
    cursor: room.sequence,
    messages: room.messages
      .filter(
        (entry) =>
          entry.sequence > after &&
          entry.message.senderId !== connectionId &&
          (!("targetId" in entry.message) || entry.message.targetId === connectionId),
      )
      .map((entry) => entry.message),
  };
}

globals.kcShowcaseLiveRooms = rooms;
