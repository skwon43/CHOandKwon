// Preserve all High lighting and camera settings. Only the intermediate
// scene texture gets smaller when multiple consecutive windows are slow.
export function createHighFrameBudget(adaptiveFloor = false) {
  const scales = adaptiveFloor
    ? ([1, 0.85, 0.75, 0.65, 0.55] as const)
    : ([1, 0.85, 0.75] as const);
  let index = 0;
  let slow = 0,
    fast = 0;
  let frames = 0,
    duration = 0;
  let cooldown = 1000;
  function reset() {
    slow = fast = frames = duration = 0;
    cooldown = 1000;
    index = 0;
  }
  return {
    reset,
    get scale() {
      return scales[index];
    },
    frame(elapsedMs: number) {
      if (!Number.isFinite(elapsedMs) || elapsedMs <= 0 || elapsedMs > 500) {
        slow = fast = frames = duration = 0;
        cooldown = 1000;
        return;
      }
      if (cooldown > 0) {
        cooldown -= elapsedMs;
        return;
      }
      frames++;
      duration += elapsedMs;
      if (duration < 1000) return;
      const fps = (1000 * frames) / duration;
      duration = frames = 0;
      // Keep the normal High floor at 65%. Only sustained sub-27 fps
      // justifies the last step. Restore detail once there is headroom.
      const current = scales[index];
      slow = fps < (current === 0.65 ? 27 : 39) ? slow + 1 : 0;
      fast = fps > (current === 0.55 ? 43 : 49) ? fast + 1 : 0;
      if (slow >= 2 && index < scales.length - 1) index++;
      else if (fast >= 4 && index > 0) index--;
      else return;
      slow = fast = 0;
      cooldown = 1500;
    },
  };
}
