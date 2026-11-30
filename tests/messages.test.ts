import { describe, expect, test } from "vitest";
import { communitySteps, defaultLocale, messages } from "../src/i18n/messages";

describe("landing page copy", () => {
  test("uses English by default and presents the product loop in order", () => {
    expect(defaultLocale).toBe("en");
    expect(
      communitySteps.map((step) => messages[defaultLocale].steps[step].title),
    ).toEqual(["Listen", "Earn", "Perform", "Connect"]);
  });

  test.each(["en", "ja", "ko"] as const)("provides complete copy for %s", (locale) => {
    const { steps, ...pageCopy } = messages[locale];

    for (const text of Object.values(pageCopy)) {
      expect(text.trim()).not.toBe("");
    }

    for (const step of communitySteps) {
      expect(steps[step].title.trim()).not.toBe("");
      expect(steps[step].description.trim()).not.toBe("");
    }
  });
});
