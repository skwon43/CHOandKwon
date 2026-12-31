"use client";

import dynamic from "next/dynamic";
import {
  type MouseEvent,
  useCallback,
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
  useSyncExternalStore,
} from "react";
import { label } from "../../i18n/launch";
import { defaultLocale } from "../../i18n/messages";
import { venueMessages } from "../../i18n/venue-messages";
import { worldSocialMessages } from "../../i18n/world-social-messages";
import { worldUserMenuMessages } from "../../i18n/world-user-menu-messages";
import type { WorldRenderResolution } from "../../venue/preview-scene";
import { lookSpeed } from "../../venue/touch-motion";
import { useWorldChat } from "../../venue/use-world-chat";
import { useWorldPresence } from "../../venue/use-world-presence";
import { useWorldDirectMessages, useWorldSocial } from "../../venue/use-world-social";
import {
  WORLD_ART_03_MANIFEST,
  type WorldArtManifestUrl,
} from "../../venue/world-art-release";
import {
  WORLD_CHAT_CONNECTION_HEADER,
  type WorldChatMessage,
} from "../../venue/world-chat-contract";
import type {
  WorldGuest,
  WorldSeatCommand,
  WorldSeatRejection,
  WorldSnapshot,
} from "../../venue/world-contract";
import { createVenueFollows } from "../../venue/world-follow";
import type { WorldReportInput } from "../../venue/world-moderation-contract";
import type { WorldQuality } from "../../venue/world-render-quality";
import { activeSeatPrompt, type WorldSeatPrompt } from "../../venue/world-seat-render";
import type {
  WorldSocialPerson,
  WorldSocialRelationAction,
} from "../../venue/world-social-contract";
import { stageProgram } from "../../venue/world-stage-program";
import { defaultFx } from "../../venue/world-stage-sounds";
import { useShowcasePlayer } from "../playback/showcase-player";
import WorldFloatingWindow from "./world-floating-window";
import WorldMusicProfile from "./world-music-profile";
import WorldSeatControl from "./world-seat-control";
import {
  type SocialConfirmation,
  type SocialPeer,
  type SocialProfileActions,
  WorldFriendsWindow,
  WorldMessagesWindow,
  WorldSocialConfirmation,
} from "./world-social-windows";
import WorldUserMenu from "./world-user-menu";
import styles from "./world-venue.module.css";
import type { WorldRendererRef } from "./world-venue-canvas";
import WorldVenueHud, { type WorldSocialPanel } from "./world-venue-hud";

const Canvas = dynamic(() => import("./world-venue-canvas"), { ssr: false });
const copy = venueMessages[defaultLocale];
const profileTitle = worldUserMenuMessages[defaultLocale].profileTitle;
const socialCopy = worldSocialMessages[defaultLocale];
const emptyPeople: SocialPeer[] = [];
const selectionPresenceGraceMs = 1200;

function socialPeer({ publicId, ...person }: WorldSocialPerson): SocialPeer {
  return { id: publicId, ...person };
}
const motionQuery = "(prefers-reduced-motion: reduce)";
const bubblePreferenceKey = "world-venue-chat-bubbles";

