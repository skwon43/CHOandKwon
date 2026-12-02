import { describe, expect, test } from "vitest";
import { getAuthOrigins } from "../src/auth/origins";

describe("authentication origins", () => {
  test("uses each Vercel preview deployment URL as its auth origin", () => {
    const origins = getAuthOrigins({
      BETTER_AUTH_URL: "https://first-stage.example.com",
      VERCEL_ENV: "preview",
      VERCEL_PROJECT_PRODUCTION_URL: "first-stage.example.com",
      VERCEL_URL: "first-stage-git-feature.vercel.app",
    });

    expect(origins.baseURL).toBe("https://first-stage-git-feature.vercel.app");
    expect(origins.trustedOrigins).toContain(origins.baseURL);
    expect(origins.trustedOrigins).toContain("https://first-stage.example.com");
    expect(origins.trustedOrigins).not.toContain("http://localhost:3000");
  });

  test("uses the configured URL or Vercel production URL outside previews", () => {
    expect(
      getAuthOrigins({
        BETTER_AUTH_URL: "https://custom.example.com",
        VERCEL_PROJECT_PRODUCTION_URL: "first-stage.example.com",
        VERCEL_URL: "first-stage-abc.vercel.app",
      }).baseURL,
    ).toBe("https://custom.example.com");

    expect(
      getAuthOrigins({ VERCEL_PROJECT_PRODUCTION_URL: "first-stage.example.com" })
        .baseURL,
    ).toBe("https://first-stage.example.com");
  });

  test("only trusts local origins during local development", () => {
    const origins = getAuthOrigins({});
    expect(origins.trustedOrigins).toContain("http://127.0.0.1:3000");
    expect(origins.trustedOrigins).toContain("http://localhost:3000");
  });
});
