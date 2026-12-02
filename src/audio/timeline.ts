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
};

export function sampleClock(
  session: PlaybackSession,
  requestSentAtMs: number,
  responseReceivedAtMs: number,
): ClockSample {
  return {
    session,
    clientMidpointMs: (requestSentAtMs + responseReceivedAtMs) / 2,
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
): number {
  const directGap = Math.abs(first - second) % duration;
  return Math.min(directGap, duration - directGap);
}
