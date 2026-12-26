"use client";

import { useEffect, useState } from "react";
import styles from "./world-journey.module.css";
import { journeyCopy as copy } from "./world-journey-copy";

export function SetStats({
  performanceId,
  audience,
  reactions,
}: {
  performanceId: string;
  audience: number;
  reactions: number | null;
}) {
  const [followers, setFollowers] = useState<number | null>(null);
  useEffect(() => {
    let request: AbortController | undefined;
    async function refresh() {
      if (document.hidden || request) return;
      const controller = new AbortController();
      request = controller;
      const timeout = window.setTimeout(() => controller.abort(), 7000);
      try {
        const response = await fetch(
          `/api/engagement/performances/${encodeURIComponent(performanceId)}`,
          { cache: "no-store", signal: controller.signal },
        );
        if (!response.ok) throw new Error("Statistics unavailable");
        const { newFollowers } = await response.json();
        if (request === controller)
          setFollowers(Number.isSafeInteger(newFollowers) ? newFollowers : null);
      } catch {
        if (request === controller) setFollowers(null);
      } finally {
        window.clearTimeout(timeout);
        request = undefined;
      }
    }
    void refresh();
    const interval = window.setInterval(refresh, 10000);
    document.addEventListener("visibilitychange", refresh);
    window.addEventListener("online", refresh);
    return () => {
      request?.abort();
      request = undefined;
      window.clearInterval(interval);
      document.removeEventListener("visibilitychange", refresh);
      window.removeEventListener("online", refresh);
    };
  }, [performanceId]);

  return (
    <details className={styles.extra} data-testid="world-set-stats">
      <summary className={styles.metrics} aria-label={copy.stats}>
        <span>
          <strong data-testid="set-room">{audience}</strong>
          {copy.audience}
        </span>
        <span>
          <strong data-testid="set-reactions">{reactions ?? "—"}</strong>
          {copy.reactions}
        </span>
        <span>
          <strong data-testid="set-follows">{followers ?? "—"}</strong>
          {copy.followers}
        </span>
      </summary>
      <p>{copy.explainStats}</p>
    </details>
  );
}
