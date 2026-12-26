"use client";

import Link from "next/link";
import { useEffect, useRef, useState } from "react";
import styles from "../venue/world-journey.module.css";
import { journeyCopy as copy } from "../venue/world-journey-copy";

type Notice = { id: string; viewerId: string; artist: string; remainingMs: number };

export function useFollowAlert(
  identity: string | null | undefined,
  observing: boolean,
  performanceId?: string,
) {
  const [notice, setNotice] = useState<Notice | null>(null);
  const seen = useRef("");
  useEffect(() => {
    setNotice(null);
    if (!identity || (observing && !performanceId)) return;
    let request: AbortController | undefined;
    let hide: number | undefined;
    async function check() {
      if (document.hidden || request) return;
      const controller = new AbortController();
      request = controller;
      const timeout = window.setTimeout(() => controller.abort(), 7000);
      try {
        const response = await fetch("/api/engagement/on-stage", {
          signal: controller.signal,
          cache: "no-store",
        });
        if (!response.ok) return;
        const { live }: { live: Notice | null } = await response.json();
        if (
          controller.signal.aborted ||
          document.hidden ||
          !live ||
          (observing && live.id !== performanceId)
        )
          return;
        const key = `first-stage-live:${live.viewerId}`;
        if (seen.current === key + live.id) return;
        try {
          if (sessionStorage.getItem(key) === live.id) return;
          sessionStorage.setItem(key, live.id);
        } catch {
          /* In-memory deduplication still works when storage is disabled. */
        }
        seen.current = key + live.id;
        setNotice(live);
        window.clearTimeout(hide);
        hide = window.setTimeout(
          () => setNotice(null),
          Math.min(15000, live.remainingMs),
        );
      } catch {
        /* Listening is independent of notifications. */
      } finally {
        window.clearTimeout(timeout);
        request = undefined;
      }
    }
    void check();
    const interval = observing ? undefined : window.setInterval(check, 30000);
    document.addEventListener("visibilitychange", check);
    window.addEventListener("online", check);
    return () => {
      request?.abort();
      window.clearInterval(interval);
      window.clearTimeout(hide);
      document.removeEventListener("visibilitychange", check);
      window.removeEventListener("online", check);
    };
  }, [identity, observing, performanceId]);
  return { notice: identity ? notice : null, dismiss: () => setNotice(null) };
}

export function FollowAlert({
  alert,
  inVenue = false,
}: {
  alert: ReturnType<typeof useFollowAlert>;
  inVenue?: boolean;
}) {
  if (!alert.notice) return null;
  return (
    <div
      className={inVenue ? styles.inlineAlert : styles.toast}
      data-testid="follow-live-alert"
      role="status"
    >
      <span>{copy.liveAlert.replace("{artist}", alert.notice.artist)}</span>
      {!inVenue && (
        <Link href="/venue" prefetch={false}>
          {copy.enter}
        </Link>
      )}
      <button
        type="button"
        className={styles.close}
        aria-label={copy.dismiss}
        onClick={alert.dismiss}
      >
        ×
      </button>
    </div>
  );
}
