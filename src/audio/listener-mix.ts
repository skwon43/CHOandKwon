export type ListenerMix = { track: number; voice: number };

export const originalMix: ListenerMix = { track: 100, voice: 100 };
// Only attenuate the local music channel. Never amplify a WebRTC track.
export const liveBalance: ListenerMix = { track: 35, voice: 100 };
export const vocalFocus: ListenerMix = { track: 18, voice: 100 };
export const voiceOnly: ListenerMix = { track: 0, voice: 100 };
export const trackOnly: ListenerMix = { track: 100, voice: 0 };

export function listenerBalance(
  personal: ListenerMix | null,
  vocalActivity: boolean,
  deviceVolumeOnly: boolean,
) {
  return personal ?? (vocalActivity && !deviceVolumeOnly ? liveBalance : originalMix);
}

// A music pause must never authorize voice in the next set or in a private preview.
export function keepsVoiceDuringPause(
  playback: string,
  performanceId: string | undefined,
  pausedFor: string | null,
  returning: boolean,
) {
  return (
    playback === "paused" &&
    !!performanceId &&
    pausedFor === performanceId &&
    !returning
  );
}

export function playbackLevels(master: number, distance: number, mix: ListenerMix) {
  const gain = master * distance;
  return {
    track: gain * (mix.track / 100),
    voice: gain * (mix.voice / 100),
  };
}
