"use client";
import { useEffect, useState } from "react";
import { label } from "../../i18n/launch";
import { eventCalendar, remaining } from "../../showcase/calendar";
import type { PublicPerformance } from "../../showcase/public-schedule";
import { ServiceButton, ServiceLink } from "../service-ui";
import { saveFile } from "./export";
import { GoingButton } from "./going-button";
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
  const scheduled = show.status === "scheduled";
  useEffect(() => {
    if (!scheduled) return;
    const start = performance.now(),
      origin = serverTimeMs ?? Date.now();
    const update = () => {
      if (!document.hidden) tick(origin + performance.now() - start);
    };
    document.addEventListener("visibilitychange", update);
    update();
    const timer = setInterval(update, 1000);
    return () => {
      clearInterval(timer);
      document.removeEventListener("visibilitychange", update);
    };
  }, [scheduled, serverTimeMs]);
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
          <GoingButton show={show} until={until} />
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
