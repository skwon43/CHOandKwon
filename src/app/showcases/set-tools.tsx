"use client";
import { useEffect, useState } from "react";
import { label } from "../../i18n/launch";
import { eventCalendar, remaining } from "../../showcase/calendar";
import type { PublicPerformance } from "../../showcase/public-schedule";
import { attendanceChanged, attendancePrefix } from "../../showcase/reminder";
import { ServiceButton, ServiceLink } from "../service-ui";
import { saveFile } from "./export";
import { PrintCard } from "./print-card";
import { publicPerformanceHref } from "./public-schedule-links";
import styles from "./schedule.module.css";
export function SetTools({
  show,
  serverTimeMs,
  link = false,
}: {
  show: PublicPerformance;
  serverTimeMs?: number;
  link?: boolean;
}) {
  const [now, tick] = useState(serverTimeMs);
  const key = `${attendancePrefix}${show.id}`;
  const [saved, mark] = useState(false);
  const [error, fail] = useState(false);
  const scheduled = show.status === "scheduled";
  useEffect(() => {
    try {
      mark(localStorage.getItem(key) === show.startsAt);
    } catch {
      fail(true);
    }
    if (!scheduled) return;
    const start = performance.now(),
      origin = serverTimeMs ?? Date.now();
    const update = () => tick(origin + performance.now() - start);
    update();
    const timer = setInterval(update, 1000);
    return () => clearInterval(timer);
  }, [scheduled, serverTimeMs, show.startsAt, key]);
  if (!scheduled && show.status !== "live") return null;
  const path = publicPerformanceHref(show.id);
  const until = Date.parse(show.startsAt) - (now ?? 0);
  return (
    <div className={styles.controls} data-testid="set-tools">
      {link && <ServiceLink href={path}>{show.artistName} ↗</ServiceLink>}
      {scheduled && (
        <>
          {now !== undefined && (
            <strong
              style={{ fontVariantNumeric: "tabular-nums" }}
              data-testid="set-countdown"
            >
              {until > 0
                ? `T − ${remaining(until)}`
                : label("Checking stage…", "무대 확인 중", "確認中…")}
            </strong>
          )}
          <ServiceButton
            aria-pressed={saved}
            data-testid="set-going"
            onClick={() => {
              try {
                if (saved) localStorage.removeItem(key);
                else localStorage.setItem(key, show.startsAt);
                mark(!saved);
                window.dispatchEvent(new Event(attendanceChanged));
                fail(false);
              } catch {
                fail(true);
              }
            }}
          >
            {saved
              ? label(
                  "✓ Going · 10 min alert here",
                  "✓ 관람 예정 · 사이트에서 10분 전 알림",
                  "✓ 参加予定 · サイトで10分前に通知",
                )
              : label("Mark as going", "관람 예정 표시", "参加予定にする")}
          </ServiceButton>
          <ServiceButton
            data-testid="set-calendar"
            onClick={() =>
              saveFile(
                new Blob([eventCalendar(show, new URL(path, location.origin).href)], {
                  type: "text/calendar;charset=utf-8",
                }),
                "first-stage.ics",
              )
            }
          >
            {label("Add to calendar", "일정 추가", "カレンダーに追加")}
          </ServiceButton>
          {saved && until > 0 && until <= 600000 && (
            <span role="status">
              {label("Starts soon", "곧 시작합니다", "まもなく開演")}
            </span>
          )}
          {error && (
            <span role="alert">
              {label(
                "Device storage unavailable",
                "이 기기에 저장할 수 없어요",
                "保存できません",
              )}
            </span>
          )}
        </>
      )}
      {!link && show.artistName && show.title && (
        <PrintCard
          show={{
            artistName: show.artistName,
            title: show.title,
            startsAt: show.startsAt,
            coverUrl: show.coverUrl,
            path,
          }}
        />
      )}
    </div>
  );
}
