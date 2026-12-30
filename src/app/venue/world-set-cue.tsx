"use client";

import { useEffect, useRef, useState } from "react";
import { label } from "../../i18n/launch";
import type { ShowcasePerformanceView } from "../../showcase/types";
import { finishedSet } from "../../venue/world-stage-program";
import styles from "./world-venue-hud.module.css";

export function StageCountdown({
  next,
  clock,
}: {
  next: ShowcasePerformanceView;
  clock: () => number;
}) {
  const [seconds, show] = useState(0);
  const start = Date.parse(next.startsAt);
  useEffect(() => {
    let timer: number | undefined;
    const update = () => {
      window.clearTimeout(timer);
      if (document.hidden) {
        show(0);
        return;
      }
      const now = clock();
      if (!now) {
        timer = window.setTimeout(update, 500);
        return;
      }
      const left = start - now;
      if (!(left > 0)) {
        show(0);
        return;
      }
      const n = Math.ceil(left / 1000);
      show(n <= 10 ? n : 0);
      // Far away, only wake occasionally to check for server clock corrections.
      timer = window.setTimeout(
        update,
        n > 10 ? Math.min(15000, left - 10000 + 5) : left - (n - 1) * 1000 + 5,
      );
    };
    update();
    document.addEventListener("visibilitychange", update);
    return () => {
      window.clearTimeout(timer);
      document.removeEventListener("visibilitychange", update);
    };
  }, [start, clock]);
  if (!seconds) return null;
  return (
    <div className={styles.cue} data-testid="stage-countdown" data-countdown="true">
      <span>
        {label("Up next", "잠시 후", "まもなく")}　T −{" "}
        {String(seconds).padStart(2, "0")}
      </span>
      <strong>{next.artistName}</strong>
    </div>
  );
}

export function SetCue({
  live,
  connected,
  lastServerTime,
}: {
  live?: ShowcasePerformanceView;
  connected: boolean;
  lastServerTime: () => number;
}) {
  const prior = useRef<ShowcasePerformanceView | undefined>(undefined);
  const [cue, setCue] = useState<{ id: string; artist: string; start: boolean }>();
  useEffect(() => {
    if (!connected || live?.id === prior.current?.id) return;
    const ended = finishedSet(prior.current, live, lastServerTime());
    // A short empty schedule during reconnection is not the end of the set.
    if (!live && !ended) return;
    prior.current = live;
    const show = live ?? ended;
    if (show) setCue({ id: show.id, artist: show.artistName, start: !!live });
  }, [live, connected, lastServerTime]);
  useEffect(() => {
    if (!cue) return;
    const id = window.setTimeout(() => setCue(undefined), 2800);
    return () => window.clearTimeout(id);
  }, [cue]);
  if (!cue || !connected) return null;
  return (
    <div
      className={styles.cue}
      key={cue.id + String(cue.start)}
      data-testid="set-cue"
      data-start={cue.start}
      role="status"
    >
      <span>
        {cue.start
          ? label("Now on stage", "지금 무대 위", "出演中")
          : label("Set complete", "공연 종료", "終演")}
      </span>
      <strong>{cue.artist}</strong>
    </div>
  );
}
