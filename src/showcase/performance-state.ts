export type StoredPerformanceState =
  | "scheduled"
  | "live"
  | "completed"
  | "cancelled"
  | "interrupted";

export type PerformanceState = StoredPerformanceState | "rescheduled";

export function getPerformanceState(
  performance: {
    status: StoredPerformanceState;
    startsAt: Date | string;
    endsAt: Date | string;
    replacementReservationId?: string | null;
  },
  now: Date,
): PerformanceState {
  const { status, startsAt, endsAt, replacementReservationId } = performance;
  if (status === "cancelled") return replacementReservationId ? "rescheduled" : status;
  if (status === "interrupted" || status === "completed") return status;
  if (new Date(endsAt) <= now) return "completed";
  return new Date(startsAt) <= now ? "live" : "scheduled";
}
