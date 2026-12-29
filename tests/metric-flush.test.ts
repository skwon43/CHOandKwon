import { afterEach, expect, it, vi } from "vitest";
import { createMetricFlush } from "../src/db/metric-flush";

afterEach(() => {
  vi.useRealTimers();
});
it("coalesces entry bursts and bounds a continuous stream of local counter updates", async () => {
  vi.useFakeTimers();
  const write = vi.fn(async () => {});
  const flush = createMetricFlush(write, () => {
    throw Error();
  });
  for (let i = 0; i < 30; i++) flush();
  expect(write).not.toHaveBeenCalled();
  await vi.advanceTimersByTimeAsync(1250);
  expect(write).toHaveBeenCalledTimes(1);
  for (let i = 0; i < 10; i++) {
    flush();
    await vi.advanceTimersByTimeAsync(1000);
  }
  expect(write).toHaveBeenCalledTimes(2);
  await vi.advanceTimersByTimeAsync(2000);
  expect(write).toHaveBeenCalledTimes(2);
});
it("reports a failed local export and accepts the next batch", async () => {
  vi.useFakeTimers();
  const onError = vi.fn();
  const write = vi.fn(async () => {}).mockRejectedValueOnce(new Error("test"));
  const flush = createMetricFlush(write, onError);
  flush();
  await vi.advanceTimersByTimeAsync(1300);
  flush();
  await vi.advanceTimersByTimeAsync(1300);
  expect(onError).toHaveBeenCalledTimes(1);
  expect(write).toHaveBeenCalledTimes(2);
});
