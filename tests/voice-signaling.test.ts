import { afterEach, expect, it, vi } from "vitest";
import {
  livePollTimeout,
  publishHandshake,
  VoiceRejected,
} from "../src/showcase/voice-signaling";

afterEach(() => {
  vi.useRealTimers();
});

it("retries a lost handshake exactly once without waiting for the next heartbeat", async () => {
  vi.useFakeTimers();
  const publish = vi.fn(async () => {}).mockRejectedValueOnce(new Error("lost"));
  const task = publishHandshake(publish, () => true, new AbortController().signal);
  await vi.advanceTimersByTimeAsync(249);
  expect(publish).toHaveBeenCalledOnce();
  await vi.advanceTimersByTimeAsync(1);
  await task;
  expect(publish).toHaveBeenCalledTimes(2);
  expect(vi.getTimerCount()).toBe(0);
});

it.each(["denied", "stale", "closed", "unavailable"])(
  "does not loop when handshake is %s",
  async (kind) => {
    vi.useFakeTimers();
    const controller = new AbortController();
    let active = true;
    const error = kind === "denied" ? new VoiceRejected() : new Error();
    const publish = vi.fn(async () => {
      throw error;
    });
    const result = expect(
      publishHandshake(publish, () => active, controller.signal),
    ).rejects.toBe(error);
    await vi.advanceTimersByTimeAsync(20);
    if (kind === "stale") active = false;
    if (kind === "closed") controller.abort();
    await vi.advanceTimersByTimeAsync(2000);
    await result;
    expect(publish).toHaveBeenCalledTimes(kind === "unavailable" ? 2 : 1);
    expect(vi.getTimerCount()).toBe(0);
  },
);

it("extends only a pending handshake, leaving idle and initial timeouts unchanged", () => {
  expect(livePollTimeout(false, true)).toBe(6000);
  expect(livePollTimeout(true, false)).toBe(2000);
  expect(livePollTimeout(true, true)).toBe(3200);
});
