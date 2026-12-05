export type AudioTrack = {
  id: string;
  title: string;
  src: string;
  durationSeconds: number;
};

export type PlaybackSession = {
  track: AudioTrack;
  startedAtMs: number;
  serverTimeMs: number;
  loop?: boolean;
};

export type ClockSample = {
  session: PlaybackSession;
  clientMidpointMs: number;
  roundTripMs: number;
};

export function isSamePlaybackRun(
  first: PlaybackSession | null,
  second: PlaybackSession,
) {
  return (
    first?.track.id === second.track.id &&
    first.track.src === second.track.src &&
    first.startedAtMs === second.startedAtMs &&
    (first.loop !== false) === (second.loop !== false)
  );
}

export function sampleClock(
  session: PlaybackSession,
  requestSentAtMs: number,
  responseReceivedAtMs: number,
  serverProcessingMs = 0,
): ClockSample {
  const processing = Number.isFinite(serverProcessingMs)
    ? Math.max(0, serverProcessingMs)
    : 0;
  const roundTripMs = Math.max(0, responseReceivedAtMs - requestSentAtMs - processing);
  return {
    session,
    // The server timestamp is sampled before it reads the shared timeline.
    clientMidpointMs: requestSentAtMs + roundTripMs / 2,
    roundTripMs,
  };
}

export function getSharedPosition(sample: ClockSample, clientNowMs: number): number {
  const { session, clientMidpointMs } = sample;
  const elapsedMs =
    session.serverTimeMs - session.startedAtMs + clientNowMs - clientMidpointMs;
  const elapsedSeconds = Math.max(0, elapsedMs) / 1000;
  return session.loop === false
    ? Math.min(elapsedSeconds, session.track.durationSeconds)
    : elapsedSeconds % session.track.durationSeconds;
}

export function getPositionGap(
  first: number,
  second: number,
  duration: number,
  loop = true,
): number {
  const directGap = Math.abs(first - second);
  if (!loop || duration <= 0) return directGap;
  const wrappedGap = directGap % duration;
  return Math.min(wrappedGap, duration - wrappedGap);
}
