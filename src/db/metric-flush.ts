// Only local aggregate counters tolerate a delayed on-disk snapshot. The
// database transaction has already committed when this function is called.
export function createMetricFlush(write: () => Promise<void>, onError: () => void) {
  let quiet: ReturnType<typeof setTimeout> | undefined;
  let deadline: ReturnType<typeof setTimeout> | undefined;
  function flush() {
    clearTimeout(quiet);
    clearTimeout(deadline);
    quiet = deadline = undefined;
    void write().catch(onError);
  }
  return (pendingOnly = false) => {
    // A handshake can move a pending export, never create another one.
    if (pendingOnly && !deadline) return;
    clearTimeout(quiet);
    // Let the entry handshake settle before exporting the local DB.
    // Continuous activity still has the original ten-second upper bound.
    quiet = setTimeout(flush, 6000);
    deadline ??= setTimeout(flush, 10000);
  };
}
