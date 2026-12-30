"use client";
import { useEffect, useState } from "react";
import { label } from "../../i18n/launch";
import { attendanceChanged, attendancePrefix, leadMs } from "../../showcase/reminder";
import { ServiceButton } from "../service-ui";

export function GoingButton({
  show,
  until,
}: {
  show: { id: string; startsAt: string };
  until?: number;
}) {
  const key = `${attendancePrefix}${show.id}`;
  const [saved, mark] = useState(false);
  const [error, fail] = useState(false);

  useEffect(() => {
    function refresh() {
      try {
        mark(localStorage.getItem(key) === show.startsAt);
        fail(false);
      } catch {
        fail(true);
      }
    }
    refresh();
    window.addEventListener(attendanceChanged, refresh);
    window.addEventListener("storage", refresh);
    return () => {
      window.removeEventListener(attendanceChanged, refresh);
      window.removeEventListener("storage", refresh);
    };
  }, [key, show.startsAt]);
  return (
    <>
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

      {saved && until !== undefined && until > 0 && until <= leadMs && (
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
  );
}
