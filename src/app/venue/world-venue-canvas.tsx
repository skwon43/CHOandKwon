"use client";

import { type RefObject, useEffect, useRef } from "react";
import {
  createWorldVenueScene,
  type WorldAvatarChatBubble,
  type WorldRenderResolution,
} from "../../venue/preview-scene";
import type { WorldPose, WorldSnapshot } from "../../venue/world-contract";
import type { WorldQuality } from "../../venue/world-render-quality";
import styles from "./venue.module.css";
import bubbleStyles from "./world-venue-bubble.module.css";

export type WorldRendererRef = RefObject<ReturnType<
  typeof createWorldVenueScene
> | null>;

export default function WorldVenueCanvas({
  snapshot,
  renderer,
  quality,
  diagnosticsAllowed,
  inputBlocked,
  chatBubbles,
  selectedGuestId,
  onSelectGuest,
  onUnavailable,
  onReady,
  onRenderResolution,
  onPose,
  onGesture,
}: {
  snapshot: WorldSnapshot | null;
  renderer: WorldRendererRef;
  quality: WorldQuality;
  diagnosticsAllowed: boolean;
  inputBlocked: boolean;
  chatBubbles?: readonly WorldAvatarChatBubble[];
  selectedGuestId: string | null;
  onSelectGuest: (id: string, anchor: { x: number; y: number }) => void;
  onUnavailable: () => void;
  onReady: () => void;
  onRenderResolution: (resolution: WorldRenderResolution) => void;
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
        onRenderResolution,
        onPose,
        onGesture,
        chatBubbleClassName: bubbleStyles.bubble,
        chatLabelClassName: bubbleStyles.nameplate,
        onSelectGuest,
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
  }, [
    renderer,
    diagnosticsAllowed,
    onUnavailable,
    onReady,
    onRenderResolution,
    onPose,
    onGesture,
    onSelectGuest,
  ]);
  useEffect(() => {
    renderer.current?.setQuality(quality);
  }, [quality, renderer]);
  useEffect(() => {
    renderer.current?.setInputBlocked(inputBlocked);
  }, [inputBlocked, renderer]);
  useEffect(() => {
    renderer.current?.setChatBubbles(chatBubbles ?? []);
  }, [chatBubbles, renderer]);
  useEffect(() => {
    renderer.current?.update(snapshot);
  }, [snapshot, renderer]);
  useEffect(() => {
    renderer.current?.setSelectedGuest(selectedGuestId);
  }, [selectedGuestId, renderer]);
  return <div className={styles.canvas} ref={hostRef} />;
}
