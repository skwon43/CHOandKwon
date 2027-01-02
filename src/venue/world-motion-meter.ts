// Optional on-screen comparison for two windows on the same machine.
// Only the visible choreography is sampled. No identifiers, storage, global
// handles or writes to the room are required.
export function beatAtSecond(beat: number, period: number, timestamp: number) {
  const ms = 1000 * period;
  const phase = (beat % 4) * ms - (timestamp % 1000);
  const loop = 4 * ms;
  return Math.round(((phase % loop) + loop) % loop) % Math.round(loop);
}

type VisibleDance = {
  active: boolean;
  move: number;
  beat: number;
  period: number;
};

export function createMotionMeter(host: HTMLElement) {
  const display = document.createElement("div");
  display.dataset.testid = "motion-meter";
  display.setAttribute("aria-live", "off");
  display.style.cssText =
    "position:absolute;top:76px;left:12px;max-width:calc(100% - 24px);white-space:pre-wrap;pointer-events:none;color:#fff;background:#101116ee;padding:6px 10px;font:12px/1.5 monospace;border-radius:6px;z-index:1";
  host.append(display);
  let actor: VisibleDance | undefined;
  let previous: VisibleDance | undefined;
  let own = false;
  let previousMove = 0,
    previousPeriod = 0;
  let lastSecond = -1,
    next = 0;
  let walk = 0,
    jog = 0,
    peak = 0,
    lastFast = false;
  const samples: string[] = [];
  return {
    moved(distance: number, fast: boolean | undefined, dt: number) {
      if (fast !== undefined) lastFast = fast;
      if (lastFast) jog += distance;
      else walk += distance;
      if (dt > 0) peak = Math.max(peak, distance / dt);
    },
    see(dance: VisibleDance, self: boolean) {
      if (dance.active && (!actor || self)) {
        actor = dance;
        own = self;
      }
    },
    draw(physics: string, live: boolean, timestamp: number) {
      const current = actor;
      actor = undefined;
      const second = Math.floor(timestamp / 1000);
      const move = current?.move ?? 0;
      const period = current?.period ?? 0;
      const changed =
        previous !== current || previousMove !== move || previousPeriod !== period;
      if (changed) {
        samples.length = 0;
        previous = current;
        previousMove = move;
        previousPeriod = period;
        lastSecond = -1;
      }
      // Report the first rendered frame of each wall-clock second. Never
      // extrapolate through a stall or claim a sample for a skipped second.
      if (current && second !== lastSecond && timestamp % 1000 < 120) {
        samples.push(
          `${second % 1000}=${beatAtSecond(current.beat, period, timestamp)}`,
        );
        if (samples.length > 12) samples.shift();
        lastSecond = second;
      }
      if (!changed && timestamp < next) return;
      next = timestamp + 200;
      const line = `${physics}  W ${walk.toFixed(2)}m  ⇧W ${jog.toFixed(2)}m  ↑ ${peak.toFixed(2)}m/s`;
      const motion = current
        ? `${own ? "ME" : "PEER"} #${move} · ${live ? "LIVE" : "STANDBY"} · ${Math.round(period * 1000)}ms`
        : "—";
      const text = [line, motion, samples.join(" ")].join("\n").trimEnd();
      if (display.textContent !== text) display.textContent = text;
    },
    dispose() {
      display.remove();
    },
  };
}
