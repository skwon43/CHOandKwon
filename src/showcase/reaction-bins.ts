export function reactionBin(start: Date, end: Date, at: Date) {
  const duration = end.getTime() - start.getTime(),
    t = at.getTime() - start.getTime();
  return duration > 0 && t >= 0 && t < duration
    ? Math.floor((8 * t) / duration)
    : undefined;
}
export function highlight(bins: number[] | null | undefined, total: number) {
  if (
    bins?.length !== 8 ||
    !bins.every((n) => Number.isSafeInteger(n) && n >= 0) ||
    bins.reduce((a, b) => a + b, 0) !== total ||
    total === 0
  )
    return null;
  const peak = Math.max(...bins);
  return { peak, index: bins.indexOf(peak) };
}
