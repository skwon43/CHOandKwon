// Short, original bursts of filtered noise. Never connected to the microphone,
// music analyser or recording stream. One buffer per effect per venue.
export type StageSound = "fog" | "confetti";
export const defaultFx = 35;

export function effectSamples(kind: StageSound, rate = 24000) {
  const fog = kind === "fog";
  const data = new Float32Array(Math.round(rate * (fog ? 1.32 : 0.92)));
  let seed = 17343;
  function noise() {
    seed = (Math.imul(seed, 1664525) + 1013904223) | 0;
    return seed / 2147483648;
  }
  let low = 0,
    mid = 0,
    air = 0,
    crackle = 0;
  for (let i = 0; i < data.length; i++) {
    const t = i / rate;
    const n = noise();
    low += 0.045 * (n - low);
    mid += 0.35 * (n - mid);
    air += 0.8 * (n - air);
    if (fog) {
      const envelope = Math.min(1, t * 16) * Math.min(1, (1.32 - t) * 1.15);
      data[i] =
        envelope *
        (0.32 * low + 0.17 * (mid - low) + 0.07 * (air - mid)) *
        (0.88 + 0.12 * Math.sin(15 * t));
    } else {
      // Pressure release, followed by scattered paper ticks.
      if (noise() > 0.989 && t > 0.035) crackle = 1;
      crackle *= 0.966;
      data[i] =
        Math.min(1, t * 460) *
        ((0.94 * low + 0.48 * mid) * Math.exp(-27 * t) +
          (air - mid) * crackle * 0.45 * (1 - t / 0.92) ** 2);
    }
  }
  return data;
}

// Follow the actual visible plume, including auto cues. Never replay a tail on entry.
export function createEffectEdges() {
  let lastFog = -1,
    lastConfetti = 0,
    lastShot = -Infinity,
    lastCloud = -Infinity;
  return (
    now: number,
    fogAge: number,
    confettiAt: number,
    age: number,
    play: (kind: StageSound) => void,
  ) => {
    const freshFog =
      fogAge >= 0 && fogAge < 0.55 && (lastFog < 0 || lastFog > fogAge + 0.08);
    const freshPaper =
      confettiAt > 0 && confettiAt > lastConfetti && age >= 0 && age < 1200;
    lastFog = fogAge;
    if (age >= 0) lastConfetti = Math.max(lastConfetti, confettiAt);
    if (freshFog && now - lastCloud > 1100) {
      lastCloud = now;
      play("fog");
    }
    if (freshPaper && now - lastShot > 650) {
      lastShot = now;
      play("confetti");
    }
  };
}

export function createStageSounds(context: AudioContext) {
  const bank = new Map<StageSound, AudioBuffer>();
  const output = context.createGain();
  output.connect(context.destination);
  const sources = new Map<StageSound, AudioBufferSourceNode>();
  function stop() {
    for (const source of sources.values()) {
      source.stop();
      source.disconnect();
    }
    sources.clear();
  }
  function volume(level: number) {
    const gain = Math.min(1, Math.max(0, level));
    if (!gain) stop();
    output.gain.setTargetAtTime(gain, context.currentTime, 0.012);
  }
  function play(kind: StageSound, level: number) {
    if (context.state !== "running" || !(level > 0) || document.hidden) return;
    let sample = bank.get(kind);
    if (!sample) {
      const samples = effectSamples(kind);
      sample = context.createBuffer(1, samples.length, 24000);
      sample.getChannelData(0).set(samples);
      bank.set(kind, sample);
    }
    const prior = sources.get(kind);
    if (prior) {
      prior.stop();
      prior.disconnect();
    }
    const source = context.createBufferSource();
    source.buffer = sample;
    source.connect(output);
    source.onended = () => {
      source.disconnect();
      if (sources.get(kind) === source) sources.delete(kind);
    };
    sources.set(kind, source);
    output.gain.setValueAtTime(level, context.currentTime);
    source.start();
  }
  return {
    play,
    volume,
    stop,
    dispose() {
      stop();
      bank.clear();
      output.disconnect();
    },
  };
}
