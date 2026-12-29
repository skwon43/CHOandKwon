"use client";

import Link from "next/link";
import { useEffect, useState } from "react";
import { label } from "../../i18n/launch";
import type { PublicPerformance } from "../../showcase/public-schedule";
import {
  attendanceChanged,
  attendancePrefix,
  savedShow,
} from "../../showcase/reminder";
import { publicPerformanceHref } from "../showcases/public-schedule-links";
import styles from "../venue/world-journey.module.css";
import { journeyCopy as copy } from "../venue/world-journey-copy";

export function SetReminder() {
  const [notice, show] = useState<PublicPerformance>();
  useEffect(() => {
    let timer: number | undefined,
      hide: number | undefined,
      active: AbortController | undefined;
    const skipped = new Set<string>();
    function check() {
      window.clearTimeout(timer);
      active?.abort();
      active = undefined;
      if (document.hidden) return;
      try {
        const now = Date.now();
        let next: ReturnType<typeof savedShow>;
        for (let i = 0; i < localStorage.length; i++) {
          const key = localStorage.key(i);
          if (!key?.startsWith(attendancePrefix)) continue;
          const candidate = savedShow(key, localStorage.getItem(key), now);
          if (
            !candidate ||
            skipped.has(key) ||
            sessionStorage.getItem(key) === candidate.startsAt
          )
            continue;
          if (!next || candidate.start < next.start) next = candidate;
        }
        if (!next) return;
        if (next.delay > 0) {
          timer = window.setTimeout(check, Math.min(3600000, next.delay));
          return;
        }
        active = new AbortController();
        void confirmShow(next.id, next.startsAt, active);
      } catch {
        /* Attendance is optional on devices with restricted storage. */
      }
    }
    async function confirmShow(id: string, startsAt: string, request: AbortController) {
      const timeout = window.setTimeout(() => request.abort(), 6500);
      const key = attendancePrefix + id;
      try {
        const response = await fetch(`/api/showcase/schedule/${id}`, {
          cache: "no-store",
          signal: request.signal,
        });
        if (response.status === 404) {
          skipped.add(key);
          return;
        }
        if (!response.ok) return;
        const set: PublicPerformance = await response.json();
        if (
          request.signal.aborted ||
          document.hidden ||
          localStorage.getItem(key) !== startsAt
        )
          return;
        const left = Date.parse(startsAt) - Date.now();
        if (
          set.id !== id ||
          set.startsAt !== startsAt ||
          set.status !== "scheduled" ||
          left <= 0
        ) {
          skipped.add(key);
          return;
        }
        sessionStorage.setItem(key, startsAt);
        show(set);
        window.clearTimeout(hide);
        hide = window.setTimeout(() => show(undefined), Math.min(20000, left));
      } catch {
        /* Retry a temporary network failure while the set is upcoming. */
      } finally {
        window.clearTimeout(timeout);
        if (request === active) timer = window.setTimeout(check, 30000);
      }
    }
    function update() {
      show(undefined);
      skipped.clear();
      check();
    }
    function changed(e: StorageEvent) {
      if (!e.key || e.key.startsWith(attendancePrefix)) update();
    }
    check();
    window.addEventListener(attendanceChanged, update);
    window.addEventListener("storage", changed);
    document.addEventListener("visibilitychange", check);
    return () => {
      active?.abort();
      active = undefined;
      window.clearTimeout(timer);
      window.clearTimeout(hide);
      window.removeEventListener(attendanceChanged, update);
      window.removeEventListener("storage", changed);
      document.removeEventListener("visibilitychange", check);
    };
  }, []);
  if (!notice) return null;
  return (
    <div role="status" data-testid="set-reminder" className={styles.toast}>
      <span>
        {label("Starting soon", "곧 시작해요", "まもなく開演")} ·{" "}
        {notice.artistName ?? notice.title}
      </span>
      <Link
        prefetch={false}
        href={publicPerformanceHref(notice.id)}
        onClick={() => show(undefined)}
      >
        {label("View set", "공연 보기", "公演を見る")}
      </Link>
      <button
        type="button"
        className={styles.close}
        aria-label={copy.dismiss}
        onClick={() => show(undefined)}
      >
        ×
      </button>
    </div>
  );
}
