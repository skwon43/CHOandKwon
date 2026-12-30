"use client";

import Link from "next/link";
import {
  type ReactNode,
  useCallback,
  useEffect,
  useId,
  useRef,
  useState,
  useSyncExternalStore,
} from "react";
import { label } from "../../i18n/launch";
import { defaultLocale } from "../../i18n/messages";
import { showcaseMessages } from "../../i18n/showcase-messages";
import { venueMessages } from "../../i18n/venue-messages";
import { worldChatMessages } from "../../i18n/world-chat-messages";
import { worldSocialMessages } from "../../i18n/world-social-messages";
import { worldVenueHudMessages } from "../../i18n/world-venue-hud-messages";
import type { WorldRenderResolution } from "../../venue/preview-scene";
import { touchVector } from "../../venue/touch-motion";
import { useScreenAwake } from "../../venue/use-screen-awake";
import type { useWorldChat } from "../../venue/use-world-chat";
import type { useWorldPresence } from "../../venue/use-world-presence";
import type { WorldChatMessage } from "../../venue/world-chat-contract";
import type { WorldSnapshot } from "../../venue/world-contract";
import type { VenueFollows } from "../../venue/world-follow";
import type { WorldQuality } from "../../venue/world-render-quality";
import type { stageProgram } from "../../venue/world-stage-program";
import AudioRoom, { MicCheck } from "../audio-poc/audio-room";
import { danceCircle } from "../../venue/dance-circle";
import { ReactionBursts, ReactionKeys } from "../playback/crowd-reactions";
import { FollowAlert } from "../playback/follow-alert";
import { ListenerMixPanel } from "../playback/listener-mix";
import { useShowcasePlayer } from "../playback/showcase-player";
import { PerformanceArtwork } from "../service-ui";
import { LocalPerformanceTime } from "../showcases/public-performance-view";
import { publicPerformanceHref } from "../showcases/public-schedule-links";
import { AfterShow } from "./world-after-show";
import { WorldFollowButton } from "./world-follow-button";
import journey from "./world-journey.module.css";
import { journeyCopy } from "./world-journey-copy";
import { SetCue, StageCountdown } from "./world-set-cue";
import { SetStats } from "./world-set-stats";
import WorldVenueChat, {
  type ChatView,
  type WorldGuestTrigger,
} from "./world-venue-chat";
import styles from "./world-venue-hud.module.css";
import { VenueTour } from "./world-venue-tour";

const copy = venueMessages[defaultLocale];
const showcaseCopy = showcaseMessages[defaultLocale];
const hudCopy = worldVenueHudMessages[defaultLocale];
const chatCopy = worldChatMessages[defaultLocale];
const socialCopy = worldSocialMessages[defaultLocale];
const number = new Intl.NumberFormat(defaultLocale);
const percent = new Intl.NumberFormat(defaultLocale, { style: "percent" });
const tools = ["chat", "dance", "mix", "schedule"] as const;
const actionLabels = {
  chat: hudCopy.chat,
  dance: hudCopy.dance,
  mix: label("My mix", "내 믹스", "ミックス"),
  schedule: label("Stage", "무대", "ステージ"),
};
const socialTools = ["friends", "messages"] as const;
export type WorldSocialPanel = (typeof socialTools)[number];
type Panel = Exclude<(typeof tools)[number], "chat"> | "help" | "roster" | "settings";
const narrowChatQuery = "(width <= 43rem), (height <= 40rem)";

function subscribeToNarrowChat(update: () => void) {
  const media = window.matchMedia(narrowChatQuery);
  media.addEventListener("change", update);
  return () => media.removeEventListener("change", update);
}

const icons = {
  mix: "M5 3v10M5 17v4M12 3v4M12 11v10M19 3v9M19 16v5M2 13h6v4H2zM9 7h6v4H9zM16 12h6v4h-6z",
  focus: "M3 9V3h6M15 3h6v6M21 15v6h-6M3 15v6h6M9 12h6",
  dance:
    "M14 4a2 2 0 1 1-4 0 2 2 0 0 1 4 0ZM3 5l5 4 6-1 7-5m-10 6 2 5 6 1-2 6m-4-7-5 4-5-1",
  settings:
    "M10 3h4l.7 2.4 2 .9 2.3-1 2 3.5-1.7 1.9v2.6l1.7 1.9-2 3.5-2.3-1-2 .9L14 21h-4l-.7-2.4-2-.9-2.3 1-2-3.5 1.7-1.9v-2.6L3 8.8l2-3.5 2.3 1 2-.9L10 3zm5 9a3 3 0 1 1-6 0 3 3 0 0 1 6 0z",
  fullscreen: "M9 3H3v6m12-6h6v6m-6 12h6v-6M3 15v6h6",
  exitFullscreen: "M3 9h6V3m12 6h-6V3M3 15h6v6m12-6h-6v6",
  leave: "M13 5h7v14h-7m-9-7h12m-4-4 4 4-4 4",
  roster:
    "M16 21v-2a4 4 0 0 0-4-4H6a4 4 0 0 0-4 4v2m20 0v-2a4 4 0 0 0-3-3.9M13 7a4 4 0 1 1-8 0 4 4 0 0 1 8 0zm3-3.8a4 4 0 0 1 0 7.6",
  schedule:
    "M4 6h16a1 1 0 0 1 1 1v13a1 1 0 0 1-1 1H4a1 1 0 0 1-1-1V7a1 1 0 0 1 1-1zm-1 5h18M8 3v6m8-6v6",
  chat: "M5 4h14a2 2 0 0 1 2 2v10a2 2 0 0 1-2 2H9l-6 3V6a2 2 0 0 1 2-2z",
  close: "m6 6 12 12M18 6 6 18",
  network: "M3 8a15 15 0 0 1 18 0M6 12a10 10 0 0 1 12 0m-9 4a5 5 0 0 1 6 0m-3 4h.01",
  look: "M12 3a7 7 0 0 0-7 7v4a7 7 0 0 0 14 0v-4a7 7 0 0 0-7-7zm0 3v4",
  friends:
    "M15 20v-2a4 4 0 0 0-4-4H7a4 4 0 0 0-4 4v2m10-12a4 4 0 1 1-8 0 4 4 0 0 1 8 0zm5 0v6m-3-3h6",
  messages:
    "M4 5h16a1 1 0 0 1 1 1v12a1 1 0 0 1-1 1H4a1 1 0 0 1-1-1V6a1 1 0 0 1 1-1zm-1 2 9 6 9-6",
  music:
    "M9 18V6l12-3v12M9 18c0 1.1-1.3 2-3 2s-3-.9-3-2 1.3-2 3-2 3 .9 3 2zm12-3c0 1.1-1.3 2-3 2s-3-.9-3-2 1.3-2 3-2 3 .9 3 2z",
  microphone: "M9 4a3 3 0 0 1 6 0v7a3 3 0 0 1-6 0V4zm-4 7a7 7 0 0 0 14 0m-7 7v3m-4 0h8",
};

