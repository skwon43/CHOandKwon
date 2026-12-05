"use client";

import { type RefObject, useEffect, useRef } from "react";
import {
  createWorldVenueScene,
  type WorldAvatarChatBubble,
  type WorldRenderResolution,
} from "../../venue/preview-scene";
import type { WorldArtManifestUrl } from "../../venue/world-art-release";
import type { WorldPose, WorldSnapshot } from "../../venue/world-contract";
import type { WorldQuality } from "../../venue/world-render-quality";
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
  diagnosticsAllowed,
  inputBlocked,
  chatBubbles,
  onUnavailable,
  onReady,
  onRenderResolution,
  onPose,
  onGesture,
}: {
  assetManifest: WorldArtManifestUrl;
  snapshot: WorldSnapshot | null;
  renderer: WorldRendererRef;
  quality: WorldQuality;
  diagnosticsAllowed: boolean;
  inputBlocked: boolean;
  chatBubbles?: readonly WorldAvatarChatBubble[];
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
        assetManifest,
        onUnavailable,
        onReady,
        onRenderResolution,
        onPose,
        onGesture,
        chatBubbleClassName: bubbleStyles.bubble,
        chatLabelClassName: bubbleStyles.nameplate,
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
    assetManifest,
    renderer,
    diagnosticsAllowed,
    onUnavailable,
    onReady,
    onRenderResolution,
    onPose,
    onGesture,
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
  return <div className={styles.canvas} ref={hostRef} />;
}
