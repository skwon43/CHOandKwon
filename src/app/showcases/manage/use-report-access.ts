import { useEffect, useState } from "react";

export const reportApi = "/api/showcase/venue-reports";
const hour = 3_600_000;

export function useReportAccess(until: number | null, observed: number) {
  const [lost, setLost] = useState(false);
  const [ending, setEnding] = useState(until !== null && until - observed <= hour);

  // Use elapsed time since the DB observation, independent of workstation timezone.
  useEffect(() => {
    if (lost) return;
    const remaining = until === null ? Infinity : until - observed;
    // Refresh can replace a permanent grant with a short one. Warn immediately.
    setEnding(remaining <= hour);
    const deadline = Date.now() + remaining;
    let timer: number;
    let active = true;
    let request: AbortController | undefined;
    async function check() {
      window.clearTimeout(timer);
      const left = deadline - Date.now();
      if (left <= 0) {
        setLost(true);
        return;
      }
      setEnding(left <= hour);
      if (document.hidden) return;
      timer = window.setTimeout(check, Math.min(60_000, left));
      if (request) return;
      request = new AbortController();
      try {
        const res = await fetch(reportApi, {
          method: "HEAD",
          cache: "no-store",
          signal: AbortSignal.any([request.signal, AbortSignal.timeout(10_000)]),
        });
        if (active && (res.status === 401 || res.status === 403)) setLost(true);
      } catch {
        // A transient outage does not invalidate a draft. The server checks every write.
      } finally {
        request = undefined;
      }
    }
    if (!document.hidden)
      timer = window.setTimeout(
        check,
        Math.max(0, Math.min(60_000, deadline - Date.now())),
      );
    document.addEventListener("visibilitychange", check);
    return () => {
      active = false;
      window.clearTimeout(timer);
      request?.abort();
      document.removeEventListener("visibilitychange", check);
    };
  }, [lost, until, observed]);

  return { lost, ending, loseAccess: () => setLost(true) };
}
