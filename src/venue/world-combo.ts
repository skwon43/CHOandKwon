// Only committed moves travel over the existing presence channel.
export function createDanceCombo(commit: (n?: number) => void) {
  const pending: number[] = [];
  let last = -Infinity,
    due = Infinity,
    clock = "",
    active: number | undefined;
  function clear() {
    pending.length = 0;
    last = -Infinity;
    due = Infinity;
    active = undefined;
  }
  return {
    clear,
    input(n: number | undefined, now: number) {
      if (!n) {
        clear();
        commit(n);
        return;
      }
      if (now - last > 720 && !pending.length) {
        active = n;
        commit(n);
      } else if ((pending.at(-1) ?? active) !== n) {
        if (pending.length === 4) pending.pop();
        pending.push(n);
      }
      last = now;
    },
    tick(id: string, beat: number, now: number) {
      if (id !== clock || now - last > 4500) {
        clear();
        clock = id;
      }
      if (!pending.length) return;
      if (!Number.isFinite(due) || due - beat > 1.2) due = Math.floor(beat + 0.06) + 1;
      if (beat < due) return;
      active = pending.shift();
      commit(active);
      due = pending.length ? Math.floor(beat) + 1 : Infinity;
    },
    get list() {
      return pending.join(" → ");
    },
  };
}
