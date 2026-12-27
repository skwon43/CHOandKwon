// Supplement dynamic resolution only after sustained overload. Do not let
// one shader compilation or a hidden tab alter the user's preset.
export function createEffectBudget() {
  let level = 0,
    frames = 0,
    total = 0,
    slow = 0,
    fast = 0;
  function clear() {
    frames = total = slow = fast = 0;
  }
  return {
    get level() {
      return level;
    },
    reset() {
      clear();
      level = 0;
    },
    frame(ms: number, adaptive: boolean) {
      if (!adaptive) {
        clear();
        level = 0;
        return;
      }
      if (!Number.isFinite(ms) || ms <= 0 || ms > 450) {
        clear();
        return;
      }
      frames++;
      total += ms;
      if (total < 1000) return;
      const avg = total / frames;
      frames = total = 0;
      slow = avg > (level ? 45 : 36) ? slow + 1 : 0;
      fast = avg < 25 ? fast + 1 : 0;
      if (slow >= 3 && level < 2) {
        level++;
        clear();
      } else if (fast >= 6 && level > 0) {
        level--;
        clear();
      }
    },
  };
}
