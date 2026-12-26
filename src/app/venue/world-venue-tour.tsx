"use client";

import { useEffect, useState } from "react";
import styles from "./world-journey.module.css";
import { journeyCopy as copy } from "./world-journey-copy";

export function VenueTour({
  viewerId,
  lite,
  replay,
}: {
  viewerId: string;
  lite: boolean;
  replay: number;
}) {
  const key = `first-stage-tour-v1:${viewerId}`;
  const [step, setStep] = useState(-1);
  useEffect(() => {
    if (replay) {
      setStep(0);
      return;
    }
    try {
      if (localStorage.getItem(key)) return;
    } catch {
      /* The tour still works for this visit. */
    }
    setStep(0);
  }, [key, replay]);

  function finish() {
    setStep(-1);
    try {
      localStorage.setItem(key, "done");
    } catch {
      /* Storage is optional. */
    }
  }
  if (step < 0) return null;
  const steps = [
    [copy.listen, copy.listenHint],
    [copy.move, lite ? copy.liteHint : copy.moveHint],
    [copy.connect, copy.connectHint],
  ];
  const last = step === steps.length - 1;
  return (
    <div className={styles.extra} data-testid="world-venue-tour">
      <div aria-live="polite">
        <span className={styles.tag}>
          {copy.tour} · {step + 1} / {steps.length}
        </span>
        <strong>{steps[step][0]}</strong>
        <p>{steps[step][1]}</p>
      </div>
      <div className={styles.row}>
        {!last && (
          <button className={styles.skip} type="button" onClick={finish}>
            {copy.skip}
          </button>
        )}
        <button
          type="button"
          className={styles.action}
          onClick={last ? finish : () => setStep(step + 1)}
        >
          {last ? copy.done : copy.next}
        </button>
      </div>
    </div>
  );
}
