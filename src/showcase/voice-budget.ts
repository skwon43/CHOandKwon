export function voiceBudget(
  listeners: number,
  kbps: number,
  minutes: number,
  relayPercent: number,
) {
  if (
    !Number.isInteger(listeners) ||
    listeners < 1 ||
    listeners > 10000 ||
    !Number.isFinite(kbps) ||
    kbps <= 0 ||
    kbps > 1024 ||
    !Number.isFinite(minutes) ||
    minutes <= 0 ||
    minutes > 1440 ||
    !Number.isFinite(relayPercent) ||
    relayPercent < 0 ||
    relayPercent > 100
  )
    return null;
  const mbps = (listeners * kbps) / 1000;
  return { mbps, relayGB: (((mbps * minutes * 60) / 8000) * relayPercent) / 100 };
}
