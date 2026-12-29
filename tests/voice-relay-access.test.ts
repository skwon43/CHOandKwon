import { randomUUID } from "node:crypto";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { GET } from "../src/app/api/showcase/live/route";

const mocks = vi.hoisted(() => ({
  session: vi.fn(),
  show: vi.fn(),
  relay: vi.fn(),
}));
vi.mock("../src/auth/server", () => ({ getSession: mocks.session }));
vi.mock("../src/showcase/repository", () => ({ liveSignalArtist: mocks.show }));
vi.mock("../src/profile/repository", () => ({ getPresenceProfile: vi.fn() }));
vi.mock("../src/showcase/live-room", () => ({
  readLiveSignals: async () => ({ cursor: 2, messages: [] }),
  publishLiveSignal: vi.fn(),
}));
vi.mock("../src/showcase/free-relay", () => ({ freeRelay: mocks.relay }));

describe("voice relay access", () => {
  const base = "https://venue.test";
  const voiceKey = randomUUID();
  const performanceId = randomUUID();
  function poll(query = "", site = "same-origin", origin = base) {
    return GET(
      new Request(`${base}/api/showcase/live?performanceId=${performanceId}${query}`, {
        headers: { origin, "sec-fetch-site": site, "x-kc-voice-key": voiceKey },
      }),
    );
  }
  beforeEach(() => {
    vi.stubEnv("WEBRTC_TURN_SECRET", "");
    vi.stubEnv("TURNIX_API_TOKEN", "fixture-only");
    mocks.show.mockResolvedValue({ artist_user_id: "artist" });
    mocks.session.mockResolvedValue({
      user: { id: "fixture-user" },
      session: { id: "test-session" },
    });
    mocks.relay.mockResolvedValue({
      urls: ["turn:example.test"],
      credential: "temporary",
    });
  });
  afterEach(() => {
    vi.unstubAllEnvs();
    vi.clearAllMocks();
  });
  it("returns only temporary credentials on the first authenticated poll", async () => {
    const first = await poll();
    expect(first.headers.get("cache-control")).toBe("private, no-store");
    const body = await first.json();
    expect(body.relay.credential).toBe("temporary");
    expect(JSON.stringify(body)).not.toContain("fixture-only");
    const next = await poll(`&connectionId=${body.connectionId}`);
    expect((await next.json()).relay).toBeUndefined();
    expect(mocks.relay).toHaveBeenCalledTimes(1);
  });
  it("does not issue to guests, other origins or later polls", async () => {
    for (const response of [
      await poll("&after=1"),
      await poll("&connectionId="),
      await poll("", "same-site"),
      await poll("", "cross-site", "https://other.test"),
      await poll("", "same-origin", "https://other.test"),
    ]) {
      expect((await response.json()).relay).toBeUndefined();
    }
    mocks.session.mockResolvedValueOnce(null);
    expect((await (await poll()).json()).relay).toBeUndefined();
    expect(mocks.relay).not.toHaveBeenCalled();
  });
  it("does not issue after a show ends or when a connection no longer matches", async () => {
    mocks.show.mockResolvedValueOnce(undefined);
    expect((await poll()).status).toBe(404);
    expect((await poll(`&connectionId=${randomUUID()}`)).status).toBe(403);
    expect(mocks.relay).not.toHaveBeenCalled();
  });
  it("prioritizes locally signed TURN without contacting a second service", async () => {
    vi.stubEnv("WEBRTC_TURN_SECRET", "x".repeat(48));
    vi.stubEnv("WEBRTC_TURN_URLS", "turn:relay.test:3478");
    const body = await (await poll()).json();
    expect(body.relay.urls).toEqual(["turn:relay.test:3478"]);
    expect(mocks.relay).not.toHaveBeenCalled();
  });
});
