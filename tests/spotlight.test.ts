import { expect, it } from "vitest";
import { artistSpotlightSchema } from "../src/profile/schema";
const base = {
  genre: " UK garage ",
  instagram: "@first.stage",
  youtube: "@음악무대",
  soundcloud: "first-stage",
  featuredTrackId: "",
};
it("accepts optional handles and only plain platform identifiers", () => {
  expect(artistSpotlightSchema.parse(base)).toMatchObject({
    instagram: "first.stage",
    genre: "UK garage",
    featuredTrackId: null,
  });
  for (const name of ["instagram", "youtube", "soundcloud"])
    for (const value of ["../foo", "https://other.test", "br?x", "evil#foo", ".."])
      expect(artistSpotlightSchema.safeParse({ ...base, [name]: value }).success).toBe(
        false,
      );
  expect(artistSpotlightSchema.safeParse({ ...base, userId: "other" }).success).toBe(
    false,
  );
});
