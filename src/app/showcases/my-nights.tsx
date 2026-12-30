"use client";
import Link from "next/link";
import { useEffect, useState } from "react";
import { label } from "../../i18n/launch";
import {
  attendanceChanged,
  attendancePrefix,
  savedShow,
} from "../../showcase/reminder";
import type { ShowcasePerformanceView } from "../../showcase/types";
import { LocalPerformanceTime } from "./public-performance-view";
import { publicPerformanceHref } from "./public-schedule-links";
import css from "./my-nights.module.css";

type Slot = NonNullable<ReturnType<typeof savedShow>>;
export function MyNights({ schedule = [] }: { schedule?: ShowcasePerformanceView[] }) {
  const [list, set] = useState<Slot[]>([]);
  const [error, failed] = useState(false);
  useEffect(() => {
    let timer: number | undefined;
    function refresh() {
      window.clearTimeout(timer);
      if (document.hidden) return;
      try {
        const now = Date.now(),
          found: Slot[] = [];
        for (let i = 0; i < localStorage.length; i++) {
          const key = localStorage.key(i);
          if (!key?.startsWith(attendancePrefix)) continue;
          const item = savedShow(key, localStorage.getItem(key), now);
          if (item) found.push(item);
        }
        found.sort((a, b) => a.start - b.start);
        set(found);
        failed(false);
        if (found.length)
          timer = window.setTimeout(
            refresh,
            Math.min(3600000, found[0].start - now + 50),
          );
      } catch {
        set([]);
      }
    }
    function changed(e: StorageEvent) {
      if (!e.key || e.key.startsWith(attendancePrefix)) refresh();
    }
    refresh();
    window.addEventListener(attendanceChanged, refresh);
    window.addEventListener("storage", changed);
    document.addEventListener("visibilitychange", refresh);
    return () => {
      window.clearTimeout(timer);
      window.removeEventListener(attendanceChanged, refresh);
      window.removeEventListener("storage", changed);
      document.removeEventListener("visibilitychange", refresh);
    };
  }, []);
  if (!list.length) return null;
  return (
    <details className={css.nights} data-testid="my-nights">
      <summary>
        {label(
          "My reminders on this device",
          "이 기기의 공연 알림",
          "この端末のリマインダー",
        )}{" "}
        · {list.length}
      </summary>
      <small>
        {label(
          "Available to anyone using this browser. Leave the site open for the 10-minute alert. Check the show for schedule changes.",
          "이 브라우저를 쓰는 사람에게도 보입니다. 사이트를 열어 두면 10분 전에 알려드려요. 일정 변경은 상세에서 확인하세요.",
          "このブラウザで共有されます。サイトを開いていると10分前にお知らせします。変更は詳細でご確認ください。",
        )}
      </small>
      <ol>
        {list.map((item) => {
          const show = schedule.find(
            (s) =>
              s.id === item.id &&
              s.status === "scheduled" &&
              s.startsAt === item.startsAt,
          );
          return (
            <li key={item.id}>
              <Link prefetch={false} href={publicPerformanceHref(item.id)}>
                <LocalPerformanceTime value={item.startsAt} />
                <strong>
                  {show?.artistName ??
                    label("Check schedule", "일정 확인", "予定を確認")}{" "}
                  ↗
                </strong>
              </Link>
              <button
                type="button"
                onClick={() => {
                  try {
                    const key = attendancePrefix + item.id;
                    if (localStorage.getItem(key) === item.startsAt)
                      localStorage.removeItem(key);
                    window.dispatchEvent(new Event(attendanceChanged));
                  } catch {
                    failed(true);
                  }
                }}
              >
                {label("Remove reminder", "알림 해제", "通知を解除")}
              </button>
            </li>
          );
        })}
      </ol>
      {error && (
        <p role="alert">
          {label(
            "Could not update reminders.",
            "알림 변경 실패",
            "通知を変更できませんでした。",
          )}
        </p>
      )}
    </details>
  );
}
