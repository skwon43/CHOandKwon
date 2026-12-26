// Use rendered frames, not the display refresh rate. Never count time hidden.
export function createFrameMeter() {
  const history = [];
  let last;
  function reset() {
    history.length = 0;
    last = undefined;
  }
  return {
    reset,
    sample(time, frames) {
      if (!last || time - last.time > 2500 || frames < last.frames) {
        reset();
        last = { time, frames };
      }
      history.push({ time, frames });
      while (history.length > 1 && time - history[1].time >= 10000) history.shift();
      if (time - last.time < 1000) return;
      const rate = (from) => (1000 * (frames - from.frames)) / (time - from.time);
      const fps = Math.round(rate(last));
      const average = time - history[0].time >= 10000 ? rate(history[0]).toFixed(1) : null;
      last = { time, frames };
      return { fps, average };
    },
  };
}
