import { createRoomReturns } from "./world-space";
export const quietStage = { bass: 0, body: 0, air: 0, pulse: 0, strength: 0 };
export type MusicLevels = typeof quietStage;

// A short peak follower above a rolling bass floor accents attacks, not sustained notes.
export function createMusicEnvelope() {
  const levels = { ...quietStage };
  let floor = 0;
  function follow(from: number, to: number, dt: number, release = 0.2) {
    return from + (to - from) * (1 - Math.exp(-dt / (to > from ? 0.035 : release)));
  }
  return {
    levels,
    update(bins: Uint8Array, hz: number, dt: number) {
      function band(low: number, high: number) {
        let peak = 0;
        for (
          let i = Math.max(1, Math.ceil(low / hz));
          i < Math.min(bins.length, high / hz);
          i++
        ) {
          peak = Math.max(peak, bins[i]);
        }
        return Math.max(0, (peak - 40) / 215);
      }
      const bass = band(30, 160);
      const body = band(160, 2000);
      const air = band(2000, 11000);
      const accent = Math.min(1, Math.max(0, (bass - floor - 0.055) * 3.5));
      floor += (bass - floor) * (1 - Math.exp(-dt / 0.36));
      levels.bass = follow(levels.bass, bass, dt);
      levels.body = follow(levels.body, body, dt, 0.32);
      levels.air = follow(levels.air, air, dt, 0.14);
      levels.pulse = follow(levels.pulse, accent, dt, 0.19);
      levels.strength = follow(
        levels.strength,
        Math.min(1, 4 * Math.max(bass, body, air)),
        dt,
        0.85,
      );
      return levels;
    },
  };
}

type CaptureElement = HTMLAudioElement & { captureStream?: () => MediaStream };

// Tap a copy of the showcase only. Never route the shared player through Web Audio.
export function createStageMeter(element: HTMLAudioElement, signal: AbortSignal) {
  const player: CaptureElement = element;
  let context: AudioContext | undefined;
  let stream: MediaStream | undefined;
  let source: MediaStreamAudioSourceNode | undefined;
  let returns: ReturnType<typeof createRoomReturns> | undefined;
  let analyser: AnalyserNode | undefined;
  let bins = new Uint8Array(0);
  let envelope = createMusicEnvelope();
  let previous = -Infinity;
  let retryAfter = 0;

  function disconnect() {
    returns?.close();
    returns = undefined;
    source?.disconnect();
    analyser?.disconnect();
    for (const track of stream?.getTracks() ?? []) track.stop();
    stream = source = analyser = undefined;
    envelope = createMusicEnvelope();
    previous = -Infinity;
  }
  function unlock() {
    if (!player.captureStream || signal.aborted) return;
    try {
      context ??= new AudioContext();
      if (context.state === "suspended") void context.resume().catch(() => {});
    } catch {
      // Keep the timeline visuals if audio analysis is unavailable.
    }
  }
  window.addEventListener("click", unlock, { signal, capture: true });
  window.addEventListener("keydown", unlock, { signal, capture: true });
  player.addEventListener("playing", unlock, { signal });
  player.addEventListener("emptied", disconnect, { signal });
  player.addEventListener("pause", disconnect, { signal });
  if (!player.paused) unlock();
  signal.addEventListener(
    "abort",
    () => {
      disconnect();
      void context?.close().catch(() => {});
    },
    { once: true },
  );

  return (
    now: number,
    enabled: boolean,
    spatial?: { x: number; z: number; yaw: number },
  ) => {
    if (
      (!enabled && !spatial) ||
      player.paused ||
      player.muted ||
      !player.volume ||
      player.readyState < 2
    ) {
      if (stream) disconnect();
      return quietStage;
    }
    if (!player.captureStream || context?.state !== "running" || now < retryAfter)
      return quietStage;
    if (now - previous < 1000 / 30) return enabled ? envelope.levels : quietStage;
    try {
      if (!stream?.getAudioTracks().some((track) => track.readyState === "live")) {
        disconnect();
        stream = player.captureStream();
        source = context.createMediaStreamSource(stream);
        analyser = context.createAnalyser();
        analyser.fftSize = 2048;
        analyser.smoothingTimeConstant = 0.22;
        analyser.minDecibels = -88;
        analyser.maxDecibels = -8;
        bins = new Uint8Array(analyser.frequencyBinCount);
        source.connect(analyser);
      }
      if (!spatial && returns) {
        returns.close();
        returns = undefined;
      }
      if (spatial && source && typeof context.createStereoPanner === "function") {
        returns ??= createRoomReturns(context, source);
        returns.update(spatial.x, spatial.z, spatial.yaw, player.volume);
      }
      if (!enabled || !analyser) {
        previous = now;
        return quietStage;
      }
      analyser.getByteFrequencyData(bins);
      const dt = Math.min(0.1, (now - previous) / 1000);
      previous = now;
      return envelope.update(bins, context.sampleRate / analyser.fftSize, dt);
    } catch {
      disconnect();
      retryAfter = now + 3000;
      return quietStage;
    }
  };
}
