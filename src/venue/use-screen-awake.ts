"use client";
import { useEffect, useState } from "react";

export function useScreenAwake() {
  const [available, setAvailable] = useState(false);
  const [enabled, setEnabled] = useState(false);
  const [failed, setFailed] = useState(false);
  useEffect(() => setAvailable(!!navigator.wakeLock), []);
  useEffect(() => {
    if (!available || !enabled) return;
    let generation = 0;
    let lock: WakeLockSentinel | undefined;
    const release = () => {
      generation++;
      const old = lock;
      lock = undefined;
      void old?.release().catch(() => {});
    };
    const change = async () => {
      if (document.hidden) {
        release();
        return;
      }
      if (lock) return;
      const attempt = ++generation;
      const decline = () => {
        if (attempt === generation && !document.hidden) {
          setEnabled(false);
          setFailed(true);
        }
      };
      try {
        const next = await navigator.wakeLock.request("screen");
        if (attempt !== generation || document.hidden) {
          void next.release().catch(() => {});
          return;
        }
        lock = next;
        next.addEventListener("release", decline, { once: true });
        if (next.released) decline();
      } catch {
        decline();
      }
    };
    void change();
    document.addEventListener("visibilitychange", change);
    window.addEventListener("pagehide", release);
    window.addEventListener("pageshow", change);
    return () => {
      release();
      document.removeEventListener("visibilitychange", change);
      window.removeEventListener("pagehide", release);
      window.removeEventListener("pageshow", change);
    };
  }, [enabled, available]);
  return {
    available,
    enabled,
    failed,
    toggle() {
      setFailed(false);
      setEnabled((v) => !v);
    },
  };
}
