import { expect, it, vi } from "vitest";
import { createSnapshotQueue } from "../src/db/snapshot-queue";

it("batches waiting commits but never resolves a later write from an active snapshot", async () => {
  const queue = createSnapshotQueue();
  let finish = () => {};
  const write = vi.fn(
    () =>
      new Promise<void>((resolve) => {
        finish = resolve;
      }),
  );
  const first = queue(write);
  expect(queue(write)).toBe(first);
  await Promise.resolve();
  expect(write).toHaveBeenCalledTimes(1);
  const second = queue(write);
  expect(second).not.toBe(first);
  for (let i = 0; i < 30; i++) expect(queue(write)).toBe(second);
  finish();
  await first;
  await Promise.resolve();
  expect(write).toHaveBeenCalledTimes(2);
  finish();
  await second;
});
it("propagates a failed write to its batch and retries for the next commit", async () => {
  const queue = createSnapshotQueue();
  const first = queue(async () => {
    throw new Error("disk");
  });
  expect(queue(async () => {})).toBe(first);
  await expect(first).rejects.toThrow("disk");
  await expect(queue(async () => {})).resolves.toBeUndefined();
});
