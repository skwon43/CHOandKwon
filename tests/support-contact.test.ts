import { expect, it } from "vitest";
import { supportContact } from "../src/auth/support-contact";

it("only allows one plain public contact", () => {
  expect(supportContact(" help+kc@example.test ")).toBe("help+kc@example.test");
  for (const value of [
    undefined,
    "",
    "abc",
    "support@example.test?bcc=other@test.co",
    "a@example.test\nb@test.co",
    "a@foo.co,b@foo.co",
    `${"x".repeat(254)}@host.co`,
  ])
    expect(supportContact(value)).toBeNull();
});
