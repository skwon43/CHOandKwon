import { describe, expect, it } from "vitest";
import {
  authorizeWorldGesture,
  getWorldGestureConfig,
} from "../src/venue/world-gesture";

const developer = "11111111-1111-4111-8111-111111111111";
const partner = "22222222-2222-4222-8222-222222222222";
const outsider = "33333333-3333-4333-8333-333333333333";
const env = {
  VERCEL_ENV: "preview",
  WORLD_EASTER_ENABLED: "true",
  WORLD_EASTER_DEVELOPER_ID: developer,
  WORLD_EASTER_PARTNER_ID: partner,
};
const request = {
  mode: "preview" as const,
  env,
  actor: {
    id: developer,
    x: 0,
    y: 0,
    floor: 0,
    heading: 0,
    connected: true,
    consent: false,
  },
  target: {
    id: partner,
    x: 1,
    y: 0,
    floor: 0,
    heading: 0,
    connected: true,
    consent: true,
  },
  now: 5_000,
  lastAt: null,
};

describe("private world gesture authorization", () => {
  it("requires an explicit configuration and distinct, valid account UUIDs", () => {
    expect(getWorldGestureConfig("preview", env)).toEqual({
      developerId: developer,
      partnerId: partner,
    });
    expect(
      getWorldGestureConfig("preview", { ...env, WORLD_EASTER_ENABLED: undefined }),
    ).toBeNull();
    expect(
      getWorldGestureConfig("preview", { ...env, WORLD_EASTER_DEVELOPER_ID: "bad id" }),
    ).toBeNull();
    expect(
      getWorldGestureConfig("preview", { ...env, WORLD_EASTER_PARTNER_ID: developer }),
    ).toBeNull();
  });

  it("isolates Preview, local testing and Production", () => {
    const production = {
      ...env,
      VERCEL_ENV: "production",
      WORLD_EASTER_ALLOW_LOCAL: "true",
    };
    expect(getWorldGestureConfig("preview", production)).toBeNull();
    expect(getWorldGestureConfig("local", production)).toBeNull();
    expect(
      getWorldGestureConfig("preview", { ...env, VERCEL_ENV: undefined }),
    ).toBeNull();
    expect(
      getWorldGestureConfig("local", { ...env, VERCEL_ENV: undefined }),
    ).toBeNull();
    expect(
      getWorldGestureConfig("local", {
        ...env,
        VERCEL_ENV: "development",
        WORLD_EASTER_ALLOW_LOCAL: "true",
      }),
    ).toEqual({
      developerId: developer,
      partnerId: partner,
    });
    expect(
      getWorldGestureConfig("local", {
        ...env,
        VERCEL_ENV: undefined,
        WORLD_EASTER_ALLOW_LOCAL: "true",
        VERCEL: "1",
      }),
    ).toBeNull();
  });

  it("authorizes only the designated directional pair and a connected opt-in target", () => {
    expect(authorizeWorldGesture(request)).toEqual({
      ok: true,
      actorId: developer,
      targetId: partner,
      at: 5_000,
    });
    expect(
      authorizeWorldGesture({ ...request, actor: { ...request.actor, id: outsider } }),
    ).toEqual({
      ok: false,
      reason: "forbidden",
    });
    expect(
      authorizeWorldGesture({
        ...request,
        target: { ...request.target, id: outsider },
      }),
    ).toEqual({
      ok: false,
      reason: "forbidden",
    });
    expect(
      authorizeWorldGesture({
        ...request,
        actor: request.target,
        target: request.actor,
      }),
    ).toEqual({
      ok: false,
      reason: "forbidden",
    });
    expect(
      authorizeWorldGesture({
        ...request,
        target: { ...request.target, connected: false },
      }),
    ).toEqual({
      ok: false,
      reason: "disconnected",
    });
    expect(
      authorizeWorldGesture({
        ...request,
        target: { ...request.target, consent: false },
      }),
    ).toEqual({
      ok: false,
      reason: "consent_required",
    });
  });

  it("checks the actual three-dimensional separation and rejects invalid state", () => {
    expect(authorizeWorldGesture({ ...request, target: null })).toEqual({
      ok: false,
      reason: "disconnected",
    });
    expect(
      authorizeWorldGesture({ ...request, target: { ...request.target, x: 1.5 } }).ok,
    ).toBe(true);
    expect(
      authorizeWorldGesture({
        ...request,
        target: { ...request.target, x: 1.45, floor: 0.5 },
      }),
    ).toEqual({
      ok: false,
      reason: "out_of_range",
    });
    expect(
      authorizeWorldGesture({
        ...request,
        target: { ...request.target, heading: Number.NaN },
      }),
    ).toEqual({
      ok: false,
      reason: "invalid_state",
    });
  });

  it("enforces the full cooldown and does not reopen it after clock rollback", () => {
    expect(authorizeWorldGesture({ ...request, lastAt: 3_000 }).ok).toBe(true);
    expect(authorizeWorldGesture({ ...request, lastAt: 3_001 })).toEqual({
      ok: false,
      reason: "cooldown",
    });
    expect(authorizeWorldGesture({ ...request, lastAt: 5_001 })).toEqual({
      ok: false,
      reason: "cooldown",
    });
  });
});
