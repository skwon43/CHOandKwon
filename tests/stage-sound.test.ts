import { voiceBudget } from "../src/showcase/voice-budget";
import { it, expect } from "vitest";
import { levelCheck, voiceThroughput } from "../src/showcase/voice-diagnostics";

it("keeps artist uplink separate from relay volume", () => {
  expect(voiceBudget(10, 48, 45, 100)).toEqual({ mbps: 0.48, relayGB: 0.162 });
  expect(voiceBudget(10, 48, 45, 0)?.relayGB).toBe(0);
  expect(voiceBudget(0.5, 48, 45, 10)).toBeNull();
  expect(voiceBudget(3, 32, 60, 101)).toBeNull();
});
it("distinguishes silence, brief transients, soft and hot vocals", () => {
  expect(
    [
      [-60, 0],
      [-20, 2],
      [-19, 9],
      [-18, 10],
      [-6, 8],
      [-4, 7],
      [-3, 1],
    ].map(([v, n]) => levelCheck(v, n)),
  ).toEqual(["quiet", "brief", "low", "ready", "ready", "high", "hot"]);
});
it("isolates rotating peers and ignores reset counters and stale samples", () => {
  const rate = voiceThroughput(),
    a = {},
    b = {};
  const read = (who: object, bytes: number, timestamp: number, id = "one") =>
    rate(
      who,
      new Map([
        [id, { id, type: "outbound-rtp", kind: "audio", bytesSent: bytes, timestamp }],
      ]) as unknown as RTCStatsReport,
      true,
    );
  expect(read(a, 0, 0)).toBeUndefined();
  expect(read(b, 12, 1000)).toBeUndefined();
  expect(read(a, 12000, 3000)).toBe(32);
  expect(read(b, 12, 4000)).toBe(0);
  expect(read(a, 10, 5000)).toBeUndefined();
  expect(read(a, 10, 6000, "two")).toBeUndefined();
  expect(read(a, 300, 128000, "two")).toBeUndefined();
});
