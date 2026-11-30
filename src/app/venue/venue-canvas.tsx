"use client";

import { useEffect, useRef } from "react";
import type { Position, PresenceSnapshot } from "../../venue/presence";
import { createVenueScene } from "../../venue/scene";
import styles from "./venue.module.css";

export default function VenueCanvas({
  snapshot,
  position,
  onUnavailable,
}: {
  snapshot: PresenceSnapshot | null;
  position: Position | null;
  onUnavailable: () => void;
}) {
  const hostRef = useRef<HTMLDivElement>(null);
  const sceneRef = useRef<ReturnType<typeof createVenueScene>>(null);

  useEffect(() => {
    if (!hostRef.current) return;
    try {
      sceneRef.current = createVenueScene(hostRef.current, onUnavailable);
      if (!sceneRef.current) onUnavailable();
    } catch {
      onUnavailable();
    }
    return () => {
      sceneRef.current?.dispose();
      sceneRef.current = null;
    };
  }, [onUnavailable]);

  useEffect(() => {
    sceneRef.current?.update(snapshot?.guests ?? [], snapshot?.selfId, position);
  }, [snapshot, position]);

  return <div className={styles.canvas} ref={hostRef} aria-hidden="true" />;
}
