// Only authored drops can be anticipated. Detected hits are local, never
// used to choreograph other people's avatars or change the shared audio.
export function createShowDynamics() {
  const frame = { heat: 0, dip: 0, burst: 0, jump: 0, fogAge: -1 };
  let track = "",
    previous = -1,
    fog = -Infinity,
    priorHit = 0,
    lastHit = -Infinity;
  return {
    frame,
    update(
      id: string,
      t: number,
      energy: number,
      drops: readonly number[] | undefined,
      hit: number,
      enabled: boolean,
    ) {
      const reset =
        !enabled || track !== id || previous < 0 || t < previous || t - previous > 0.7;
      const dt = reset ? 0 : t - previous;
      previous = enabled ? t : -1;
      track = id;
      if (reset) {
        fog = lastHit = -Infinity;
        priorHit = 0;
        frame.heat = 0;
      }
      frame.dip = frame.burst = frame.jump = 0;
      frame.fogAge = -1;
      if (!enabled) return frame;
      const before = frame.heat;
      const target = Math.min(4, Math.floor(Math.max(0, energy) / 20)) / 4;
      frame.heat +=
        (target - frame.heat) * (1 - Math.exp(-dt * (target > before ? 3 : 1.6)));
      if (before < 0.68 && frame.heat >= 0.68 && t - fog > 12) fog = t;
      if (drops?.length) {
        for (const at of drops) {
          const age = t - at;
          if (age < 0 && age >= -0.68)
            frame.dip = Math.max(frame.dip, (1 + age / 0.68) ** 2);
          if (age < 0) continue;
          if (age < 10) fog = Math.max(fog, at);
          if (age < 0.85) frame.burst = Math.max(frame.burst, (1 - age / 0.85) ** 2);
          if (age < 0.52) {
            const p = age / 0.52;
            frame.jump = Math.max(frame.jump, 0.21 * 4 * p * (1 - p));
          }
        }
      } else {
        if (hit > 0.9 && priorHit < 0.6 && t - lastHit > 5 && !reset) lastHit = t;
        frame.burst = Math.max(0, 1 - (t - lastHit) / 0.7) ** 2 * 0.75;
      }
      priorHit = hit;
      if (t - fog < 10) frame.fogAge = t - fog;
      return frame;
    },
  };
}
export type ShowDynamics = ReturnType<typeof createShowDynamics>["frame"];
