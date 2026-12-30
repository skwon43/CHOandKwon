"use client";

import { type RefObject, useEffect, useRef } from "react";
import type { ClockSample } from "../../audio/timeline";
import {
  createWorldVenueScene,
  type WorldAvatarChatBubble,
  type WorldRenderResolution,
} from "../../venue/preview-scene";
import type { WorldArtManifestUrl } from "../../venue/world-art-release";
import type {
  WorldPose,
  WorldSeatCommand,
  WorldSnapshot,
} from "../../venue/world-contract";
import type { WorldQuality } from "../../venue/world-render-quality";
import type { WorldSeatPrompt } from "../../venue/world-seat-render";
import styles from "./venue.module.css";
import bubbleStyles from "./world-venue-bubble.module.css";

export type WorldRendererRef = RefObject<ReturnType<
  typeof createWorldVenueScene
> | null>;

export default function WorldVenueCanvas({
  assetManifest,
  snapshot,
  renderer,
  quality,
  resumeAutoScale,
  reducedStageMotion,
  musicElement,
  getSharedClock,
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
  onSeatAction,
  onSeatPrompt,
}: {
  assetManifest: WorldArtManifestUrl;
  snapshot: WorldSnapshot | null;
  renderer: WorldRendererRef;
  quality: WorldQuality;
  resumeAutoScale?: WorldRenderResolution["scale"];
  reducedStageMotion: boolean;
  musicElement: RefObject<HTMLAudioElement | null>;
  getSharedClock: () => ClockSample | null;
  diagnosticsAllowed: boolean;
  inputBlocked: boolean;
  chatBubbles?: readonly WorldAvatarChatBubble[];
  selectedGuestId: string | null;
  onSelectGuest: (id: string, anchor: { x: number; y: number }) => void;
  onUnavailable: (lost?: boolean) => void;
  onReady: () => void;
  onRenderResolution: (resolution: WorldRenderResolution) => void;
  onPose: (pose: WorldPose) => void;
  onGesture: () => void;
  onSeatAction: (command: WorldSeatCommand) => void;
  onSeatPrompt: (prompt: WorldSeatPrompt | null) => void;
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
        assetManifest,
        resumeAutoScale,
        onUnavailable,
        onReady,
        onRenderResolution,
        onPose,
        onGesture,
        onSeatAction,
        onSeatPrompt,
        chatBubbleClassName: bubbleStyles.bubble,
        chatLabelClassName: bubbleStyles.nameplate,
        onSelectGuest,
        diagnostics,
        musicElement,
        getSharedClock,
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
    assetManifest,
    resumeAutoScale,
    renderer,
    diagnosticsAllowed,
    musicElement,
    getSharedClock,
    onUnavailable,
    onReady,
    onRenderResolution,
    onPose,
    onGesture,
    onSeatAction,
    onSeatPrompt,
    onSelectGuest,
  ]);
  useEffect(() => {
    renderer.current?.setQuality(quality);
  }, [quality, renderer]);
  useEffect(() => {
    renderer.current?.setStageMotionReduced(reducedStageMotion);
  }, [reducedStageMotion, renderer]);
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
