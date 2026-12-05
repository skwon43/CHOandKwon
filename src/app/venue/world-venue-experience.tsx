"use client";

import dynamic from "next/dynamic";
import { useCallback, useEffect, useRef, useState, useSyncExternalStore } from "react";
import { defaultLocale } from "../../i18n/messages";
import { venueMessages } from "../../i18n/venue-messages";
import type { WorldRenderResolution } from "../../venue/preview-scene";
import { useWorldChat } from "../../venue/use-world-chat";
import { useWorldPresence } from "../../venue/use-world-presence";
import { WORLD_ART_03_MANIFEST, type WorldArtManifestUrl } from "../../venue/world-art-release";
import type { WorldSeatCommand, WorldSeatRejection } from "../../venue/world-contract";
import type { WorldQuality } from "../../venue/world-render-quality";
import { activeSeatPrompt, type WorldSeatPrompt } from "../../venue/world-seat-render";
import { useShowcasePlayer } from "../playback/showcase-player";
import WorldSeatControl from "./world-seat-control";
import styles from "./world-venue.module.css";
import type { WorldRendererRef } from "./world-venue-canvas";
import WorldVenueHud from "./world-venue-hud";

const Canvas = dynamic(() => import("./world-venue-canvas"), { ssr: false });
const copy = venueMessages[defaultLocale];
const motionQuery = "(prefers-reduced-motion: reduce)";
const bubblePreferenceKey = "world-venue-chat-bubbles";
const stagePreferenceKey = "world-venue-reduced-stage-motion";

function subscribeToMotion(notify: () => void) {
  const media = window.matchMedia(motionQuery);
  media.addEventListener("change", notify);
  return () => media.removeEventListener("change", notify);
}

