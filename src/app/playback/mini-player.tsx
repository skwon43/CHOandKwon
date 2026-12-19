import Link from "next/link";
import type { RefObject } from "react";
import type { useSharedPlayback } from "../../audio/use-shared-playback";
import { defaultLocale } from "../../i18n/messages";
import { playerMessages } from "../../i18n/player-messages";
import type { ShowcasePerformanceView } from "../../showcase/types";
import {
  PerformanceArtwork,
  ServiceButton,
  ServiceLink,
  ServiceStatus,
} from "../service-ui";
import { publicPerformanceHref } from "../showcases/public-schedule-links";
import styles from "./showcase-player.module.css";

const copy = playerMessages[defaultLocale];

function formatTime(seconds: number) {
  const total = Math.max(0, Math.floor(seconds));
  const minutes = Math.floor(total / 60);
  return `${minutes}:${String(total % 60).padStart(2, "0")}`;
}

type MiniProps = {
  dockRef: RefObject<HTMLElement | null>;
  player: ReturnType<typeof useSharedPlayback>;
  performance: ShowcasePerformanceView | null;
  inVenue: boolean;
  immersive?: boolean;
  alternateKind: "demo" | "preview" | null;
  returnPending: boolean;
  volume: number;
  muted: boolean;
  voiceBlocked: boolean;
  microphoneEnded: boolean;
  onStart: () => void;
  onPause: () => void;
  onEnd: () => void;
  onEnableVoice: () => void;
  onVolume: (volume: number) => void;
  onToggleMute: () => void;
};

