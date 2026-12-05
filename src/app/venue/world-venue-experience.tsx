"use client";

import dynamic from "next/dynamic";
import {
  type MouseEvent,
  useCallback,
  useEffect,
  useRef,
  useState,
  useSyncExternalStore,
} from "react";
import { defaultLocale } from "../../i18n/messages";
import { venueMessages } from "../../i18n/venue-messages";
import type { WorldRenderResolution } from "../../venue/preview-scene";
import { useWorldChat } from "../../venue/use-world-chat";
import { useWorldPresence } from "../../venue/use-world-presence";
import type { WorldQuality } from "../../venue/world-render-quality";
import { useShowcasePlayer } from "../playback/showcase-player";
import WorldUserMenu from "./world-user-menu";
import styles from "./world-venue.module.css";
import type { WorldRendererRef } from "./world-venue-canvas";
import WorldVenueHud from "./world-venue-hud";

const Canvas = dynamic(() => import("./world-venue-canvas"), { ssr: false });
const copy = venueMessages[defaultLocale];
const motionQuery = "(prefers-reduced-motion: reduce)";
const bubblePreferenceKey = "world-venue-chat-bubbles";

function subscribeToMotion(notify: () => void) {
  const media = window.matchMedia(motionQuery);
  media.addEventListener("change", notify);
  return () => media.removeEventListener("change", notify);
}

export default function WorldVenueExperience({
  diagnosticsAllowed,
}: {
  diagnosticsAllowed: boolean;
}) {
  const {
    snapshot,
    connection,
    activeConnectionId,
    publishPose,
    publishConsent,
    publishGesture,
  } = useWorldPresence();
  const chat = useWorldChat(activeConnectionId, snapshot?.selfId);
  const { setVenueDockTarget } = useShowcasePlayer();
  const shell = useRef<HTMLElement>(null);
  const dockTarget = useRef<HTMLDivElement | null>(null);
  const renderer: WorldRendererRef = useRef(null);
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
  const [showBubbles, setShowBubbles] = useState(true);
  const [fullscreen, setFullscreen] = useState(false);
  const [fullscreenSupported, setFullscreenSupported] = useState(false);
  const [fullscreenFailed, setFullscreenFailed] = useState(false);
  const [selection, setSelection] = useState<{
    guestId: string;
    anchor: { x: number; y: number };
  } | null>(null);
  const selectionTrigger = useRef<HTMLElement | null>(null);
  const selectedGuest =
    connection === "connected" && selection && selection.guestId !== snapshot?.selfId
      ? snapshot?.guests.find((guest) => guest.id === selection.guestId)
      : undefined;
  const lite = unavailable || (preference ? preference === "lite" : reducedMotion);
  const readyForPlay = ready && connection === "connected";
  const onUnavailable = useCallback(() => setUnavailable(true), []);
  const onReady = useCallback(() => setReady(true), []);
  const exitChatInput = useCallback(
    () => shell.current?.focus({ preventScroll: true }),
    [],
  );
  const selectGuest = useCallback(
    (guestId: string, anchor: { x: number; y: number }, trigger?: HTMLElement) => {
      selectionTrigger.current =
        trigger ??
        (document.activeElement instanceof HTMLElement ? document.activeElement : null);
      setSelection({ guestId, anchor });
    },
    [],
  );
  const closeSelection = useCallback((restoreFocus: boolean) => {
    setSelection(null);
    const trigger = selectionTrigger.current;
    selectionTrigger.current = null;
    if (restoreFocus) {
      (trigger?.isConnected && trigger.getClientRects().length
        ? trigger
        : shell.current
      )?.focus({ preventScroll: true });
    }
  }, []);

  function selectFromControl(guestId: string, event: MouseEvent<HTMLButtonElement>) {
    const trigger = event.currentTarget;
    const rect = trigger.getBoundingClientRect();
    const anchor =
      event.detail === 0
        ? { x: rect.left + rect.width / 2, y: rect.top + rect.height / 2 }
        : { x: event.clientX, y: event.clientY };
    selectGuest(guestId, anchor, trigger);
  }

  useEffect(() => {
    if (selection && !selectedGuest) closeSelection(false);
  }, [selection, selectedGuest, closeSelection]);

  useEffect(() => {
    try {
      setShowBubbles(localStorage.getItem(bubblePreferenceKey) !== "off");
    } catch {
      // The in-memory preference still works if storage access is denied.
    }
  }, []);

  function toggleBubbles(enabled: boolean) {
    setShowBubbles(enabled);
    try {
      localStorage.setItem(bubblePreferenceKey, enabled ? "on" : "off");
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
              snapshot={snapshot}
              renderer={renderer}
              quality={quality}
              diagnosticsAllowed={diagnosticsAllowed}
              inputBlocked={panelOpen || chatFocused}
              chatBubbles={showBubbles ? chat.bubbles : undefined}
              selectedGuestId={selectedGuest?.id ?? null}
              onSelectGuest={selectGuest}
              onUnavailable={onUnavailable}
              onReady={onReady}
              onRenderResolution={setRenderResolution}
              onPose={publishPose}
              onGesture={publishGesture}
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
        readyForPlay={readyForPlay && !chatFocused}
        quality={quality}
        renderResolution={renderResolution}
        fullscreen={fullscreen}
        fullscreenSupported={fullscreenSupported}
        fullscreenFailed={fullscreenFailed}
        onToggleFullscreen={() => void toggleFullscreen()}
        onSetQuality={setQuality}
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
        userMenuOpen={Boolean(selectedGuest)}
        onSelectGuest={selectFromControl}
      />
      <div className={styles.player} ref={placePlayer} data-world-user-menu-avoid />
      {selection && selectedGuest && (
        <WorldUserMenu
          key={`${selectedGuest.id}:${selection.anchor.x}:${selection.anchor.y}`}
          guest={selectedGuest}
          anchor={selection.anchor}
          onClose={closeSelection}
        />
      )}
    </main>
  );
}
