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
  return () => {
    clearTimeout(quiet);
    quiet = setTimeout(flush, 1250);
    deadline ??= setTimeout(flush, 10000);
  };
}
