// Callers have already committed. They can share only a dump that hasn't
// started yet. A commit during export must wait for a subsequent dump.
export function createSnapshotQueue() {
  let previous = Promise.resolve();
  let pending: Promise<void> | undefined;
  return (write: () => Promise<void>) => {
    if (pending) return pending;
    function start() {
      pending = undefined;
      return write();
    }
    pending = previous.then(start, start);
    previous = pending;
    return pending;
  };
}
