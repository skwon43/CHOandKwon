export type VocalPreset = "natural" | "warm" | "bright" | "speech";

export type VocalSettings = {
  preset: VocalPreset | "custom";
  inputGainDb: number;
  highpassHz: number;
  warmthDb: number;
  presenceDb: number;
  compression: number;
  reverb: number;
  echoCancellation: boolean;
  noiseSuppression: boolean;
  autoGainControl: boolean;
};

export const vocalPresets: Record<VocalPreset, VocalSettings> = {
  natural: {
    preset: "natural",
    inputGainDb: 0,
    highpassHz: 70,
    warmthDb: 0,
    presenceDb: 0,
    compression: 0.25,
    reverb: 0.06,
    echoCancellation: false,
    noiseSuppression: false,
    autoGainControl: false,
  },
  warm: {
    preset: "warm",
    inputGainDb: 1,
    highpassHz: 80,
    warmthDb: 3,
    presenceDb: 1,
    compression: 0.4,
    reverb: 0.14,
    echoCancellation: false,
    noiseSuppression: false,
    autoGainControl: false,
  },
  bright: {
    preset: "bright",
    inputGainDb: 0,
    highpassHz: 95,
    warmthDb: -1,
    presenceDb: 4,
    compression: 0.35,
    reverb: 0.1,
    echoCancellation: false,
    noiseSuppression: false,
    autoGainControl: false,
  },
  speech: {
    preset: "speech",
    inputGainDb: 0,
    highpassHz: 120,
    warmthDb: -2,
    presenceDb: 3,
    compression: 0.65,
    reverb: 0,
    echoCancellation: true,
    noiseSuppression: true,
    autoGainControl: true,
  },
};

export const defaultVocalSettings = vocalPresets.natural;

export function decibelsToGain(decibels: number) {
  return 10 ** (decibels / 20);
}

export function vocalCaptureConstraints(
  settings: VocalSettings,
  deviceId: string,
): MediaTrackConstraints {
  return {
    channelCount: { ideal: 1 },
    sampleRate: { ideal: 48_000 },
    sampleSize: { ideal: 16 },
    echoCancellation: settings.echoCancellation,
    noiseSuppression: settings.noiseSuppression,
    autoGainControl: settings.autoGainControl,
    ...(deviceId ? { deviceId: { exact: deviceId } } : {}),
  };
}

export type LiveVocalChain = {
  headphones: (enabled: boolean) => void;
  monitor: (
    target: { current: HTMLMeterElement | null },
    onHot?: (hot: boolean) => void,
  ) => void;
  stream: MediaStream;
  update: (settings: VocalSettings) => void;
  close: () => Promise<void>;
};

export function vocalCeiling(sample: number) {
  const amplitude = Math.abs(sample);
  return amplitude <= 0.76
    ? sample
    : Math.sign(sample) * (0.76 + 0.21 * Math.tanh((amplitude - 0.76) / 0.21));
}
function impulse(context: AudioContext) {
  const length = Math.round(context.sampleRate * 0.55);
  const buffer = context.createBuffer(2, length, context.sampleRate);
  for (let channel = 0; channel < buffer.numberOfChannels; channel += 1) {
    const data = buffer.getChannelData(channel);
    for (let index = 0; index < length; index += 1) {
      const decay = (1 - index / length) ** 2.8;
      data[index] = (Math.random() * 2 - 1) * decay;
    }
  }
  return buffer;
}

export async function createLiveVocalChain(
  sourceStream: MediaStream,
  initial: VocalSettings,
): Promise<LiveVocalChain> {
  const context = new AudioContext({ latencyHint: "interactive", sampleRate: 48_000 });
  const source = context.createMediaStreamSource(sourceStream);
  const input = context.createGain();
  const highpass = context.createBiquadFilter();
  const warmth = context.createBiquadFilter();
  const presence = context.createBiquadFilter();
  const compressor = context.createDynamicsCompressor();
  const dry = context.createGain();
  const convolver = context.createConvolver();
  const wet = context.createGain();
  const destination = context.createMediaStreamDestination();
  const guard = context.createWaveShaper();
  guard.curve = Float32Array.from({ length: 4097 }, (_, i) =>
    vocalCeiling(i / 2048 - 1),
  );
  guard.connect(destination);

  highpass.type = "highpass";
  highpass.Q.value = 0.7;
  warmth.type = "lowshelf";
  warmth.frequency.value = 180;
  presence.type = "peaking";
  presence.frequency.value = 3_200;
  presence.Q.value = 0.8;
  convolver.buffer = impulse(context);

  source.connect(input).connect(highpass).connect(warmth).connect(presence);
  presence.connect(compressor);
  compressor.connect(dry).connect(guard);
  compressor.connect(convolver).connect(wet).connect(guard);

  function update(settings: VocalSettings) {
    const now = context.currentTime;
    input.gain.setTargetAtTime(decibelsToGain(settings.inputGainDb), now, 0.01);
    highpass.frequency.setTargetAtTime(settings.highpassHz, now, 0.01);
    warmth.gain.setTargetAtTime(settings.warmthDb, now, 0.01);
    presence.gain.setTargetAtTime(settings.presenceDb, now, 0.01);
    compressor.threshold.setTargetAtTime(-8 - settings.compression * 28, now, 0.01);
    compressor.knee.setTargetAtTime(8 + settings.compression * 18, now, 0.01);
    compressor.ratio.setTargetAtTime(1 + settings.compression * 7, now, 0.01);
    compressor.attack.setTargetAtTime(0.004 + settings.compression * 0.012, now, 0.01);
    compressor.release.setTargetAtTime(0.12 + settings.compression * 0.2, now, 0.01);
    dry.gain.setTargetAtTime(1 - settings.reverb * 0.35, now, 0.01);
    wet.gain.setTargetAtTime(settings.reverb, now, 0.01);
  }

  update(initial);
  try {
    await context.resume();
  } catch (error) {
    await context.close();
    throw error;
  }
  // This branch stays disconnected during broadcast. Monitoring is local and opt-in.
  let monitorGain: GainNode | undefined;
  let timer: number | undefined;
  return {
    headphones(enabled) {
      if (enabled && !monitorGain) {
        monitorGain = context.createGain();
        monitorGain.gain.value = 0.16;
        guard.connect(monitorGain);
        monitorGain.connect(context.destination);
      } else if (!enabled && monitorGain) {
        guard.disconnect(monitorGain);
        monitorGain.disconnect();
        monitorGain = undefined;
      }
    },
    monitor(target, onHot) {
      const analyser = context.createAnalyser();
      analyser.fftSize = 2048;
      guard.connect(analyser);
      const samples = new Float32Array(analyser.fftSize);
      window.clearInterval(timer);
      let previous = false,
        lastHigh = -Infinity;
      timer = window.setInterval(() => {
        if (!target.current && !onHot) return;
        analyser.getFloatTimeDomainData(samples);
        let peak = 0;
        for (const value of samples) peak = Math.max(peak, Math.abs(value));
        const db = Math.max(-60, 20 * Math.log10(peak));
        if (target.current) target.current.value = db;
        if (onHot) {
          const now = performance.now();
          if (db >= -3) lastHigh = now;
          const hot = now - lastHigh < 1500;
          if (hot !== previous) onHot(hot);
          previous = hot;
        }
      }, 80);
    },
    stream: destination.stream,
    update,
    async close() {
      window.clearInterval(timer);
      for (const track of destination.stream.getTracks()) track.stop();
      source.disconnect();
      guard.disconnect();
      convolver.disconnect();
      await context.close();
    },
  };
}
