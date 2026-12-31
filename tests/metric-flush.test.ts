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
  await vi.advanceTimersByTimeAsync(5999);
  expect(write).not.toHaveBeenCalled();
  await vi.advanceTimersByTimeAsync(1);
  expect(write).toHaveBeenCalledTimes(1);
  for (let i = 0; i < 10; i++) {
    flush();
    await vi.advanceTimersByTimeAsync(1000);
  }
  expect(write).toHaveBeenCalledTimes(2);
  await vi.advanceTimersByTimeAsync(2000);
  expect(write).toHaveBeenCalledTimes(2);
});
it("defers a pending entry export during voice setup without extra writes or deadline extensions", async () => {
  vi.useFakeTimers();
  const write = vi.fn(async () => {});
  const schedule = createMetricFlush(write, vi.fn());
  schedule(true);
  expect(vi.getTimerCount()).toBe(0);
  schedule();
  await vi.advanceTimersByTimeAsync(5200);
  schedule(true);
  await vi.advanceTimersByTimeAsync(4799);
  expect(write).not.toHaveBeenCalled();
  await vi.advanceTimersByTimeAsync(1);
  expect(write).toHaveBeenCalledTimes(1);
  schedule(true);
  expect(vi.getTimerCount()).toBe(0);
});

it("reports a failed local export and accepts the next batch", async () => {
  vi.useFakeTimers();
  const onError = vi.fn();
  const write = vi.fn(async () => {}).mockRejectedValueOnce(new Error("test"));
  const flush = createMetricFlush(write, onError);
  flush();
  await vi.advanceTimersByTimeAsync(6000);
  flush();
  await vi.advanceTimersByTimeAsync(6000);
  expect(onError).toHaveBeenCalledTimes(1);
  expect(write).toHaveBeenCalledTimes(2);
});