export default function WorldVenueExperience({
  assetManifest,
  diagnosticsAllowed,
}: {
  assetManifest: WorldArtManifestUrl;
  diagnosticsAllowed: boolean;
}) {
  const {
    snapshot,
    connection,
    activeConnectionId,
    publishPose,
    publishConsent,
    publishGesture,
    publishSeat,
    seatPending,
  } = useWorldPresence();
  const chat = useWorldChat(activeConnectionId, snapshot?.selfId);
  const { player, setVenueDockTarget } = useShowcasePlayer();
  const shell = useRef<HTMLElement>(null);
  const dockTarget = useRef<HTMLDivElement | null>(null);
  const renderer: WorldRendererRef = useRef(null);
  const seatFeedbackTimer = useRef<number | undefined>(undefined);
  const reducedMotion = useSyncExternalStore(
    subscribeToMotion,
    () => window.matchMedia(motionQuery).matches,
    () => true,
  );
  const [preference, setPreference] = useState<"3d" | "lite" | null>(null);
  const [unavailable, setUnavailable] = useState(false);
  const [ready, setReady] = useState(false);
  const [quality, setQuality] = useState<WorldQuality>("auto");
  const [renderResolution, setRenderResolution] =
    useState<WorldRenderResolution | null>(null);
  const [panelOpen, setPanelOpen] = useState(false);
  const [chatFocused, setChatFocused] = useState(false);
  const [seatPrompt, setSeatPrompt] = useState<WorldSeatPrompt | null>(null);
  const [seatFeedback, setSeatFeedback] = useState<WorldSeatRejection>();
  const [showBubbles, setShowBubbles] = useState(true);
  const [requestedStageReduction, setStageReduction] = useState(false);
  const [fullscreen, setFullscreen] = useState(false);
  const [fullscreenSupported, setFullscreenSupported] = useState(false);
  const [fullscreenFailed, setFullscreenFailed] = useState(false);
  const lite = unavailable || (preference ? preference === "lite" : reducedMotion);
  const reducedStageMotion = requestedStageReduction || reducedMotion;
  const readyForPlay = ready && connection === "connected";
  const localSeat = snapshot?.guests.find(({ id }) => id === snapshot.selfId)?.seat;
  const currentSeatPrompt = localSeat
    ? activeSeatPrompt(localSeat)
    : lite
      ? null
      : seatPrompt;
  const onUnavailable = useCallback(() => setUnavailable(true), []);
  const onReady = useCallback(() => setReady(true), []);
  const requestSeat = useCallback(
    (command: WorldSeatCommand) => {
      window.clearTimeout(seatFeedbackTimer.current);
      setSeatFeedback(undefined);
      publishSeat(command);
    },
    [publishSeat],
  );
  const exitChatInput = useCallback(
    () => shell.current?.focus({ preventScroll: true }),
    [],
  );

  useEffect(() => {
    try {
      setShowBubbles(localStorage.getItem(bubblePreferenceKey) !== "off");
      setStageReduction(localStorage.getItem(stagePreferenceKey) === "on");
    } catch {
      // The in-memory preference still works if storage access is denied.
    }
  }, []);

  const seatRejection = snapshot?.seatRejection;
  useEffect(() => {
    if (!seatRejection) return;
    setSeatFeedback(seatRejection);
    window.clearTimeout(seatFeedbackTimer.current);
    seatFeedbackTimer.current = window.setTimeout(
      () => setSeatFeedback(undefined),
      2200,
    );
  }, [seatRejection]);
  useEffect(() => () => window.clearTimeout(seatFeedbackTimer.current), []);

  function toggleBubbles(enabled: boolean) {
    setShowBubbles(enabled);
    try {
      localStorage.setItem(bubblePreferenceKey, enabled ? "on" : "off");
    } catch {
      // Keep the current setting for this visit.
    }
  }

  function toggleStageReduction(enabled: boolean) {
    setStageReduction(enabled);
    try {
      localStorage.setItem(stagePreferenceKey, enabled ? "on" : "off");
    } catch {
      // Keep the current setting for this visit.
    }
  }

  const placePlayer = useCallback(
    (node: HTMLDivElement | null) => {
      dockTarget.current = node;
      setVenueDockTarget(node);
    },
    [setVenueDockTarget],
  );

  useEffect(() => {
    const element = shell.current;
    const target = dockTarget.current;
    if (!element || !target) return;
    const update = () => {
      element.style.setProperty("--showcase-dock-size", `${target.offsetHeight}px`);
    };
    const observer = new ResizeObserver(update);
    observer.observe(target);
    update();
    return () => observer.disconnect();
  }, []);

  useEffect(() => {
    const update = () => setFullscreen(document.fullscreenElement === shell.current);
    setFullscreenSupported(
      Boolean(document.fullscreenEnabled && shell.current?.requestFullscreen),
    );
    document.addEventListener("fullscreenchange", update);
    return () => document.removeEventListener("fullscreenchange", update);
  }, []);

  async function toggleFullscreen() {
    const element = shell.current;
    if (!element) return;
    setFullscreenFailed(false);
    try {
      if (document.fullscreenElement === element) await document.exitFullscreen();
      else await element.requestFullscreen();
    } catch {
      setFullscreenFailed(true);
    }
  }

  return (
    <main
      className={styles.shell}
      id="main-content"
      tabIndex={-1}
      ref={shell}
      data-world-preview="true"
      data-world-connection={connection}
    >
      <section
        className={styles.scene}
        aria-label={copy.view}
        data-venue-mode={lite ? "lite" : "3d"}
      >
        {lite ? (
          <div className={styles.emptyScene}>
            <p role="status">
              {unavailable ? copy.webglUnavailable : copy.lightweight}
            </p>
          </div>
        ) : (
          <>
            <Canvas
              assetManifest={assetManifest}
              snapshot={snapshot}
              renderer={renderer}
              quality={quality}
              reducedStageMotion={reducedStageMotion}
              getSharedClock={player.getSharedClock}
              diagnosticsAllowed={diagnosticsAllowed}
              inputBlocked={panelOpen || chatFocused}
              chatBubbles={showBubbles ? chat.bubbles : undefined}
              onUnavailable={onUnavailable}
              onReady={onReady}
              onRenderResolution={setRenderResolution}
              onPose={publishPose}
              onGesture={publishGesture}
              onSeatAction={requestSeat}
              onSeatPrompt={setSeatPrompt}
            />
            {!ready && (
              <p className={styles.loading} role="status">
                {copy.worldLoading}
              </p>
            )}
          </>
        )}
      </section>
      <WorldVenueHud
        snapshot={snapshot}
        connection={connection}
        lite={lite}
        unavailable={unavailable}
        readyForPlay={readyForPlay && !chatFocused && !localSeat}
        quality={quality}
        renderResolution={renderResolution}
        fullscreen={fullscreen}
        fullscreenSupported={fullscreenSupported}
        fullscreenFailed={fullscreenFailed}
        onToggleFullscreen={() => void toggleFullscreen()}
        onSetQuality={setQuality}
        stageMotion={
          assetManifest === WORLD_ART_03_MANIFEST
            ? {
                reduced: reducedStageMotion,
                systemReduced: reducedMotion,
                onChange: toggleStageReduction,
              }
            : undefined
        }
        onToggleLite={() => {
          setReady(false);
          setRenderResolution(null);
          setPreference(lite ? "3d" : "lite");
        }}
        onConsent={publishConsent}
        onNudge={(dx, dy) => renderer.current?.nudge(dx, dy)}
        onPanelChange={setPanelOpen}
        chat={chat}
        showBubbles={showBubbles}
        onToggleBubbles={toggleBubbles}
        onChatFocus={setChatFocused}
        onExitChatInput={exitChatInput}
      />
      {snapshot?.active && snapshot.seatsEnabled && !panelOpen && !chatFocused && (
        <WorldSeatControl
          prompt={currentSeatPrompt}
          rejection={seatFeedback}
          pending={seatPending || connection !== "connected"}
          keyboard={!lite}
          onInteract={() => {
            if (lite) requestSeat({ type: "stand" });
            else renderer.current?.interactSeat();
          }}
        />
      )}
      <div className={styles.player} ref={placePlayer} />
    </main>
  );
}
