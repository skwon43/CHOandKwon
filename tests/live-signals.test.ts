import { describe, expect, test } from "vitest";
import { deliverySignals, liveSignalSchema } from "../src/showcase/live-signals";

const performanceId = "5f0f52ef-4f22-4bd1-8583-b89fead8d643";
const senderId = "2a601145-c3a8-4273-a182-ff35c2d756bc";

describe("showcase live signals", () => {
  test("accepts bounded reactions and WebRTC offers", () => {
    expect(
      liveSignalSchema.safeParse({
        type: "reaction",
        performanceId,
        senderId,
        reaction: "clap",
        displayName: "Listener",
      }).success,
    ).toBe(true);
    expect(
      liveSignalSchema.safeParse({
        type: "offer",
        performanceId,
        senderId,
        targetId: "6607cc36-1818-4bfd-8ca7-0325743d199f",
        description: { type: "offer", sdp: "v=0" },
      }).success,
    ).toBe(true);
  });

  test("delivers a resumed listener in order without exposing its resume key", () => {
    const ready = { type: "listener-ready", performanceId, senderId } as const;
    expect(deliverySignals(ready)).toEqual([ready]);
    const resumed = liveSignalSchema.parse({
      ...ready,
      resumeId: "6607cc36-1818-4bfd-8ca7-0325743d199f",
    });
    expect(deliverySignals(resumed)).toEqual([{ ...ready, type: "leave" }, ready]);
    expect(liveSignalSchema.safeParse({ ...ready, resumeId: "invalid" }).success).toBe(
      false,
    );
  });
  test("rejects unsupported reactions and oversized descriptions", () => {
    expect(
      liveSignalSchema.safeParse({
        type: "reaction",
        performanceId,
        senderId,
        reaction: "spam",
        displayName: "Listener",
      }).success,
    ).toBe(false);
    expect(
      liveSignalSchema.safeParse({
        type: "offer",
        performanceId,
        senderId,
        targetId: senderId,
        description: { type: "offer", sdp: "x".repeat(100_001) },
      }).success,
    ).toBe(false);
  });
});
