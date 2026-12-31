import { describe, expect, it } from "vitest";
import { recoveryHref, recoveryLinks } from "../src/auth/recovery-links";
import { getAuthReturnTo } from "../src/auth/return-to";

describe("recovery destinations", () => {
  it.each([
    "/tracks?guide=first",
    "/tracks",
    "/venue",
    "/library",
    "/showcases",
    "/showcases/reservations",
    "/discover",
  ])("round trips %s using only a known tag", (path) => {
    const href = recoveryHref(path);
    expect(href).toMatch(/^\/auth\/recover\?next=[a-z]+$/);
    const next = new URL(href, "https://example.test").searchParams.get("next");
    const links = recoveryLinks(next ?? undefined);
    expect(links.recovery).toBe(href);
    const signIn = new URL(links.signIn, "https://example.test");
    expect(signIn.pathname).toBe("/auth");
    expect(signIn.searchParams.get("mode")).toBe("signin");
    expect(getAuthReturnTo(signIn.searchParams.get("returnTo") ?? undefined)).toBe(
      path,
    );
  });

  it("does not send search terms, arbitrary URLs or booking actions to an inbox", () => {
    for (const dest of [
      "/discover?q=local",
      "/venue?token=test",
      "/showcases/reservations?action=cancel",
      "//example.test",
      "https://example.test",
    ]) {
      expect(recoveryHref(dest)).toBe("/auth/recover");
    }
  });

  it("drops ambiguous or unknown tags before sign-in or retry", () => {
    for (const tag of [
      undefined,
      "",
      ["first", "venue"],
      "venue&token=test",
      "https://example.test",
      "constructor",
    ]) {
      expect(recoveryLinks(tag)).toEqual({
        recovery: "/auth/recover",
        signIn: "/auth?mode=signin",
      });
    }
  });
});
