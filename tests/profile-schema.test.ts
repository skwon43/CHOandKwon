import { describe, expect, test } from "vitest";
import { profileInputSchema } from "../src/profile/schema";

const valid = {
  displayName: "Alice Noise",
  artistName: "Alice Noise",
  bio: "A short artist bio.",
  location: "Chicago",
  timeZone: "America/Chicago",
  preferredLocale: "en",
};

describe("profile input", () => {
  test("accepts unicode names and normalizes blank optional fields", () => {
    expect(
      profileInputSchema.parse({
        ...valid,
        displayName: " 권은비 ",
        artistName: "",
        bio: " ",
        location: "",
        preferredLocale: "ko",
      }),
    ).toEqual({
      ...valid,
      displayName: "권은비",
      artistName: null,
      bio: null,
      location: null,
      preferredLocale: "ko",
    });
  });

  test("rejects unknown fields, invalid time zones, and excessive text", () => {
    expect(
      profileInputSchema.safeParse({ ...valid, userId: "another-user" }).success,
    ).toBe(false);
    expect(
      profileInputSchema.safeParse({ ...valid, timeZone: "Moon/Base" }).success,
    ).toBe(false);
    expect(
      profileInputSchema.safeParse({ ...valid, bio: "x".repeat(281) }).success,
    ).toBe(false);
  });
});