function Icon({ name }: { name: keyof typeof icons }) {
  return (
    <svg
      viewBox="0 0 24 24"
      aria-hidden="true"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.65"
      strokeLinecap="round"
      strokeLinejoin="round"
    >
      <path d={icons[name]} />
    </svg>
  );
}

function HeaderTooltip({ label, children }: { label: string; children: ReactNode }) {
  return (
    <span className={styles.action}>
      {children}
      <span className={styles.actionTooltip} aria-hidden="true">
        {label}
      </span>
    </span>
  );
}

const moves = [
  ["W", copy.forward, 0, 0.48],
  ["A", copy.left, -0.48, 0],
  ["S", copy.back, 0, -0.48],
  ["D", copy.right, 0.48, 0],
] as const;

const connectionLabel = {
  joining: hudCopy.connecting,
  connected: hudCopy.connected,
  reconnecting: hudCopy.reconnecting,
  replaced: hudCopy.otherTab,
};

import {
  DancePad,
  LiveDesk,
  RoomControls,
  SoundControls,
  type VenueControls,
  ViewControls,
} from "./world-show-controls";

type HudProps = {
  reducedEffects: boolean;
  controls: VenueControls;
  follows: VenueFollows;
  program: ReturnType<typeof stageProgram>;
  snapshot: WorldSnapshot | null;
  connection: ReturnType<typeof useWorldPresence>["connection"];
  lite: boolean;
  unavailable: boolean;
  sceneReady: boolean;
  readyForPlay: boolean;
  quality: WorldQuality;
  renderResolution: WorldRenderResolution | null;
  fullscreen: boolean;
  fullscreenSupported: boolean;
  fullscreenFailed: boolean;
  onToggleFullscreen: () => void;
  onSetQuality: (quality: WorldQuality) => void;
  stageMotion?: {
    reduced: boolean;
    systemReduced: boolean;
    onChange: (value: boolean) => void;
  };
  onToggleLite: () => void;
  onEncore: (id: string) => void;
  onConsent: (value: boolean) => void;
  onNudge: (dx: number, dy: number) => void;
  onPanelChange: (open: boolean) => void;
  chat: ReturnType<typeof useWorldChat>;
  showBubbles: boolean;
  onToggleBubbles: (visible: boolean) => void;
  onChatFocus: (active: boolean) => void;
  onExitChatInput: () => void;
  userMenuOpen: boolean;
  onDismissUserMenu: () => void;
  onSelectGuest: WorldGuestTrigger;
  socialPanel: WorldSocialPanel | null;
  incomingCount: number;
  messageCount: number;
  onToggleSocial: (panel: WorldSocialPanel, trigger: HTMLButtonElement) => void;
  onCloseSocial: () => void;
  onReportMessage: (message: WorldChatMessage, trigger: HTMLButtonElement) => void;
};

