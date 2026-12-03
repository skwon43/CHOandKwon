export type PlaybackStatus =
  | "idle"
  | "joining"
  | "playing"
  | "buffering"
  | "paused"
  | "waiting"
  | "blocked"
  | "error";

export type ListeningState = {
  intent: "off" | "play" | "pause";
  playback: PlaybackStatus;
};

export type ListeningEvent =
  | "begin"
  | "pause"
  | "end"
  | "connect"
  | "playing"
  | "buffering"
  | "waiting"
  | "blocked"
  | "error";

export const idleListening: ListeningState = { intent: "off", playback: "idle" };

export function transitionListening(
  state: ListeningState,
  event: ListeningEvent,
): ListeningState {
  if (event === "end") return idleListening;
  if (event === "begin") return { intent: "play", playback: "joining" };
  if (event === "pause") {
    return state.intent === "off" ? state : { intent: "pause", playback: "paused" };
  }
  if (state.intent !== "play") return state;
  if (event === "blocked" || event === "error")
    return { intent: "pause", playback: event };
  const playback = event === "connect" ? "joining" : event;
  return state.playback === playback ? state : { intent: "play", playback };
}