export function MiniPlayer({
  dockRef,
  player,
  performance,
  inVenue,
  immersive = false,
  alternateKind,
  returnPending,
  volume,
  muted,
  voiceBlocked,
  microphoneEnded,
  onStart,
  onPause,
  onEnd,
  onEnableVoice,
  onVolume,
  onToggleMute,
}: MiniProps) {
  const status =
    alternateKind === "preview"
      ? copy.previewMode
      : alternateKind === "demo"
        ? copy.demoMode
        : player.active && player.connection === "reconnecting"
          ? copy.reconnecting
          : player.active && player.connection === "connecting"
            ? copy.connecting
            : copy[player.playback];
  const needsRetry = player.playback === "blocked" || player.playback === "error";
  const shouldPause =
    player.listening && !alternateKind && !returnPending && !needsRetry;
  const action =
    player.active && returnPending
      ? copy.returnLive
      : needsRetry
        ? copy.retry
        : shouldPause
          ? copy.pause
          : player.active
            ? copy.resume
            : copy.join;
  const track = player.connection === "disconnected" ? null : player.track;
  const duration = track?.durationSeconds;

  return (
    <section
      ref={dockRef}
      className={immersive ? `${styles.dock} ${styles.immersive}` : styles.dock}
      aria-label={copy.title}
      data-player="showcase"
      data-playback={player.playback}
      data-connection={player.connection}
    >
      <div className={styles.dockInner}>
        <div className={styles.identity}>
          {!immersive && (
            <span className={styles.meter} aria-hidden="true">
              <i />
              <i />
              <i />
              <i />
              <i />
            </span>
          )}
          {performance && (
            <PerformanceArtwork performance={performance} className={styles.cover} />
          )}
          {immersive && !performance && (
            <span className={styles.emptyCover} aria-hidden="true">
              <svg
                aria-hidden="true"
                width="22"
                height="22"
                viewBox="0 0 24 24"
                fill="none"
              >
                <path
                  d="M9 18V5l11-2v12M9 18a3 3 0 1 1-3-3h3m11 0a3 3 0 1 1-3-3h3"
                  stroke="currentColor"
                  strokeWidth="1.6"
                  strokeLinecap="round"
                  strokeLinejoin="round"
                />
              </svg>
            </span>
          )}
          <div className={styles.identityText}>
            {performance && !immersive && (
              <ServiceStatus tone="live">{copy.live}</ServiceStatus>
            )}
            <strong>
              {performance ? (
                <Link href={publicPerformanceHref(performance.id)} prefetch={false}>
                  {immersive ? (track?.title ?? performance.title) : performance.title}
                </Link>
              ) : (
                (track?.title ?? copy.title)
              )}
            </strong>
            {performance && (
              <span className={styles.artist}>{performance.artistName}</span>
            )}
          </div>
        </div>
        <div className={styles.timeline}>
          <p className={styles.state} role="status" aria-label={copy.status}>
            {status}
          </p>
          {duration !== undefined && (
            <div className={styles.position}>
              <span>{formatTime(player.livePosition)}</span>
              <progress
                aria-label={copy.position}
                value={Math.min(player.livePosition, duration)}
                max={duration}
              />
              <span>{formatTime(duration)}</span>
            </div>
          )}
        </div>
        <div className={styles.actions}>
          <ServiceButton
            tone="primary"
            className={immersive ? styles.playControl : undefined}
            aria-label={immersive ? action : undefined}
            title={immersive ? action : undefined}
            onClick={shouldPause ? onPause : onStart}
          >
            {immersive ? (
              <svg
                aria-hidden="true"
                width="19"
                height="19"
                viewBox="0 0 24 24"
                fill="none"
              >
                {shouldPause ? (
                  <path
                    d="M9 5v14m6-14v14"
                    stroke="currentColor"
                    strokeWidth="2"
                    strokeLinecap="round"
                  />
                ) : (
                  <path d="M9 5v14l11-7L9 5Z" fill="currentColor" />
                )}
              </svg>
            ) : (
              action
            )}
          </ServiceButton>
          <ServiceButton
            tone="quiet"
            className={immersive ? styles.muteControl : undefined}
            aria-label={immersive ? (muted ? copy.unmute : copy.mute) : undefined}
            title={immersive ? (muted ? copy.unmute : copy.mute) : undefined}
            onClick={onToggleMute}
          >
            {immersive ? (
              <svg
                aria-hidden="true"
                width="18"
                height="18"
                viewBox="0 0 24 24"
                fill="none"
                stroke="currentColor"
                strokeWidth="1.6"
                strokeLinecap="round"
                strokeLinejoin="round"
              >
                <path d="M11 5 6 9H3v6h3l5 4V5Z" />
                {muted ? (
                  <path d="m16 9 5 6m0-6-5 6" />
                ) : (
                  <path d="M15 9a4 4 0 0 1 0 6m3-9a8 8 0 0 1 0 12" />
                )}
              </svg>
            ) : muted ? (
              copy.unmute
            ) : (
              copy.mute
            )}
          </ServiceButton>
          <label className={styles.volume}>
            <span className={immersive ? "sr-only" : undefined}>{copy.volume}</span>
            <input
              type="range"
              min="0"
              max="100"
              value={Math.round(volume * 100)}
              onChange={(event) => onVolume(event.currentTarget.valueAsNumber / 100)}
            />
          </label>
          {voiceBlocked && (
            <ServiceButton
              className={immersive ? styles.extraControl : undefined}
              onClick={onEnableVoice}
            >
              {copy.enableVoice}
            </ServiceButton>
          )}
          {!inVenue && (
            <ServiceLink href="/venue" tone="secondary">
              {copy.venue}
            </ServiceLink>
          )}
          {player.active && (
            <ServiceButton
              tone="quiet"
              className={immersive ? styles.endControl : undefined}
              title={immersive ? copy.end : undefined}
              aria-label={immersive ? copy.end : undefined}
              onClick={onEnd}
            >
              {immersive ? <span aria-hidden="true">■</span> : copy.end}
            </ServiceButton>
          )}
        </div>
        {microphoneEnded && (
          <p role="status" className={styles.notice}>
            {copy.microphoneEnded}
          </p>
        )}
      </div>
    </section>
  );
}