export default function WorldVenueHud({
  follows,
  program,
  snapshot,
  connection,
  lite,
  unavailable,
  sceneReady,
  readyForPlay,
  controls,
  quality,
  renderResolution,
  fullscreen,
  fullscreenSupported,
  fullscreenFailed,
  onToggleFullscreen,
  onSetQuality,
  stageMotion,
  onToggleLite,
  onEncore,
  onConsent,
  onNudge,
  onPanelChange,
  chat,
  showBubbles,
  onToggleBubbles,
  onChatFocus,
  onExitChatInput,
  userMenuOpen,
  onDismissUserMenu,
  onSelectGuest,
  socialPanel,
  incomingCount,
  messageCount,
  onToggleSocial,
  onCloseSocial,
  onReportMessage,
  reducedEffects,
}: HudProps) {
  const { player, live, followAlert, listen } = useShowcasePlayer();
  const [tourReplay, setTourReplay] = useState(0);
  const awake = useScreenAwake();
  const [panel, setPanel] = useState<Panel | null>(null);
  const [expanded, setExpanded] = useState(false);
  const swipeOrigin = useRef<number | null>(null);
  const [chatPreference, setChatPreference] = useState<ChatView | null>(null);
  const narrowChat = useSyncExternalStore(
    subscribeToNarrowChat,
    () => window.matchMedia(narrowChatQuery).matches,
    () => false,
  );
  const chatView =
    panel || socialPanel
      ? "hidden"
      : (chatPreference ?? (narrowChat || program.live ? "hidden" : "compact"));
  const chatOpen = chatView !== "hidden";
  const coveringChat = chatOpen && (narrowChat || chatView === "expanded");
  const stageRef = useRef<HTMLElement>(null);
  useEffect(() => {
    const stage = stageRef.current;
    const hud = stage?.parentElement;
    if (!stage || !hud) return;
    // The tour, follow alert and artist counters change the card independently.
    const observer = new ResizeObserver(() => {
      hud.style.setProperty("--world-stage-height", `${stage.offsetHeight}px`);
    });
    observer.observe(stage);
    return () => {
      observer.disconnect();
      hud.style.removeProperty("--world-stage-height");
    };
  }, []);
  const pad = useRef<{
    id: number;
    x: number;
    y: number;
    right: number;
    ahead: number;
  } | null>(null);
  const hold = useRef<number | undefined>(undefined);
  const release = useCallback(() => {
    window.clearInterval(hold.current);
    hold.current = undefined;
    pad.current = null;
  }, []);
  useEffect(() => {
    if (!readyForPlay) return;
    window.addEventListener("resize", release);
    window.addEventListener("pagehide", release);
    window.screen.orientation?.addEventListener?.("change", release);
    window.addEventListener("blur", release);
    document.addEventListener("visibilitychange", release);
    return () => {
      release();
      window.removeEventListener("resize", release);
      window.removeEventListener("pagehide", release);
      window.screen.orientation?.removeEventListener?.("change", release);
      window.removeEventListener("blur", release);
      document.removeEventListener("visibilitychange", release);
    };
  }, [readyForPlay, release]);
  const chatTool = useRef<HTMLButtonElement>(null);
  const openedBy = useRef<HTMLButtonElement>(null);
  const closeButton = useRef<HTMLButtonElement>(null);
  const leaveDialog = useRef<HTMLDialogElement>(null);
  const leaveTrigger = useRef<HTMLButtonElement>(null);
  const stayButton = useRef<HTMLButtonElement>(null);
  const leaveTitleId = useId();
  const leaveDialogId = useId();
  const dockId = useId();
  const chatId = useId();
  const openChat = useCallback(() => {
    setChatPreference((view) => (view === "expanded" ? view : "compact"));
  }, []);
  const focusChat = useCallback(
    (active: boolean) => {
      // Preserve a focused lobby composer when the first act starts.
      if (active) setChatPreference((choice) => choice ?? "compact");
      onChatFocus(active);
    },
    [onChatFocus],
  );
  const chatToggle = chatOpen ? chatCopy.hide : chatCopy.show;
  const newMessages = chatCopy.unread.replace("{count}", number.format(chat.unread));
  const isConnected = connection === "connected";
  const circle =
    sceneReady && !lite && isConnected && snapshot?.active
      ? danceCircle(snapshot.guests)
      : undefined;
  const guestCount = isConnected && snapshot ? snapshot.guests.length : null;
  const selectableGuests = new Set(
    isConnected
      ? snapshot?.guests
          .filter((guest) => guest.id !== snapshot.selfId)
          .map((guest) => guest.id)
      : [],
  );
  const count = guestCount === null ? "—" : number.format(guestCount);
  const { live: onStage, card } = program;
  const waitingSet = snapshot?.active
    ? player.schedule.find(
        (s) => s.artistPublicId === snapshot.selfId && s.status === "scheduled",
      )
    : undefined;
  const upcoming = card?.status === "scheduled";
  const stageLabel = upcoming ? hudCopy.upNext : hudCopy.nowOnStage;
  const micCount =
    live.microphone === "live"
      ? label("Voice connections", "음성 연결 수", "音声接続数") +
        " · " +
        live.voiceConnections
      : undefined;
  const track = player.connection === "connected" ? player.track : null;
  const energy =
    isConnected && snapshot?.crowd && snapshot.crowd.performanceId === onStage?.id
      ? snapshot.crowd.energy
      : undefined;
  const stageTitle =
    card?.title ??
    track?.title ??
    (player.connection === "connecting" || player.connection === "reconnecting"
      ? hudCopy.performanceLoading
      : hudCopy.noPerformance);
  const fullscreenLabel = fullscreen ? hudCopy.exitFullscreen : hudCopy.enterFullscreen;

  useEffect(() => {
    setExpanded(false);
    if (panel) closeButton.current?.focus({ preventScroll: true });
  }, [panel]);

  useEffect(() => {
    if (!panel) return;
    function onEscape(event: KeyboardEvent) {
      if (event.key !== "Escape" || event.defaultPrevented || leaveDialog.current?.open)
        return;
      event.preventDefault();
      setPanel(null);
      onPanelChange(false);
      requestAnimationFrame(() => openedBy.current?.focus({ preventScroll: true }));
    }
    window.addEventListener("keydown", onEscape);
    return () => window.removeEventListener("keydown", onEscape);
  }, [panel, onPanelChange]);

  useEffect(() => {
    if (!socialPanel) return;
    if (panel) {
      setPanel(null);
      onPanelChange(false);
    }
    setChatPreference("hidden");
  }, [onPanelChange, panel, socialPanel]);

  function confirmDeparture() {
    const dialog = leaveDialog.current;
    if (!dialog || dialog.open) return;
    onDismissUserMenu();
    dialog.showModal();
    stayButton.current?.focus({ preventScroll: true });
    onPanelChange(true);
  }

  function togglePanel(next: Panel, trigger: HTMLButtonElement) {
    if (panel === next) {
      setPanel(null);
      onPanelChange(false);
      trigger.focus();
      return;
    }
    onCloseSocial();
    openedBy.current = trigger;
    if (narrowChat) setChatPreference("hidden");
    setPanel(next);
  }

  return (
    <div
      className={styles.hud}
      data-world-hud
      data-panel={panel ?? undefined}
      data-chat-open={chatOpen}
      data-chat-covering={coveringChat}
      data-live-set={!!onStage}
    >
      {onStage && <ReactionBursts key={onStage.id} reduced={reducedEffects} />}
      {isConnected &&
        upcoming &&
        !onStage &&
        !panel &&
        !socialPanel &&
        !coveringChat && (
          <StageCountdown
            key={card.id + card.startsAt}
            next={card}
            clock={player.estimatedServerTime}
          />
        )}
      <SetCue
        live={onStage}
        connected={isConnected && player.connection === "connected"}
        lastServerTime={player.lastServerTime}
      />
      <header className={styles.header}>
        <div
          className={styles.brand}
          data-testid="world-hud-brand"
          data-world-user-menu-avoid
        >
          <span className={styles.brandMark} aria-hidden="true">
            <i />
            <i />
            <i />
          </span>
          <div className={styles.brandName}>
            <h1>{hudCopy.venue}</h1>
          </div>
        </div>

        <div
          className={styles.statusBar}
          data-testid="world-hud-status"
          data-world-user-menu-avoid
        >
          <span
            className={styles.connection}
            data-connected={isConnected}
            role="status"
          >
            <Icon name="network" />
            {snapshot?.full
              ? label("Full", "만석", "満員")
              : connectionLabel[connection]}
          </span>
          <button
            type="button"
            data-testid="world-panel-roster"
            className={styles.participantCount}
            aria-label={hudCopy.participantCount.replace("{count}", count)}
            aria-description={
              incomingCount || messageCount
                ? label(
                    "New social activity",
                    "새 친구 요청 또는 메시지",
                    "新着の申請またはメッセージ",
                  )
                : undefined
            }
            aria-controls={dockId}
            aria-expanded={panel === "roster"}
            title={hudCopy.roster}
            onClick={(event) => togglePanel("roster", event.currentTarget)}
          >
            <Icon name="roster" />
            <span>{count}</span>
            {(incomingCount > 0 || messageCount > 0) && (
              <span className={styles.chatUnread} aria-hidden="true" />
            )}
          </button>
        </div>

        <div
          className={styles.headerActions}
          data-testid="world-hud-actions"
          data-world-user-menu-avoid
        >
          {(live.isPerformer || waitingSet) && (
            <HeaderTooltip label={micCount ?? showcaseCopy.vocalControls}>
              <button
                type="button"
                className={`${styles.iconButton} ${styles.headerIcon}`}
                aria-label={showcaseCopy.vocalControls}
                aria-description={micCount}
                aria-controls={dockId}
                aria-expanded={panel === "schedule"}
                data-testid="world-live-controls"
                data-microphone={live.microphone}
                onClick={(event) => togglePanel("schedule", event.currentTarget)}
              >
                <Icon name="microphone" />
                {micCount && (
                  <span
                    aria-hidden="true"
                    className={styles.micCount}
                    data-testid="mic-badge"
                  >
                    {live.voiceConnections}
                  </span>
                )}
              </button>
            </HeaderTooltip>
          )}
          {live.microphone === "live" && (
            <button
              type="button"
              className={journey.cut}
              onClick={() => live.stopMicrophone()}
              data-testid="stop-live-mic"
              aria-label={label("Cut live mic", "송출 즉시 중단", "マイク配信を停止")}
            >
              ■<span> MIC</span>
            </button>
          )}
          {!lite && (
            <HeaderTooltip label={label("Focus mode", "몰입 모드", "集中モード")}>
              <button
                type="button"
                className={`${styles.iconButton} ${styles.headerIcon}`}
                aria-label={label("Focus mode", "몰입 모드", "集中モード")}
                data-testid="world-focus"
                onClick={() => {
                  onCloseSocial();
                  setChatPreference("hidden");
                  setPanel(null);
                  onPanelChange(false);
                  controls.hide();
                }}
              >
                <Icon name="focus" />
              </button>
            </HeaderTooltip>
          )}
          <HeaderTooltip label={hudCopy.settings}>
            <button
              type="button"
              className={`${styles.iconButton} ${styles.headerIcon}`}
              aria-label={hudCopy.settings}
              aria-controls={dockId}
              aria-expanded={panel === "settings"}
              data-testid="world-header-settings"
              onClick={(event) => togglePanel("settings", event.currentTarget)}
            >
              <Icon name="settings" />
            </button>
          </HeaderTooltip>
          <HeaderTooltip
            label={
              fullscreenSupported ? fullscreenLabel : hudCopy.fullscreenUnavailable
            }
          >
            <button
              type="button"
              className={`${styles.iconButton} ${styles.headerIcon}`}
              aria-label={fullscreenLabel}
              aria-pressed={fullscreen}
              data-testid="world-toggle-fullscreen"
              disabled={!fullscreenSupported}
              onClick={onToggleFullscreen}
            >
              <Icon name={fullscreen ? "exitFullscreen" : "fullscreen"} />
            </button>
          </HeaderTooltip>
          <HeaderTooltip label={copy.leave}>
            <button
              ref={leaveTrigger}
              type="button"
              className={`${styles.iconButton} ${styles.headerIcon}`}
              aria-label={copy.leave}
              aria-haspopup="dialog"
              aria-controls={leaveDialogId}
              data-testid="world-header-leave"
              onClick={confirmDeparture}
            >
              <Icon name="leave" />
            </button>
          </HeaderTooltip>
        </div>
      </header>

      <dialog
        ref={leaveDialog}
        id={leaveDialogId}
        className={styles.leaveDialog}
        aria-labelledby={leaveTitleId}
        onClose={() => {
          onPanelChange(false);
          leaveTrigger.current?.focus({ preventScroll: true });
        }}
      >
        <h2 id={leaveTitleId}>{hudCopy.leaveConfirmation}</h2>
        <form method="dialog" className={styles.leaveActions}>
          <button type="submit" className={styles.stayButton} ref={stayButton}>
            {hudCopy.stayInVenue}
          </button>
          <Link className={styles.confirmLeave} href="/" prefetch={false}>
            {copy.leave}
          </Link>
        </form>
      </dialog>

      <section
        data-has-card={!!card}
        ref={stageRef}
        className={styles.stage}
        aria-label={stageLabel}
        data-testid="world-stage-card"
        data-world-user-menu-avoid
      >
        {card && (card.coverUrl || card.artistAvatarUrl) && (
          <PerformanceArtwork performance={card} className={styles.stageArt} />
        )}
        <div className={styles.stageCopy}>
          <div className={styles.stageMeta}>
            {(energy === undefined || !track || upcoming) && (
              <span className={styles.eyebrow}>{stageLabel}</span>
            )}
            {upcoming && <LocalPerformanceTime value={card.startsAt} />}
            {track && <span className={styles.live}>{hudCopy.live}</span>}
            {energy !== undefined && !upcoming && (
              <span
                className={styles.energy}
                data-testid="crowd-energy"
                title={
                  { en: "Crowd energy", ko: "관객 열기", ja: "観客の熱気" }[
                    defaultLocale
                  ]
                }
                data-level={Math.min(4, Math.floor(energy / 20))}
              >
                <span aria-hidden="true">ϟ</span>{" "}
                <span className={styles.energyName}>
                  {{ en: "Crowd", ko: "열기", ja: "熱気" }[defaultLocale]}{" "}
                </span>
                {energy}%
              </span>
            )}
          </div>
          <h2>
            {card ? (
              <Link href={publicPerformanceHref(card.id)} prefetch={false}>
                {stageTitle}
              </Link>
            ) : (
              stageTitle
            )}
          </h2>
          {card && (
            <p>
              {card.artistPublicId ? (
                <Link
                  href={`/discover/artists/${encodeURIComponent(card.artistPublicId)}`}
                  prefetch={false}
                  title={card.artistName}
                >
                  {card.artistName}
                </Link>
              ) : (
                card.artistName
              )}
            </p>
          )}
        </div>
        {isConnected &&
        snapshot &&
        card?.artistPublicId &&
        card.artistPublicId !== snapshot.selfId ? (
          <WorldFollowButton
            follows={follows}
            viewerId={snapshot.selfId}
            artistId={card.artistPublicId}
            stageArtist={card.artistName}
          />
        ) : null}
        {onStage && !panel && !socialPanel && !live.isPerformer && (
          <ReactionKeys compact />
        )}
        {snapshot && (
          <div
            className={journey.stack}
            hidden={!isConnected || (narrowChat && chatOpen)}
            data-panel-open={!!panel || !!socialPanel}
            key={snapshot.selfId}
          >
            <VenueTour viewerId={snapshot.selfId} lite={lite} replay={tourReplay} />
            {onStage &&
              live.isPerformer &&
              snapshot.selfId === onStage.artistPublicId && (
                <SetStats
                  key={onStage.id}
                  performanceId={onStage.id}
                  audience={selectableGuests.size}
                  reactions={live.transportConnected ? live.receivedReactions : null}
                />
              )}
            {onStage?.id === followAlert.notice?.id &&
              followAlert.notice?.viewerId === snapshot.selfId && (
                <FollowAlert alert={followAlert} inVenue />
              )}
            <AfterShow
              viewerId={snapshot.selfId}
              current={onStage}
              connected={isConnected && player.connection === "connected"}
              lastServerTime={player.lastServerTime}
              follows={follows}
            />
          </div>
        )}
      </section>
      {isConnected && snapshot && (
        <div className={styles.encore} data-venue-encore>
          {onStage && snapshot.crowd?.performanceId === onStage.id && (
            <div className={journey.row}>
              {snapshot.selfId === onStage.artistPublicId ? (
                <span className={journey.tag} data-testid="encore-count">
                  {label("Encore", "앙코르", "アンコール")} ×{" "}
                  {snapshot.crowd.encores ?? 0}
                </span>
              ) : (
                <button
                  type="button"
                  className={journey.action}
                  aria-pressed={!!snapshot.crowd.requested}
                  data-testid="encore"
                  disabled={!!snapshot.crowd.requested}
                  onClick={() => onEncore(onStage.id)}
                >
                  {snapshot.crowd.requested ? "✓ " : ""}
                  {label("One more song", "한 곡 더", "もう一曲")} ·{" "}
                  {snapshot.crowd.encores ?? 0}
                </button>
              )}
              {snapshot.crowd.ovation && (
                <span data-testid="ovation" role="status">
                  {snapshot.crowd.ovation.kind === "encore"
                    ? label("Encore!", "앙코르!", "アンコール！")
                    : label("Crowd roar", "함께 환호", "みんなで歓声")}
                </span>
              )}
              {snapshot.desk?.performanceId === onStage.id &&
                snapshot.desk.rallyAt &&
                snapshot.serverTime &&
                snapshot.serverTime < snapshot.desk.rallyAt + 6000 && (
                  <span className={journey.tag} data-testid="rally-cue">
                    {snapshot.serverTime < snapshot.desk.rallyAt
                      ? Math.ceil((snapshot.desk.rallyAt - snapshot.serverTime) / 1000)
                      : label("Together!", "다 같이!", "一緒に！")}
                  </span>
                )}
            </div>
          )}
        </div>
      )}

      <nav className={styles.rail} aria-label={hudCopy.dock} data-world-user-menu-avoid>
        {tools
          .filter(
            (tool) =>
              (tool !== "dance" || !lite) &&
              (tool !== "mix" || (!!onStage && !live.isPerformer)),
          )
          .map((tool) =>
            tool === "chat" ? (
              <button
                key={tool}
                ref={chatTool}
                type="button"
                className={styles.iconButton}
                aria-label={
                  chat.unread > 0 ? `${chatToggle}. ${newMessages}` : chatToggle
                }
                aria-controls={chatId}
                aria-expanded={chatOpen}
                title={chatToggle}
                data-testid="world-panel-chat"
                onClick={() => {
                  if (chatOpen) setChatPreference("hidden");
                  else {
                    if (panel || socialPanel) {
                      if (panel) {
                        setPanel(null);
                        onPanelChange(false);
                      }
                      if (socialPanel) onCloseSocial();
                    }
                    openChat();
                  }
                }}
              >
                <Icon name="chat" />
                <span className={styles.railLabel}>{actionLabels.chat}</span>
                {chat.unread > 0 && (
                  <span className={styles.chatUnread} aria-hidden="true" />
                )}
              </button>
            ) : (
              <button
                key={tool}
                type="button"
                className={styles.iconButton}
                aria-label={tool === "mix" ? actionLabels.mix : hudCopy[tool]}
                aria-controls={dockId}
                aria-expanded={panel === tool}
                title={tool === "mix" ? actionLabels.mix : hudCopy[tool]}
                data-testid={`world-panel-${tool}`}
                disabled={
                  tool === "dance" && !(sceneReady && isConnected && snapshot?.active)
                }
                onClick={(event) => togglePanel(tool, event.currentTarget)}
              >
                <Icon name={tool} />
                {tool === "dance" && circle && (
                  <span
                    data-testid="dance-circle"
                    className={styles.circleCount}
                    data-group={circle.count >= 3}
                    data-motion={!reducedEffects}
                    aria-hidden="true"
                  >
                    ×{circle.count}
                  </span>
                )}
                <span className={styles.railLabel}>{actionLabels[tool]}</span>
              </button>
            ),
          )}
      </nav>

      <aside
        id={dockId}
        className={styles.dock}
        data-expanded={expanded}
        aria-labelledby={`${dockId}-title`}
        hidden={!panel}
        data-testid="world-dock"
        data-world-user-menu-avoid
      >
        <div className={styles.dockHeading}>
          <button
            type="button"
            className={styles.grip}
            aria-pressed={expanded}
            aria-label={label("Expand panel", "패널 확대", "パネルを広げる")}
            data-testid="panel-grip"
            onClick={(e) => {
              if (swipeOrigin.current !== null || e.detail === 0)
                setExpanded((value) => !value);
              swipeOrigin.current = null;
            }}
            onPointerDown={(e) => {
              if (!e.isPrimary || e.button !== 0) return;
              swipeOrigin.current = e.clientY;
              e.currentTarget.setPointerCapture(e.pointerId);
            }}
            onPointerCancel={() => {
              swipeOrigin.current = null;
            }}
            onPointerUp={(e) => {
              if (swipeOrigin.current === null) return;
              const delta = e.clientY - swipeOrigin.current;
              if (Math.abs(delta) < 22) return;
              swipeOrigin.current = null;
              setExpanded(delta < 0);
            }}
          >
            <span />
          </button>
          <div>
            <span className={styles.eyebrow}>
              <span className={styles.bars} aria-hidden="true" />
              {hudCopy.venue}
            </span>
            <h2 id={`${dockId}-title`}>
              {panel === "schedule" && live.isPerformer
                ? showcaseCopy.liveVoiceTitle
                : panel === "dance"
                  ? label("Dance floor", "댄스 플로어", "ダンスフロア")
                  : panel === "mix"
                    ? label("Sound", "사운드", "サウンド")
                    : panel
                      ? hudCopy[panel]
                      : hudCopy.roster}
            </h2>
          </div>
          <button
            ref={closeButton}
            className={styles.iconButton}
            type="button"
            aria-label={hudCopy.close}
            data-testid="world-dock-close"
            onClick={() => {
              setPanel(null);
              onPanelChange(false);
              requestAnimationFrame(() =>
                openedBy.current?.focus({ preventScroll: true }),
              );
            }}
          >
            <Icon name="close" />
          </button>
        </div>

        <div key={panel} className={styles.dockBody}>
          <section hidden={panel !== "roster"} aria-label={hudCopy.roster}>
            <div className={styles.socialTools}>
              {" "}
              {socialTools.map((tool) => {
                const count = tool === "friends" ? incomingCount : messageCount;
                return (
                  <button
                    key={tool}
                    type="button"
                    className={styles.iconButton}
                    aria-label={
                      count
                        ? `${socialCopy[tool]} (${number.format(count)})`
                        : socialCopy[tool]
                    }
                    aria-expanded={socialPanel === tool}
                    aria-haspopup="dialog"
                    title={socialCopy[tool]}
                    data-testid={`world-panel-${tool}`}
                    onClick={(event) => {
                      if (panel) {
                        setPanel(null);
                        onPanelChange(false);
                      }
                      if (narrowChat) setChatPreference("hidden");
                      onToggleSocial(tool, openedBy.current ?? event.currentTarget);
                    }}
                  >
                    <Icon name={tool} /> {socialCopy[tool]}
                    {count > 0 && (
                      <span
                        aria-hidden="true"
                        className={styles.socialUnread}
                        data-testid={`world-unread-${tool}`}
                      >
                        {count > 99 ? "99+" : number.format(count)}
                      </span>
                    )}
                  </button>
                );
              })}
            </div>
            <div className={styles.rosterSummary}>
              <span>{hudCopy.inRoom}</span>
              <strong>{count}</strong>
            </div>
            {connection !== "connected" && (
              <p className={styles.notice} role="status">
                {connection === "replaced" ? copy.worldReplaced : copy[connection]}
              </p>
            )}
            {snapshot ? (
              <ul className={styles.guests} aria-label={hudCopy.roster}>
                {snapshot.guests.map((guest) => {
                  const self = guest.id === snapshot.selfId;
                  const identity = (
                    <>
                      <span className={styles.avatarLetter} aria-hidden="true">
                        {Array.from(guest.displayName.trim())[0]?.toLocaleUpperCase(
                          defaultLocale,
                        )}
                      </span>
                      <span className={styles.guestIdentity}>
                        <strong>{guest.displayName}</strong>
                        <span>
                          {guest.role === "performer"
                            ? hudCopy.performer
                            : hudCopy.audience}
                        </span>
                      </span>
                      {self && <span className={styles.self}>{copy.you}</span>}
                    </>
                  );
                  return (
                    <li
                      key={guest.id}
                      data-guest-id={guest.id}
                      data-local={self}
                      data-x={guest.x}
                      data-y={guest.floor}
                      data-z={-guest.y}
                      data-heading={guest.heading}
                      data-clip={guest.clip}
                      data-role={guest.role}
                    >
                      {selectableGuests.has(guest.id) ? (
                        <button
                          type="button"
                          className={styles.guestRow}
                          aria-haspopup="dialog"
                          data-testid="world-roster-user"
                          onClick={(event) => onSelectGuest(guest.id, event)}
                        >
                          {identity}
                        </button>
                      ) : (
                        <div className={styles.guestRow}>{identity}</div>
                      )}
                    </li>
                  );
                })}
              </ul>
            ) : (
              <p className={styles.notice}>{hudCopy.waitingForParticipants}</p>
            )}
            {snapshot?.guests.length === 0 && (
              <p className={styles.notice}>{hudCopy.emptyRoom}</p>
            )}
          </section>

          {panel === "mix" &&
            (player.active && onStage && !live.isPerformer ? (
              <ListenerMixPanel />
            ) : (
              <button
                type="button"
                className={styles.settingButton}
                disabled={!onStage || live.isPerformer}
                onClick={listen}
              >
                {onStage
                  ? label("Start listening", "청취 시작", "再生する")
                  : showcaseCopy.noLivePerformance}
              </button>
            ))}
          {panel === "schedule" && (
            <>
              {(live.isPerformer || waitingSet) && (
                <div className={journey.backstage} data-testid="backstage">
                  <strong>
                    BACKSTAGE　/　
                    {live.isPerformer ? onStage?.title : waitingSet?.title}
                  </strong>
                  <p>
                    {label("Room", "공연장", "会場")} {isConnected ? "●" : "○"}　
                    {label("Audio", "음악", "音楽")}{" "}
                    {player.playback === "playing" ? "●" : "○"}　
                    {label("Signal", "송출 연결", "通信")}{" "}
                    {live.transportConnected ? "●" : "○"}
                  </p>
                  <p>
                    {live.isPerformer
                      ? showcaseCopy.headphoneHint
                      : label(
                          "Test your sound before going live. This check stays private.",
                          "송출 전에 소리를 점검하세요. 나에게만 들립니다.",
                          "本番前に音を確認できます。自分だけに聞こえます。",
                        )}
                  </p>
                  {!live.isPerformer && <MicCheck key={snapshot?.selfId} />}
                </div>
              )}
              <AudioRoom mode="showcase" />
              {onStage && isConnected && live.isPerformer && (
                <LiveDesk
                  key={onStage.id}
                  id={onStage.id}
                  duration={onStage.durationSeconds}
                  started={Date.parse(onStage.startsAt)}
                  hasCover={!!(onStage.coverUrl || onStage.artistAvatarUrl)}
                  controls={controls}
                  desk={snapshot?.desk}
                  serverTime={snapshot?.serverTime}
                />
              )}
            </>
          )}

          {panel === "dance" && !lite && (
            <DancePad
              circle={circle}
              controls={controls}
              guest={
                sceneReady && isConnected && snapshot?.active
                  ? snapshot.guests.find((g) => g.id === snapshot.selfId)
                  : undefined
              }
            />
          )}
          {panel === "settings" && (
            <div className={styles.settings}>
              <h3 className={styles.subhead}>{hudCopy.display}</h3>
              {!lite && <ViewControls controls={controls} />}
              <label>
                <span>{copy.worldQuality}</span>
                <select
                  data-testid="world-quality"
                  value={quality}
                  disabled={lite}
                  onChange={(event) =>
                    onSetQuality(event.currentTarget.value as WorldQuality)
                  }
                >
                  <option value="auto">AUTO</option>
                  <option value="high">HIGH</option>
                  <option value="balanced">BALANCED</option>
                  <option value="low">LOW</option>
                </select>
              </label>
              {!lite && renderResolution && (
                <p className={styles.renderResolution}>
                  <span>{hudCopy.renderResolution}</span>
                  <output
                    aria-label={hudCopy.renderResolution}
                    data-testid="world-render-resolution"
                  >
                    {percent.format(renderResolution.scale)} ·{" "}
                    {number.format(renderResolution.width)} ×{" "}
                    {number.format(renderResolution.height)} px
                  </output>
                </p>
              )}
              {!lite && renderResolution && renderResolution.sceneScale < 1 && (
                <p className={styles.renderResolution}>
                  <span>{hudCopy.sceneResolution}</span>
                  <output
                    aria-label={hudCopy.sceneResolution}
                    data-testid="world-scene-resolution"
                  >
                    {percent.format(renderResolution.sceneScale)} ·{" "}
                    {number.format(
                      Math.floor(renderResolution.width * renderResolution.sceneScale),
                    )}{" "}
                    ×{" "}
                    {number.format(
                      Math.floor(renderResolution.height * renderResolution.sceneScale),
                    )}{" "}
                    px
                  </output>
                </p>
              )}
              {stageMotion && (
                <label className={styles.consent}>
                  <input
                    type="checkbox"
                    data-testid="world-stage-motion"
                    checked={stageMotion.reduced}
                    disabled={lite || stageMotion.systemReduced}
                    onChange={(event) =>
                      stageMotion.onChange(event.currentTarget.checked)
                    }
                  />
                  <span>{copy.stageReducedMotion}</span>
                </label>
              )}
              <button
                type="button"
                className={styles.settingButton}
                data-testid="world-toggle-lite"
                onClick={onToggleLite}
              >
                {lite ? copy.show3d : copy.lite}
              </button>
              {unavailable && <p className={styles.notice}>{copy.webglUnavailable}</p>}

              {awake.available && (
                <label className={styles.consent}>
                  <input
                    data-testid="venue-awake"
                    type="checkbox"
                    checked={awake.enabled}
                    onChange={awake.toggle}
                  />
                  <span>
                    {label(
                      "Keep screen on in this venue · uses more battery",
                      "공연장에서 화면 켜 두기 · 배터리 사용량 증가",
                      "画面をオンに保つ・電池消費が増えます",
                    )}
                  </span>
                </label>
              )}
              {awake.failed && (
                <p className={styles.notice} role="status">
                  {label(
                    "Your device released the screen lock.",
                    "기기가 화면 켜 두기를 해제했어요.",
                    "端末が画面ロックを解除しました。",
                  )}
                </p>
              )}
              {!lite && <SoundControls controls={controls} />}
              <h3 className={styles.subhead}>
                {label("In the room", "공연장", "会場")}
              </h3>
              <label className={styles.consent}>
                <input
                  type="checkbox"
                  checked={showBubbles}
                  data-testid="world-chat-bubbles"
                  onChange={(event) => onToggleBubbles(event.currentTarget.checked)}
                />
                <span>{chatCopy.bubbles}</span>
              </label>
              {typeof snapshot?.gestureConsent === "boolean" && (
                <label className={styles.consent}>
                  <input
                    type="checkbox"
                    checked={snapshot.gestureConsent}
                    onChange={(event) => onConsent(event.currentTarget.checked)}
                  />
                  <span>{copy.worldConsent}</span>
                </label>
              )}
              <h3 className={styles.subhead}>{label("Tools", "도구", "ツール")}</h3>
              {(live.microphone === "idle" || live.microphone === "error") && (
                <PrivateCheck key={snapshot?.selfId} />
              )}
              {!lite && (
                <RoomControls
                  onLite={onToggleLite}
                  hide={() => {
                    setPanel(null);
                    onPanelChange(false);
                    controls.hide();
                  }}
                  controls={controls}
                  guest={
                    snapshot?.active
                      ? snapshot.guests.find((g) => g.id === snapshot.selfId)
                      : undefined
                  }
                />
              )}
            </div>
          )}

          {panel === "help" && (
            <div className={styles.helpBody}>
              <button
                type="button"
                className={journey.action}
                onClick={() => {
                  setTourReplay((value) => value + 1);
                  setPanel(null);
                  onPanelChange(false);
                  requestAnimationFrame(() =>
                    openedBy.current?.focus({ preventScroll: true }),
                  );
                }}
              >
                {journeyCopy.replay}
              </button>
              <p>{copy.worldControls}</p>
              <p>{chatCopy.controls}</p>
              <p>{hudCopy.nextFocus}</p>
              {snapshot?.gestureAvailable && <p>{hudCopy.interactionKey}</p>}
            </div>
          )}
        </div>
      </aside>

      <WorldVenueChat
        id={chatId}
        view={chatView}
        chat={chat}
        selfId={snapshot?.selfId}
        guestCount={guestCount}
        panelOpen={panel !== null || userMenuOpen || socialPanel !== null}
        selectableGuests={selectableGuests}
        onSelectGuest={onSelectGuest}
        onReportMessage={onReportMessage}
        onOpen={openChat}
        onHide={() => {
          setChatPreference("hidden");
          chatTool.current?.focus({ preventScroll: true });
        }}
        onResize={() =>
          setChatPreference(chatView === "expanded" ? "compact" : "expanded")
        }
        onFocusChange={focusChat}
        onExitInput={onExitChatInput}
      />

      {!lite && (
        <fieldset
          className={styles.movement}
          disabled={!readyForPlay}
          data-world-user-menu-avoid
        >
          <legend className="sr-only">{copy.movement}</legend>
          <div className={styles.movementGroup}>
            <div className={styles.directionKeys}>
              {moves.map(([key, label, dx, dy]) => (
                <button
                  type="button"
                  key={key}
                  className={styles.key}
                  data-testid={`move-${key}`}
                  aria-label={label}
                  style={{ touchAction: "none" }}
                  onPointerDown={(e) => {
                    if (
                      e.button !== 0 ||
                      pad.current ||
                      (!e.isPrimary && e.pointerType !== "touch")
                    )
                      return;
                    const bounds =
                      e.currentTarget.parentElement?.getBoundingClientRect();
                    if (!bounds) return;
                    e.currentTarget.setPointerCapture(e.pointerId);
                    const stick = {
                      id: e.pointerId,
                      x: bounds.left + bounds.width / 2,
                      y: bounds.top + bounds.height / 2,
                      right: dx as number,
                      ahead: dy as number,
                    };
                    pad.current = stick;
                    onNudge(dx, dy);
                    hold.current = window.setInterval(() => {
                      if (stick.right || stick.ahead) onNudge(stick.right, stick.ahead);
                    }, 150);
                  }}
                  onPointerMove={(e) => {
                    const stick = pad.current;
                    if (!stick || stick.id !== e.pointerId || e.pointerType !== "touch")
                      return;
                    Object.assign(
                      stick,
                      touchVector(e.clientX - stick.x, e.clientY - stick.y),
                    );
                  }}
                  onPointerUp={(e) => {
                    if (e.pointerId === pad.current?.id) release();
                  }}
                  onLostPointerCapture={(e) => {
                    if (e.pointerId === pad.current?.id) release();
                  }}
                  onPointerCancel={(e) => {
                    if (e.pointerId === pad.current?.id) release();
                  }}
                  onClick={(e) => {
                    if (e.detail === 0) onNudge(dx, dy);
                  }}
                >
                  <span>{key}</span>
                  <svg
                    aria-hidden="true"
                    className={styles.touchArrow}
                    viewBox="0 0 24 24"
                    fill="none"
                    stroke="currentColor"
                    strokeWidth="2"
                    strokeLinecap="round"
                    strokeLinejoin="round"
                  >
                    <path
                      d="M5 12l7-7 7 7M12 5v15"
                      transform={`rotate(${dx ? Math.sign(dx) * 90 : dy < 0 ? 180 : 0} 12 12)`}
                    />
                  </svg>
                </button>
              ))}
            </div>
            <span>{hudCopy.move}</span>
          </div>
          <span className={styles.movementLook} title={hudCopy.lookHint}>
            <Icon name="look" />
            {hudCopy.look}
          </span>
          {snapshot?.gestureAvailable && (
            <span className={styles.movementGesture} title={hudCopy.interactionKey}>
              <kbd>F</kbd>
              {hudCopy.interact}
            </span>
          )}
        </fieldset>
      )}

      <button
        type="button"
        className={styles.helpButton}
        aria-label={hudCopy.help}
        title={hudCopy.help}
        aria-expanded={panel === "help"}
        aria-controls={dockId}
        data-testid="world-panel-help"
        data-world-user-menu-avoid
        onClick={(event) => togglePanel("help", event.currentTarget)}
      >
        ?
      </button>

      {fullscreenFailed && (
        <p className={styles.fullscreenNotice} role="status">
          {hudCopy.fullscreenFailed}
        </p>
      )}
    </div>
  );
}
function PrivateCheck() {
  const [opened, open] = useState(false);
  return (
    <details
      className={styles.preflight}
      onToggle={(event) => open(event.currentTarget.open)}
    >
      <summary data-testid="open-mic-check">
        {label(
          "Mic check & vocal effects",
          "마이크 점검과 보컬 효과",
          "マイクテストとボーカル設定",
        )}
      </summary>
      {opened && <MicCheck />}
    </details>
  );
}
