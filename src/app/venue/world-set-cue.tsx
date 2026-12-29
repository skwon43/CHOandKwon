"use client";

import { useEffect, useRef, useState } from "react";
import { label } from "../../i18n/launch";
import type { ShowcasePerformanceView } from "../../showcase/types";
import { finishedSet } from "../../venue/world-stage-program";
import styles from "./world-venue-hud.module.css";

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
