export const reservationPolicy = {
  version: "free-first-come-v1",
  openingWindowMs: 7 * 24 * 60 * 60 * 1_000,
  cutoffMs: 5 * 60 * 1_000,
  // The combined Open Stage and reserved limit is also enforced by the active performance index.
  maxActiveRequests: 1,
} as const;

export type SlotReservationAvailability =
  | "open"
  | "occupied"
  | "closed"
  | "outside-window"
  | "unavailable";

export function getReservationCloseTime(startsAt: Date): Date {
  return new Date(startsAt.getTime() - reservationPolicy.cutoffMs);
}

export function getSlotReservationAvailability(
  slot: { startsAt: Date; bookable: boolean; occupied: boolean },
  now: Date,
): SlotReservationAvailability {
  if (!slot.bookable) return "unavailable";
  if (slot.occupied) return "occupied";
  if (slot.startsAt.getTime() - now.getTime() > reservationPolicy.openingWindowMs)
    return "outside-window";
  if (now >= getReservationCloseTime(slot.startsAt)) return "closed";
  return "open";
}
