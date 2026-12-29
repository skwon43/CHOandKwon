export type ListenerMix = { track: number; voice: number };

export const originalMix: ListenerMix = { track: 100, voice: 100 };
export const vocalFocus: ListenerMix = { track: 45, voice: 100 };
export const trackOnly: ListenerMix = { track: 100, voice: 0 };

export function playbackLevels(master: number, distance: number, mix: ListenerMix) {
  const gain = master * distance;
  return {
    track: gain * (mix.track / 100),
    voice: gain * (mix.voice / 100),
  };
}
