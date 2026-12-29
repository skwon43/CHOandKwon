export type StickVector = { right: number; ahead: number };
export function touchVector(dx: number, dy: number): StickVector {
  const distance = Math.hypot(dx, dy);
  if (!Number.isFinite(distance) || distance <= 9) return { right: 0, ahead: 0 };
  const magnitude = (0.48 * Math.min(1, (distance - 9) / 30)) / distance;
  return { right: dx * magnitude, ahead: -dy * magnitude };
}
export function lookSpeed(value: number) {
  return Number.isFinite(value) && value >= 0.5 && value <= 2 ? value : 1;
}
