import { isPublicId } from "../discovery/query";

export const attendancePrefix = "kc:attend:";
export const attendanceChanged = "kc:attendance-changed";
export const leadMs = 600_000;
export function savedShow(key: string, value: string | null, now: number) {
  const id = key.slice(attendancePrefix.length);
  if (!key.startsWith(attendancePrefix) || !isPublicId(id) || !value) return;
  const start = Date.parse(value);
  if (!Number.isFinite(start) || start <= now) return;
  return { id, start, startsAt: value, delay: Math.max(0, start - now - leadMs) };
}
