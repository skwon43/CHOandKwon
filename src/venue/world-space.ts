// Keep the existing recording and live voice on their native playback paths.
// The captured recording feeds two quiet, band-limited first reflections only.
export function speakerImage(x: number, z: number, yaw: number) {
  const dx = -x,
    dz = z + 9,
    d = Math.max(1, Math.hypot(dx, dz));
  return {
    pan: Math.max(-0.85, Math.min(0.85, (dx * Math.cos(yaw) - dz * Math.sin(yaw)) / d)),
    depth: Math.min(1, d / 19),
  };
}
export function createRoomReturns(ctx: AudioContext, source: AudioNode) {
  const walls = [-1, 1].map((side) => {
    const delay = ctx.createDelay(0.1),
      tone = ctx.createBiquadFilter(),
      pan = ctx.createStereoPanner(),
      level = ctx.createGain();
    delay.delayTime.value = side < 0 ? 0.019 : 0.033;
    tone.type = "lowpass";
    tone.frequency.value = 3800;
    level.gain.value = 0;
    source
      .connect(delay)
      .connect(tone)
      .connect(pan)
      .connect(level)
      .connect(ctx.destination);
    return { side, delay, tone, pan, level };
  });
  return {
    update(x: number, z: number, yaw: number, volume: number) {
      const { pan, depth } = speakerImage(x, z, yaw);
      for (const w of walls) {
        w.pan.pan.setTargetAtTime(0.68 * pan + w.side * 0.31, ctx.currentTime, 0.065);
        w.tone.frequency.setTargetAtTime(4800 - depth * 2300, ctx.currentTime, 0.12);
        w.level.gain.setTargetAtTime(
          volume * (0.025 + 0.045 * depth) * (1 + w.side * pan * 0.52),
          ctx.currentTime,
          0.05,
        );
      }
    },
    close() {
      for (const w of walls) {
        source.disconnect(w.delay);
        w.delay.disconnect();
        w.tone.disconnect();
        w.pan.disconnect();
        w.level.disconnect();
      }
    },
  };
}
