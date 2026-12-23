// Sparse 10 ms energy envelopes. Keep the decoded PCM local and discard it after analysis.
export type AudioMap = {
  bpm: number;
  offset: number;
  drops: number[];
  duration: number;
};
export function scanMusic(samples: Float32Array, hz: number): AudioMap {
  const stride = Math.max(1, Math.round(hz / 100));
  const count = Math.floor(samples.length / stride);
  const low = new Float32Array(count),
    hits = new Float32Array(count);
  let v = 0,
    prev = 0,
    floor = 0,
    peak = 0;
  const mix = 1 - Math.exp((-2 * Math.PI * 155) / hz);
  for (let i = 0; i < count; i++) {
    let b = 0,
      total = 0;
    for (let j = i * stride; j < (i + 1) * stride; j++) {
      const x = samples[j];
      v += (x - v) * mix;
      b += v * v;
      total += x * x;
    }
    low[i] = Math.sqrt(b / stride);
    const power = low[i] + 0.28 * Math.sqrt(total / stride);
    hits[i] = Math.max(0, power - prev - 0.1 * floor);
    floor += 0.09 * (power - floor);
    prev = power;
    peak = Math.max(peak, hits[i]);
  }
  let score = 0,
    bpm = 0,
    offset = 0;
  // Fractional candidate periods, including the second and third beat.
  const rate = hz / stride;
  if (peak > 0.002 && count > rate * 3) {
    let norm = 0;
    for (const h of hits) norm += h * h;
    for (let tempo = 72; tempo <= 180; tempo += 0.5) {
      const d = (rate * 60) / tempo;
      let value = 0;
      for (let m = 1; m <= 3; m++) {
        const lag = d * m,
          k = Math.floor(lag),
          a = lag - k;
        for (let i = 0; i + k + 1 < count; i++)
          value += (hits[i] * (hits[i + k] * (1 - a) + hits[i + k + 1] * a)) / m;
      }
      if (value > score) {
        score = value;
        bpm = tempo;
      }
    }
    if (score < norm * 0.16) bpm = 0;
    if (bpm) {
      let a = 0,
        b = 0;
      for (let i = 0; i < count; i++) {
        const angle = (i * 2 * Math.PI * bpm) / (60 * rate);
        a += hits[i] * Math.cos(angle);
        b += hits[i] * Math.sin(angle);
      }
      offset = Math.atan2(b, a) / (Math.PI * 2);
    }
  }
  const drops: number[] = [];
  let energy = 0;
  const sec = Math.round(rate);
  for (let i = 0; i + sec < count; i += sec) {
    let sum = 0;
    for (let k = i; k < i + sec; k++) sum += low[k];
    sum /= sec;
    const at = Math.round(i / rate);
    if (
      at >= 4 &&
      sum > 0.032 &&
      sum > energy * 1.9 &&
      at - (drops.at(-1) ?? -10) >= 6 &&
      drops.length < 10
    )
      drops.push(at);
    energy += 0.5 * (sum - energy);
  }
  return { bpm, offset, drops, duration: samples.length / hz };
}
export async function analyzeSong(blob: Blob) {
  if (blob.size > 50 * 1024 * 1024) throw new Error("oversize");
  const ctx = new OfflineAudioContext(1, 1, 11025);
  const decoded = await ctx.decodeAudioData(await blob.arrayBuffer());
  if (decoded.duration > 600) throw new Error("overlong");
  return scanMusic(decoded.getChannelData(0), decoded.sampleRate);
}
