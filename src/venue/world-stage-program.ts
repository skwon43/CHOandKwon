import type { ShowcasePerformanceView } from "../showcase/types";

// The server sorts by start time, then queue position. Never infer live status from a local clock.
export function stageProgram(
  connected: boolean,
  trackId: string | undefined,
  schedule: readonly ShowcasePerformanceView[],
) {
  const live =
    connected && trackId
      ? schedule.find((item) => item.id === trackId && item.status === "live")
      : undefined;
  const next = connected
    ? schedule.find((item) => item.status === "scheduled")
    : undefined;
  return { live, next, card: trackId ? live : next };
}

export function finishedSet(
  previous: ShowcasePerformanceView | undefined,
  current: ShowcasePerformanceView | undefined,
  serverTime: number,
) {
  if (previous?.status !== "live" || previous.id === current?.id) return;
  const elapsed = serverTime - Date.parse(previous.endsAt);
  if (elapsed >= 0 && elapsed < 45_000) return previous;
}
