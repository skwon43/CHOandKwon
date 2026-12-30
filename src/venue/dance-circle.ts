import type { WorldGuest } from "./world-contract";

// All clients break ties in the same order. Never start a move for another person.
export function danceCircle(
  guests: readonly Pick<WorldGuest, "dance" | "clip" | "role" | "seat">[],
) {
  const votes = new Uint16Array(10);
  let leader = 0;
  for (const guest of guests) {
    const n = guest.dance;
    if (
      guest.seat ||
      guest.clip === "Walk" ||
      !n ||
      !Number.isInteger(n) ||
      n < 1 ||
      n > 9
    )
      continue;
    votes[n]++;
    if (guest.role === "performer") leader = n;
  }
  let popular = 0;
  for (let n = 1; n <= 9; n++) if (votes[n] > votes[popular]) popular = n;
  const n = leader || popular;
  return n && (leader || votes[n] >= 2)
    ? { move: n, count: votes[n], byArtist: !!leader }
    : undefined;
}