import { type CameraMode, distanceGain } from "../../venue/world-show";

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
    changeStyle,
    publishProgram,
    directShow,
    publishPose,
    publishConsent,
    publishGesture,
    requestEncore,
    publishCheer,
    publishSeat,
    seatPending,
  } = useWorldPresence(assetManifest);
  const {
    player,
    currentPerformance,
    setVenueDockTarget,
    live,
    setVenueGain,
    masterVolume,
    masterMuted,
  } = useShowcasePlayer();
  const shell = useRef<HTMLElement>(null);
  const dockTarget = useRef<HTMLDivElement | null>(null);
  const renderer: WorldRendererRef = useRef(null);
  const seatFeedbackTimer = useRef<number | undefined>(undefined);
  const latestSnapshot = useRef<WorldSnapshot | null>(null);
  const reducedMotion = useSyncExternalStore(
    subscribeToMotion,
    () => window.matchMedia(motionQuery).matches,
    () => true,
  );
  // Consider device hints only on entry. Do not switch modes mid-show.
  const [constrained] = useState(() => {
    if (typeof navigator === "undefined") return false;
    const device = navigator as Navigator & {
      deviceMemory?: number;
      connection?: { saveData?: boolean; effectiveType?: string };
    };
    return (
      !!device.connection?.saveData ||
      ["slow-2g", "2g"].includes(device.connection?.effectiveType ?? "") ||
      (device.maxTouchPoints > 0 && (device.deviceMemory ?? Infinity) <= 2)
    );
  });
  const [preference, setPreference] = useState<"3d" | "lite" | null>(null);
  const [unavailable, setUnavailable] = useState(false);
  const [ready, setReady] = useState(false);
  const [quality, setQuality] = useState<WorldQuality>("auto");
  const [resumeAutoScale, setResumeAutoScale] =
    useState<WorldRenderResolution["scale"]>();
  const [renderResolution, setRenderResolution] =
    useState<WorldRenderResolution | null>(null);
  const [clean, setClean] = useState(false);
  useEffect(() => {
    if (!clean) return;
    const exit = (e: KeyboardEvent) => {
      if (e.key === "Escape" || e.key.toLowerCase() === "h") {
        e.stopPropagation();
        setClean(false);
      }
      if (e.key === "Enter" || e.key === "/") e.stopPropagation();
    };
    window.addEventListener("keydown", exit, true);
    return () => window.removeEventListener("keydown", exit, true);
  }, [clean]);
  const [speed, changeSpeed] = useState(1);
  useEffect(() => {
    try {
      changeSpeed(lookSpeed(Number(localStorage.getItem("first-stage:look-speed"))));
    } catch {
      /* optional */
    }
  }, []);
  const [manualCamera, setManualCamera] = useState<CameraMode>("follow");
  const [clipCamera, setClipCamera] = useState<CameraMode | null>(null);
  const [film, setFilm] = useState<"idle" | "busy" | "error">("idle");
  const [seconds, setSeconds] = useState<15 | 30>(15);
  const cameraMode = clipCamera ?? manualCamera;

  // The panel can unmount during capture. Keep the recording and temporary shot in the room.
  function recordClip(vertical: boolean) {
    if (film === "busy") return;
    const finish = (state: "idle" | "error") => {
      setClipCamera(null);
      setFilm(state);
    };
    const started = renderer.current?.clip(
      vertical,
      () => finish("error"),
      vertical ? seconds : 12,
      () => finish("idle"),
    );
    if (!started) return finish("error");
    setClipCamera(vertical ? "portrait" : "cinema");
    setFilm("busy");
  }
  const [effectLevel, setEffectLevel] = useState(defaultFx);
  useEffect(() => {
    try {
      const value = localStorage.getItem("first-stage:stage-fx");
      if (value !== null && /^\d{1,3}$/.test(value) && Number(value) <= 100)
        setEffectLevel(Number(value));
    } catch {
      /* Session-only controls when local storage is unavailable. */
    }
  }, []);
  const [distanceSound, setDistanceSound] = useState(false);
  const [panelOpen, setPanelOpen] = useState(false);
  const [chatFocused, setChatFocused] = useState(false);
  const [seatPrompt, setSeatPrompt] = useState<WorldSeatPrompt | null>(null);
  const [seatFeedback, setSeatFeedback] = useState<WorldSeatRejection>();
  const [showBubbles, setShowBubbles] = useState(true);
  const [requestedStageReduction, setStageReduction] = useState(false);
  const [fullscreen, setFullscreen] = useState(false);
  const [fullscreenSupported, setFullscreenSupported] = useState(false);
  const [fullscreenFailed, setFullscreenFailed] = useState(false);
  const [selection, setSelection] = useState<{
    guest: Pick<WorldGuest, "id" | "displayName" | "role">;
    anchor: { x: number; y: number };
  } | null>(null);
  const selectionTrigger = useRef<HTMLElement | null>(null);
  const profileTrigger = useRef<HTMLElement | null>(null);
  const [profile, setProfile] = useState<{
    guest: Pick<WorldGuest, "id" | "displayName"> & { role?: WorldGuest["role"] };
    viewerId: string;
    activation: number;
  } | null>(null);
  const [socialPanel, setSocialPanel] = useState<WorldSocialPanel | null>(null);
  const [socialActivation, setSocialActivation] = useState(0);
  const [messagePeer, setMessagePeer] = useState<SocialPeer | null>(null);
  const [messageMinimized, setMessageMinimized] = useState(false);
  const [confirmation, setConfirmation] = useState<SocialConfirmation | null>(null);
  const [confirming, setConfirming] = useState(false);
  const [confirmError, setConfirmError] = useState("");
  const [reportReceived, setReportReceived] = useState(false);
  const socialTrigger = useRef<HTMLElement | null>(null);
  const confirmationTrigger = useRef<HTMLElement | null>(null);
  const liveSelectedGuest =
    connection === "connected" && selection && selection.guest.id !== snapshot?.selfId
      ? snapshot?.guests.find((guest) => guest.id === selection.guest.id)
      : undefined;
  const selectedGuest =
    connection === "replaced" || selection?.guest.id === snapshot?.selfId
      ? undefined
      : (liveSelectedGuest ?? selection?.guest);
  const liveProfileGuest =
    connection === "connected" && profile
      ? snapshot?.guests.find((guest) => guest.id === profile.guest.id)
      : undefined;
  const profilePresence = liveProfileGuest
    ? "online"
    : connection === "connected" && snapshot
      ? "offline"
      : "unknown";
  const selfId = snapshot?.selfId;
  const relatedPeer = selectedGuest?.id ?? profile?.guest.id;
  const social = useWorldSocial(selfId, socialPanel !== null, relatedPeer);
  const chat = useWorldChat(activeConnectionId, selfId, social.summary?.visibilityKey);
  const friends = social.people?.friends.map(socialPeer) ?? emptyPeople;
  const canMessage = Boolean(
    messagePeer && friends.some(({ id }) => id === messagePeer.id),
  );
  const direct = useWorldDirectMessages(
    selfId,
    socialPanel === "messages" ? messagePeer?.id : undefined,
    messageMinimized,
    canMessage,
    social.refresh,
  );
  const lite =
    !!snapshot?.full ||
    unavailable ||
    (preference ? preference === "lite" : reducedMotion || constrained);
  const reducedStageMotion = requestedStageReduction || reducedMotion;
  const listener = snapshot?.active
    ? snapshot.guests.find((g) => g.id === snapshot.selfId)
    : undefined;
  const gain =
    distanceSound && !lite && listener ? distanceGain(listener.x, -listener.y) : 1;
  useEffect(() => {
    setVenueGain(gain);
  }, [gain, setVenueGain]);
  useEffect(() => () => setVenueGain(1), [setVenueGain]);
  useEffect(() => {
    if (ready && !lite) renderer.current?.lookSpeed(speed);
  }, [ready, lite, speed]);
  useEffect(() => {
    if (ready && !lite) renderer.current?.changeCamera(cameraMode);
  }, [cameraMode, ready, lite]);
  useEffect(() => {
    if (live.lastReaction) renderer.current?.cheer(live.lastReaction.reaction);
    if (live.lastReaction?.localPerformance)
      publishCheer(live.lastReaction.localPerformance);
  }, [live.lastReaction, publishCheer]);
  const loadingAudio =
    player.listening &&
    (player.playback === "joining" || player.playback === "buffering");
  useEffect(() => {
    if (ready && !lite)
      renderer.current?.vocal(
        (live.microphone === "live" && !live.inputInterrupted) || live.voice === "live",
        live.voicePriority,
        loadingAudio,
      );
  }, [
    ready,
    lite,
    loadingAudio,
    live.microphone,
    live.voice,
    live.inputInterrupted,
    live.voicePriority,
  ]);
  const [follows] = useState(createVenueFollows);
  const program = stageProgram(
    player.connection === "connected",
    player.track?.id,
    player.schedule,
  );
  const nextArtist = program.next?.artistName;
  const headliner = program.live;
  const fxVolume = masterMuted ? 0 : (masterVolume * effectLevel) / 100;
  const playingFx = player.listening && player.playback === "playing" && !!headliner;
  useEffect(() => {
    if (ready && !lite) renderer.current?.configureSounds(fxVolume, playingFx);
  }, [ready, lite, fxVolume, playingFx]);
  useEffect(() => {
    if (ready && !lite)
      renderer.current?.billing(
        headliner?.id ?? "",
        headliner?.artistName ?? "",
        headliner?.title ?? "",
        nextArtist ? `UP NEXT  /  ${nextArtist}` : "",
      );
  }, [ready, lite, headliner, nextArtist]);
  const artwork =
    currentPerformance?.coverUrl ?? currentPerformance?.artistAvatarUrl ?? "";
  useEffect(() => {
    if (ready && !lite) renderer.current?.artwork(artwork);
  }, [ready, lite, artwork]);
  useEffect(() => {
    if (ready && !lite) renderer.current?.spatial(distanceSound);
  }, [ready, lite, distanceSound]);
  const inputBlocked = panelOpen || chatFocused || confirmation !== null;
  const readyForPlay = ready && connection === "connected";
  const localSeat = snapshot?.guests.find(({ id }) => id === snapshot.selfId)?.seat;
  const currentSeatPrompt = localSeat
    ? activeSeatPrompt(localSeat)
    : lite
      ? null
      : seatPrompt;
  const retriedGpu = useRef(false);
  const retryTimer = useRef<number | undefined>(undefined);
  useEffect(() => () => window.clearTimeout(retryTimer.current), []);
  const onUnavailable = useCallback((lost = false) => {
    setReady(false);
    setRenderResolution(null);
    setClean(false);
    setUnavailable(true);
    if (!lost || retriedGpu.current) return;
    retriedGpu.current = true;
    setQuality("low");
    retryTimer.current = window.setTimeout(() => setUnavailable(false), 1800);
  }, []);
  useEffect(() => {
    if (snapshot?.full) setReady(false);
  }, [snapshot?.full]);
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
  const restoreFocus = useCallback((trigger: HTMLElement | null) => {
    (trigger?.isConnected && trigger.getClientRects().length
      ? trigger
      : shell.current
    )?.focus({ preventScroll: true });
  }, []);
  useLayoutEffect(() => {
    latestSnapshot.current = snapshot;
  }, [snapshot]);
  const selectGuest = useCallback(
    (guestId: string, anchor: { x: number; y: number }, trigger?: HTMLElement) => {
      const current = latestSnapshot.current;
      const guest = current?.guests.find(
        ({ id }) => id === guestId && id !== current.selfId,
      );
      if (!guest) return;
      selectionTrigger.current =
        trigger ??
        (document.activeElement instanceof HTMLElement ? document.activeElement : null);
      setSocialPanel(null);
      const { id, displayName, role } = guest;
      setSelection({ guest: { id, displayName, role }, anchor });
    },
    [],
  );
  const closeSelection = useCallback(
    (returnFocus: boolean) => {
      setSelection(null);
      const trigger = selectionTrigger.current;
      selectionTrigger.current = null;
      if (returnFocus) restoreFocus(trigger);
    },
    [restoreFocus],
  );
  const closeProfile = useCallback(() => {
    setProfile(null);
    restoreFocus(profileTrigger.current);
    profileTrigger.current = null;
  }, [restoreFocus]);

  function openProfile() {
    if (!selectedGuest || !snapshot?.selfId) return;
    const { id, displayName, role } = selectedGuest;
    const viewerId = snapshot.selfId;
    profileTrigger.current = selectionTrigger.current;
    setProfile((previous) => ({
      guest: { id, displayName, role },
      viewerId,
      activation: (previous?.activation ?? 0) + 1,
    }));
    closeSelection(false);
  }

  function closeSocial(returnFocus = true) {
    setSocialPanel(null);
    setMessageMinimized(false);
    if (returnFocus) restoreFocus(socialTrigger.current);
    socialTrigger.current = null;
  }

  function openSocial(next: WorldSocialPanel, trigger?: HTMLElement | null) {
    if (trigger) socialTrigger.current = trigger;
    setProfile(null);
    closeSelection(false);
    setSocialPanel(next);
    setSocialActivation((current) => current + 1);
    setMessageMinimized(false);
  }

  function toggleSocial(next: WorldSocialPanel, trigger: HTMLButtonElement) {
    if (socialPanel === next && !(next === "messages" && messageMinimized))
      closeSocial();
    else openSocial(next, trigger);
  }

  function openConversation(peer: SocialPeer, trigger?: HTMLElement | null) {
    setMessagePeer(peer);
    openSocial("messages", trigger);
  }

  function openFriendProfile(peer: SocialPeer) {
    if (!selfId) return;
    profileTrigger.current = socialTrigger.current;
    closeSocial(false);
    const live = snapshot?.guests.find(({ id }) => id === peer.id);
    setProfile((current) => ({
      guest: { id: peer.id, displayName: peer.displayName, role: live?.role },
      viewerId: selfId,
      activation: (current?.activation ?? 0) + 1,
    }));
  }

  function startConfirmation(action: SocialConfirmation, trigger?: HTMLElement | null) {
    const focused = document.activeElement;
    confirmationTrigger.current =
      trigger ?? (focused instanceof HTMLElement ? focused : null);
    closeSelection(false);
    setConfirmError("");
    setReportReceived(false);
    setConfirmation(action);
  }

  function closeConfirmation() {
    const trigger = confirmationTrigger.current;
    confirmationTrigger.current = null;
    setConfirmation(null);
    window.requestAnimationFrame(() => restoreFocus(trigger));
  }

  async function changeRelationship(
    action: WorldSocialRelationAction,
    peer: SocialPeer,
  ) {
    return social.mutate({ action, peerId: peer.id });
  }

  function profileActions(
    peer: SocialPeer,
    fromQuickMenu = false,
  ): SocialProfileActions {
    const trigger = fromQuickMenu ? selectionTrigger.current : undefined;
    return {
      relationship: peer.id === relatedPeer ? social.relation : undefined,
      pending: social.pending,
      error:
        social.mutationFailed || (peer.id === relatedPeer && social.relationFailed),
      onRequest: () => void changeRelationship("request", peer),
      onAccept: () => void changeRelationship("accept", peer),
      onCancel: () => void changeRelationship("cancel", peer),
      onDecline: () => void changeRelationship("decline", peer),
      onMessage: () => openConversation(peer, trigger ?? profileTrigger.current),
      onBlock: () => startConfirmation({ kind: "block", peer }, trigger),
      onReport: () => startConfirmation({ kind: "report", peer }, trigger),
    };
  }

  function reportChatMessage(message: WorldChatMessage, trigger: HTMLButtonElement) {
    startConfirmation(
      {
        kind: "report",
        peer: { id: message.senderId, displayName: message.displayName },
        evidence: { kind: "world-chat", id: message.id },
      },
      trigger,
    );
  }

  async function submitBlock(peer: SocialPeer) {
    if (confirming) return;
    setConfirming(true);
    setConfirmError("");
    try {
      if (!(await changeRelationship("block", peer))) {
        setConfirmError(socialCopy.actionError);
        return;
      }
      if (messagePeer?.id === peer.id) setMessagePeer(null);
      closeConfirmation();
    } finally {
      setConfirming(false);
    }
  }

  async function submitReport(input: WorldReportInput) {
    if (confirming) return;
    setConfirming(true);
    setConfirmError("");
    try {
      const headers = new Headers({ "Content-Type": "application/json" });
      if (activeConnectionId)
        headers.set(WORLD_CHAT_CONNECTION_HEADER, activeConnectionId);
      const response = await fetch("/api/venue/world/reports", {
        method: "POST",
        headers,
        body: JSON.stringify(input),
        signal: AbortSignal.timeout(10000),
      });
      if (response.status === 429) {
        const seconds = Number(response.headers.get("retry-after"));
        setConfirmError(
          seconds > 0 && Number.isSafeInteger(seconds)
            ? socialCopy.reportLimited.replace("{seconds}", String(seconds))
            : socialCopy.actionError,
        );
        return;
      }
      if (response.status === 403 || response.status === 409) {
        setConfirmError(socialCopy.reportUnavailable);
        return;
      }
      if (response.status !== 201) throw new Error("Report rejected");
      const receipt = await response.json();
      if (receipt.status !== "received" || receipt.id !== input.clientId)
        throw new Error("Unconfirmed report");
      closeConfirmation();
      setReportReceived(true);
    } catch {
      setConfirmError(socialCopy.reportRetry);
    } finally {
      setConfirming(false);
    }
  }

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
    if (!reportReceived) return;
    const timer = window.setTimeout(() => setReportReceived(false), 4000);
    return () => window.clearTimeout(timer);
  }, [reportReceived]);

  useEffect(() => {
    if (!selection) return;
    if (!selectedGuest) {
      closeSelection(false);
      return;
    }
    if (connection !== "connected" || liveSelectedGuest) return;
    // Leave the selected identity available while presence catches up to the room.
    const timeout = window.setTimeout(
      () => closeSelection(false),
      selectionPresenceGraceMs,
    );
    return () => window.clearTimeout(timeout);
  }, [selection, selectedGuest, liveSelectedGuest, connection, closeSelection]);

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
      data-clean={clean && !lite}
      data-motion-reduced={reducedStageMotion}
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
              {snapshot?.full ? (
                <span data-testid="venue-full">
                  {label(
                    "The floor is full. Retrying every 5 seconds.",
                    "공연장이 만석입니다. 5초마다 입장을 다시 시도합니다.",
                    "満員です。5秒ごとに再試行します。",
                  )}{" "}
                  <a href="/listen">
                    {label("Listen now", "청취 페이지로 이동", "音声で参加")}
                  </a>
                </span>
              ) : unavailable ? (
                copy.webglUnavailable
              ) : (
                copy.lightweight
              )}
            </p>
          </div>
        ) : (
          <>
            {/* Let the room handshake and first HUD paint precede WebGL startup.
                A full room never needs to load the 3D scene. */}
            {snapshot && (
              <Canvas
                assetManifest={assetManifest}
                snapshot={snapshot}
                renderer={renderer}
                quality={quality}
                resumeAutoScale={resumeAutoScale}
                reducedStageMotion={reducedStageMotion}
                musicElement={player.audioRef}
                getSharedClock={player.getSharedClock}
                diagnosticsAllowed={diagnosticsAllowed}
                inputBlocked={inputBlocked}
                chatBubbles={!clean && showBubbles ? chat.bubbles : undefined}
                selectedGuestId={liveSelectedGuest?.id ?? liveProfileGuest?.id ?? null}
                onSelectGuest={selectGuest}
                onUnavailable={onUnavailable}
                onReady={onReady}
                onRenderResolution={setRenderResolution}
                onPose={publishPose}
                onGesture={publishGesture}
                onSeatAction={requestSeat}
                onSeatPrompt={setSeatPrompt}
              />
            )}
            {!ready && (
              <div className={styles.loading}>
                <strong role="status">{copy.worldLoading}</strong>
                <p>
                  {connection === "connected"
                    ? label("Room connected", "공연장 연결됨", "入場済み")
                    : label("Connecting", "연결 중", "接続中")}{" "}
                  · {snapshot?.guests.length ?? "—"}
                </p>
                {currentPerformance && (
                  <p>
                    {currentPerformance.artistName} · {currentPerformance.title}
                    <br />
                    {player.listening
                      ? label("Audio enabled", "청취 활성화", "音声オン")
                      : label(
                          "Press play below while the stage loads.",
                          "무대가 준비되는 동안 아래 재생 버튼으로 들을 수 있어요.",
                          "ステージの準備中も下の再生ボタンで聴けます。",
                        )}
                  </p>
                )}
                <button type="button" onClick={() => setPreference("lite")}>
                  {label("Use lightweight mode", "경량 모드로 입장", "軽量モードへ")}
                </button>
              </div>
            )}
          </>
        )}
      </section>
      {clean && !lite && (
        <div className={styles.restore}>
          {live.microphone === "live" && (
            <button type="button" data-testid="focus-cut" onClick={live.stopMicrophone}>
              ■ {label("Stop microphone", "마이크 중단", "マイク停止")}
            </button>
          )}
          <button
            type="button"
            data-testid="restore-hud"
            onClick={() => setClean(false)}
          >
            {label("Show controls", "메뉴 보기", "メニュー表示")} · Esc
          </button>
        </div>
      )}
      <WorldVenueHud
        follows={follows}
        program={program}
        reducedEffects={reducedStageMotion}
        controls={{
          lookSpeed: speed,
          setLookSpeed: (v) => {
            const next = lookSpeed(v);
            changeSpeed(next);
            try {
              localStorage.setItem("first-stage:look-speed", String(next));
            } catch {
              /* optional */
            }
          },
          cameraMode,
          hide: () => {
            setClean(true);
            shell.current?.focus();
          },
          photo: () => renderer.current?.photo(),
          film,
          seconds,
          duration: setSeconds,
          clip: recordClip,
          dance: (index) => renderer.current?.chooseDance(index),
          setCameraMode: (mode) => {
            setClipCamera(null);
            setManualCamera(mode);
          },
          distanceSound,
          setDistanceSound,
          effectLevel,
          muted: masterMuted,
          setEffectLevel: (value) => {
            setEffectLevel(value);
            try {
              localStorage.setItem("first-stage:stage-fx", String(value));
            } catch {
              /* keep in memory */
            }
          },
          previewSound: (kind) => renderer.current?.previewSound(kind),
          changeStyle,
          publishProgram,
          directShow,
          metrics: () => renderer.current?.metrics(),
        }}
        snapshot={snapshot}
        connection={connection}
        lite={lite}
        unavailable={unavailable}
        sceneReady={ready}
        readyForPlay={readyForPlay && !inputBlocked && !localSeat}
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
          // Capture only when the canvas unmounts. Per-frame changes must never remount it.
          if (!lite)
            setResumeAutoScale(
              quality === "auto" ? renderResolution?.scale : undefined,
            );
          setReady(false);
          setRenderResolution(null);
          setSeatPrompt(null);
          window.clearTimeout(retryTimer.current);
          if (unavailable) {
            setUnavailable(false);
            setQuality("low");
          }
          setPreference(lite ? "3d" : "lite");
        }}
        onEncore={requestEncore}
        onConsent={publishConsent}
        onNudge={(dx, dy) => renderer.current?.nudge(dx, dy)}
        onPanelChange={setPanelOpen}
        chat={chat}
        showBubbles={showBubbles}
        onToggleBubbles={toggleBubbles}
        onChatFocus={setChatFocused}
        onExitChatInput={exitChatInput}
        userMenuOpen={Boolean(selectedGuest || confirmation)}
        onDismissUserMenu={() => closeSelection(false)}
        onSelectGuest={selectFromControl}
        socialPanel={socialPanel}
        incomingCount={social.summary?.incomingCount ?? 0}
        messageCount={social.summary?.unreadCount ?? 0}
        onToggleSocial={toggleSocial}
        onCloseSocial={() => closeSocial(false)}
        onReportMessage={reportChatMessage}
      />
      {snapshot?.active && snapshot.seatsEnabled && !inputBlocked && (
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
      <div className={styles.player} ref={placePlayer} data-world-user-menu-avoid />
      {reportReceived && (
        <p className={styles.socialNotice} role="status">
          {socialCopy.reportReceived}
        </p>
      )}
      {selfId && socialPanel === "friends" && (
        <WorldFriendsWindow
          storageKey={`world-friends-position:${selfId}`}
          activation={socialActivation}
          onClose={closeSocial}
          status={
            social.people
              ? social.status
              : social.status === "error"
                ? "error"
                : "loading"
          }
          pending={social.pending}
          error={social.mutationFailed}
          friends={friends}
          incoming={social.people?.incoming.map(socialPeer) ?? emptyPeople}
          outgoing={social.people?.outgoing.map(socialPeer) ?? emptyPeople}
          blocked={social.people?.blocked.map(socialPeer) ?? emptyPeople}
          shareVenue={social.people?.shareVenue ?? false}
          onRetry={social.refresh}
          onShareVenue={(enabled) =>
            void social.mutate({ action: "share-venue", enabled })
          }
          onAccept={(peer) => void changeRelationship("accept", peer)}
          onDecline={(peer) => void changeRelationship("decline", peer)}
          onCancel={(peer) => void changeRelationship("cancel", peer)}
          onRemove={(peer) => void changeRelationship("remove", peer)}
          onMessage={openConversation}
          onProfile={openFriendProfile}
          onUnblock={(peer) => void changeRelationship("unblock", peer)}
        />
      )}
      {selfId && socialPanel === "messages" && (
        <WorldMessagesWindow
          storageKey={`world-messages-position:${selfId}`}
          activation={socialActivation}
          onClose={closeSocial}
          onMinimizedChange={setMessageMinimized}
          threads={friends}
          activePeer={messagePeer}
          selfId={selfId}
          messages={direct.messages}
          status={
            social.people
              ? direct.status
              : social.status === "error"
                ? "error"
                : "loading"
          }
          hasOlder={direct.hasOlder}
          loadingOlder={direct.loadingOlder}
          canSend={canMessage}
          onSelectPeer={setMessagePeer}
          onLoadOlder={direct.loadOlder}
          onSend={direct.send}
          onReport={(message) => {
            if (messagePeer)
              startConfirmation({
                kind: "report",
                peer: messagePeer,
                evidence: { kind: "direct-message", id: message.id },
              });
          }}
          onRetry={() => {
            social.refresh();
            direct.retry();
          }}
        />
      )}
      {confirmation && (
        <WorldSocialConfirmation
          action={confirmation}
          pending={confirming}
          error={confirmError}
          onClose={closeConfirmation}
          onBlock={(peer) => void submitBlock(peer)}
          onReport={(input) => void submitReport(input)}
        />
      )}
      {profile && (
        <WorldFloatingWindow
          title={profileTitle}
          storageKey={`world-music-profile-position:${profile.viewerId}`}
          activation={profile.activation}
          onClose={closeProfile}
        >
          <WorldMusicProfile
            follows={follows}
            viewerId={profile.viewerId}
            guest={liveProfileGuest ?? profile.guest}
            presence={profilePresence}
            social={profileActions(profile.guest)}
          />
        </WorldFloatingWindow>
      )}
      {selection && selectedGuest && (
        <WorldUserMenu
          key={`${selectedGuest.id}:${selection.anchor.x}:${selection.anchor.y}`}
          guest={selectedGuest}
          online={Boolean(liveSelectedGuest)}
          anchor={selection.anchor}
          onClose={closeSelection}
          onViewProfile={openProfile}
          social={profileActions(selectedGuest, true)}
        />
      )}
    </main>
  );
}
