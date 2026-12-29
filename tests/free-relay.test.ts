import { randomUUID } from "node:crypto";
import { afterEach, describe, expect, it, vi } from "vitest";
import { freeRelay } from "../src/showcase/free-relay";

const quota = {
  current_plan: "FREE",
  current_period_usage_gb: 1,
  limit_before_avarage_gb: 10,
  is_overage_available: false,
};
const turn = {
  username: randomUUID(),
  credential: "short-lived-test-only",
  urls: [
    "turn:us-west.turnix.io:3478?transport=udp",
    "turn:us-west.turnix.io:3478?transport=tcp",
    "turns:us-west.turnix.io:443?transport=udp",
    "turns:us-west.turnix.io:443?transport=tcp",
    "turn:other.test:3478?transport=udp",
  ],
};
function response(lifetime = 900) {
  return Response.json({
    expiresAt: new Date(Date.now() + lifetime * 1000).toISOString(),
    iceServers: [{ urls: ["stun:test"] }, turn],
  });
}
afterEach(() => {
  vi.unstubAllGlobals();
  vi.unstubAllEnvs();
  vi.restoreAllMocks();
});

describe("free-only managed voice relay", () => {
  it("does not contact anyone without an explicit server token", async () => {
    const api = vi.fn();
    vi.stubGlobal("fetch", api);
    expect(await freeRelay(" ", randomUUID())).toBeUndefined();
    expect(api).not.toHaveBeenCalled();
  });
  it.each([
    { current_plan: "STARTUP" },
    { is_overage_available: true },
    { is_overage_available: undefined },
    { current_period_usage_gb: 10 },
    { current_period_usage_gb: -1 },
    { limit_before_avarage_gb: undefined },
  ])("stops before issuance on ineligible or unknown usage %j", async (change) => {
    const api = vi.fn().mockResolvedValueOnce(Response.json({ ...quota, ...change }));
    vi.stubGlobal("fetch", api);
    expect(await freeRelay("test-token", randomUUID())).toBeUndefined();
    expect(api).toHaveBeenCalledTimes(1);
  });
  it("never forwards account data, provider tokens or arbitrary relay addresses", async () => {
    const user = randomUUID();
    const api = vi
      .fn()
      .mockResolvedValueOnce(Response.json(quota))
      .mockResolvedValueOnce(response());
    vi.stubGlobal("fetch", api);
    const result = await freeRelay("test-token", user);
    expect(result).toEqual({
      ...turn,
      urls: [turn.urls[0], turn.urls[1], turn.urls[3]],
    });
    expect(JSON.stringify(api.mock.calls)).not.toContain(user);
    expect(api.mock.calls[1][1]).toMatchObject({
      method: "POST",
      body: '{"ttl":900}',
      cache: "no-store",
      redirect: "error",
    });
    expect(await freeRelay("test-token", user)).toBeUndefined();
    expect(api).toHaveBeenCalledTimes(2);
  });
  it.each([
    [" US-WEST ", "us-west"],
    ["unknown region!", undefined],
    ["", undefined],
  ])(
    "uses a valid optional region hint without forcing a location (%s)",
    async (region, preferred) => {
      const api = vi
        .fn()
        .mockResolvedValueOnce(Response.json(quota))
        .mockResolvedValueOnce(response());
      vi.stubGlobal("fetch", api);
      expect(await freeRelay("test-token", randomUUID(), region)).toBeDefined();
      expect(api.mock.calls[1][1].body).toBe(
        JSON.stringify({ ttl: 900, preferred_region: preferred }),
      );
    },
  );
  it.each([429, 500, 401])(
    "keeps STUN available on TURN failure %i",
    async (status) => {
      const api = vi
        .fn()
        .mockResolvedValueOnce(Response.json(quota))
        .mockResolvedValueOnce(new Response(null, { status }));
      vi.stubGlobal("fetch", api);
      expect(await freeRelay("test-token", randomUUID())).toBeUndefined();
    },
  );
  it.each([30, 86400])("rejects out of range TTL %i", async (ttl) => {
    vi.stubGlobal(
      "fetch",
      vi
        .fn()
        .mockResolvedValueOnce(Response.json(quota))
        .mockResolvedValueOnce(response(ttl)),
    );
    expect(await freeRelay("test-token", randomUUID())).toBeUndefined();
  });
  it("falls back on timeout", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn().mockRejectedValue(new DOMException("timeout", "TimeoutError")),
    );
    expect(await freeRelay("test-token", randomUUID())).toBeUndefined();
  });
});
