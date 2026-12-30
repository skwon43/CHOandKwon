import { expect, it } from "vitest";
import { danceCircle } from "../src/venue/dance-circle";
const guest = (dance: number) => ({
  role: "audience" as const,
  clip: "Idle" as const,
  dance,
});
it("highlights shared steps without counting idle, seated or walking avatars", () => {
  expect(
    danceCircle([
      guest(0),
      guest(2),
      { ...guest(2), clip: "Walk" },
      { ...guest(2), seat: { phase: "seated", seatId: "a", startedAt: 1 } },
    ]),
  ).toBeUndefined();
  const crowd = [guest(8), guest(8), guest(3), guest(3)];
  expect(danceCircle(crowd)).toEqual({ move: 3, count: 2, byArtist: false });
  expect(danceCircle([...crowd, { ...guest(7), role: "performer" }])).toEqual({
    move: 7,
    count: 1,
    byArtist: true,
  });
});
