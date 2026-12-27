import { expect, it } from "vitest";
import { signInFailure } from "../src/auth/sign-in-failure";
import { authMessages } from "../src/i18n/auth-messages";

it.each([
  [401, "invalidCredentials"],
  [429, "signInLimited"],
  [403, "signInUnavailable"],
  [500, "signInUnavailable"],
  [undefined, "signInUnavailable"],
] as const)("maps HTTP %s to a safe sign-in message", (status, expected) => {
  expect(signInFailure(status)).toBe(expected);
});

it("distinguishes a temporary service problem from a rate limit and a rejected login", () => {
  for (const copy of Object.values(authMessages)) {
    expect(
      new Set([copy.invalidCredentials, copy.signInLimited, copy.signInUnavailable])
        .size,
    ).toBe(3);
  }
});
