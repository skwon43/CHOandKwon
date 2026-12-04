"use client";

import { type RefObject, useEffect, useRef } from "react";
import type { StudioQuality } from "../../../docs/world-02-a/studio/quality";
import { createWorldVenueScene } from "../../venue/preview-scene";
import type { WorldPose, WorldSnapshot } from "../../venue/world-contract";
import styles from "./venue.module.css";

export type WorldRendererRef = RefObject<ReturnType<
  typeof createWorldVenueScene
> | null>;

export default function WorldVenueCanvas({
  snapshot,
  renderer,
  quality,
  diagnosticsAllowed,
  inputBlocked,
  onUnavailable,
  onReady,
  onPose,
  onGesture,
}: {
  snapshot: WorldSnapshot | null;
  renderer: WorldRendererRef;
  quality: StudioQuality;
  diagnosticsAllowed: boolean;
  inputBlocked: boolean;
  onUnavailable: () => void;
  onReady: () => void;
  onPose: (pose: WorldPose) => void;
  onGesture: () => void;
}) {
  const hostRef = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const host = hostRef.current;
    if (!host) return;
    const diagnostics =
      diagnosticsAllowed &&
      new URLSearchParams(window.location.search).get("worldDiagnostics") === "1";
    try {
      renderer.current = createWorldVenueScene(host, {
        onUnavailable,
        onReady,
        onPose,
        onGesture,
        diagnostics,
      });
      if (!renderer.current) onUnavailable();
    } catch {
      onUnavailable();
    }
    return () => {
      renderer.current?.dispose();
      renderer.current = null;
    };
  }, [renderer, diagnosticsAllowed, onUnavailable, onReady, onPose, onGesture]);
  useEffect(() => {
    renderer.current?.setQuality(quality);
  }, [quality, renderer]);
  useEffect(() => {
    renderer.current?.setInputBlocked(inputBlocked);
  }, [inputBlocked, renderer]);
  useEffect(() => {
    renderer.current?.update(snapshot);
  }, [snapshot, renderer]);
  return <div className={styles.canvas} ref={hostRef} />;
}
