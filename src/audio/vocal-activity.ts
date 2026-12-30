// A small voiced-sound gate for the received microphone only. No audio is saved.
export const vocalTiming = {
  sampleMs: 20,
  holdMs: 380,
  attackMs: 85,
  releaseMs: 460,
} as const;

// Look for repeating vocal periods, excluding a single sine, noisy bursts and clicks.
export type VoiceSensitivity = "soft" | "normal" | "loud";
export function createVocalGate(sampleRate: number) {
  const stride = Math.max(1, Math.floor(sampleRate / 8000));
  const rate = sampleRate / stride;
  const frame = new Float32Array(Math.round(rate * 0.036));
  const minLag = Math.floor(rate / 950);
  const maxLag = Math.ceil(rate / 75);
  const span = frame.length - maxLag;
  let noise = 0.001;
  let active = false;
  let lastVoiced = -Infinity;
  let previousFrameVoiced = false;

  // Average adjacent samples for the small pitch search. About 8 kHz is enough.
  function voiced(samples: Float32Array, sensitivity: VoiceSensitivity) {
    const floor = sensitivity === "soft" ? 0.65 : sensitivity === "loud" ? 1.8 : 1;
    let offset = samples.length - frame.length * stride;
    if (offset < 0) return false;
    let power = 0,
      peak = 0;
    for (let i = 0; i < frame.length; i++) {
      let sum = 0;
      for (let j = 0; j < stride; j++) sum += samples[offset++];
      const x = sum / stride;
      frame[i] = x;
      power += x * x;
      peak = Math.max(peak, Math.abs(x));
    }
    const rms = Math.sqrt(power / frame.length);
    const threshold = active
      ? Math.max(0.002 * floor, noise * 1.6)
      : Math.max(0.0035 * floor, noise * 2.6);
    if (rms < threshold || peak > rms * 7) {
      if (!active) noise += 0.06 * (Math.min(rms, 0.012) - noise);
      return false;
    }
    // A single steady tone is predictable from its two neighbours. Real vocal
    // harmonics leave residual energy. This also rejects DC and mains hum.
    let energy = 0,
      neighbours = 0,
      product = 0;
    for (let i = 1; i < frame.length - 1; i++) {
      const x = frame[i],
        around = frame[i - 1] + frame[i + 1];
      energy += x * x;
      neighbours += around * around;
      product += around * x;
    }
    if (energy <= 0 || neighbours - (product * product) / energy < energy * 0.0002)
      return false;
    let reference = 0;
    for (let i = 0; i < span; i++) reference += frame[i] * frame[i];
    for (let lag = minLag; lag <= maxLag; lag++) {
      let cross = 0,
        other = 0;
      for (let i = 0; i < span; i++) {
        const x = frame[i + lag];
        cross += frame[i] * x;
        other += x * x;
      }
      // Normalizing by the sum also penalizes a short isolated transient.
      if (2 * cross > (active ? 0.45 : 0.57) * (reference + other)) return true;
    }
    if (!active) noise += 0.06 * (Math.min(rms, 0.012) - noise);
    return false;
  }
  return (
    samples: Float32Array,
    now: number,
    sensitivity: VoiceSensitivity = "normal",
  ) => {
    const since = now - lastVoiced;
    if (since >= vocalTiming.holdMs) active = false;
    if (voiced(samples, sensitivity)) {
      if (previousFrameVoiced && since > 0 && since <= vocalTiming.sampleMs * 4)
        active = true;
      lastVoiced = now;
      previousFrameVoiced = true;
    } else previousFrameVoiced = false;
    return active;
  };
}
