// Limit the physical back buffer, including the first resize before the quality UI mounts.
export function safeRatio(
  width: number,
  height: number,
  wanted: number,
  maxSide = 4096,
) {
  if (!width || !height) return wanted;
  return Math.min(
    wanted,
    maxSide / Math.max(width, height),
    Math.sqrt((2560 * 1440) / (width * height)),
  );
}
export function frameGate() {
  let next = 0;
  return (now: number) => {
    if (now + 0.5 < next) return false;
    const period = 1000 / 60;
    // Keep fractional time across callbacks (e.g. a 144 Hz display), never catch up after a stall.
    next = (next && now - next < period ? next : now) + period;
    return true;
  };
}
