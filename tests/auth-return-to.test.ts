import { describe, expect, test } from "vitest";
import { DEFAULT_AUTH_RETURN_TO, getAuthReturnTo } from "../src/auth/return-to";

describe("post-authentication destination", () => {
  test("keeps discovery searches, artist IDs and private library pages", () => {
    for (const path of [
      "/discover",
      "/discover?q=quiet+orbit&page=2",
      "/discover/artists?q=%E9%9F%B3",
      "/discover/artists/1cb173de-9556-4d98-b45e-b21ac8d14fcd?page=2",
      "/library?followsPage=2&tracksPage=3",
      "/venue",
      "/showcases",
      "/showcases/manage",
      "/showcases/reservations",
      "/showcases/reservations?slot=1cb173de-9556-4d98-b45e-b21ac8d14fcd",
      "/showcases?page=2",
      "/showcases/performances/1cb173de-9556-4d98-b45e-b21ac8d14fcd",
      "/showcases/editions/1cb173de-9556-4d98-b45e-b21ac8d14fcd?page=2",
      "/showcases/reservations?reservation=1cb173de-9556-4d98-b45e-b21ac8d14fcd&action=change",
      "/discover/artists/1cb173de-9556-4d98-b45e-b21ac8d14fcd?schedulePage=2",
      "/library?tracksPage=3&schedulePage=2",
      "/tracks?guide=first",
      "/tracks?performanceKind=open-stage&performancePage=2",
    ]) {
      expect(getAuthReturnTo(path)).toBe(path);
    }
  });

  test("only opens the studio guide for a single known choice", () => {
    for (const value of [
      "/tracks?guide=unknown",
      "/tracks?guide=first&guide=first",
      "/venue?guide=first",
    ])
      expect(getAuthReturnTo(value)).toBe(DEFAULT_AUTH_RETURN_TO);
  });

  test("allows literal encoded search characters without reading them as URL structure", () => {
    expect(getAuthReturnTo("/discover?q=%23%5C%26")).toBe("/discover?q=%23%5C%26");
  });

  test("falls back for external, ambiguous and unsupported destinations", () => {
    for (const value of [
      undefined,
      ["/discover", "/library"],
      "https://outside.example.test/",
      "//outside.example.test/",
      "/\\outside.example.test/",
      "/%2Foutside.example.test/",
      "/discover/../library",
      "/discover#fragment",
      "/discover\r\n",
      "/discover/artists/not-a-public-id",
      "/api/profile",
    ]) {
      expect(getAuthReturnTo(value)).toBe(DEFAULT_AUTH_RETURN_TO);
    }
  });

  test("rejects repeated parameters, invalid pages and unrecognized query keys", () => {
    for (const value of [
      "/discover?q=first&q=second",
      "/discover?page=0",
      "/discover?q=%00",
      "/library?tracksPage=101",
      "/library?followsPage=2&followsPage=3",
      "/discover?returnTo=https%3A%2F%2Foutside.example.test",
      "/venue?ignored=1",
      "/showcases/manage?operator=true",
      "/showcases/reservations?slot=not-a-public-id",
      "/showcases/reservations?slot=1cb173de-9556-4d98-b45e-b21ac8d14fcd&slot=1cb173de-9556-4d98-b45e-b21ac8d14fcd",
      "/showcases/reservations?returnTo=%2F%2Foutside.example.test",
      "/showcases/reservations?action=cancel",
      "/showcases/reservations?reservation=1cb173de-9556-4d98-b45e-b21ac8d14fcd&action=operator",
      "/showcases/reservations?slot=1cb173de-9556-4d98-b45e-b21ac8d14fcd&reservation=1cb173de-9556-4d98-b45e-b21ac8d14fcd",
      "/showcases/performances/../manage",
      "/tracks?performanceKind=all",
      `/discover?q=${"q".repeat(2100)}`,
    ]) {
      expect(getAuthReturnTo(value)).toBe(DEFAULT_AUTH_RETURN_TO);
    }
  });
});
