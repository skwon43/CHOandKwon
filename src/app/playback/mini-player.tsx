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
      className={styles.dock}
      aria-label={copy.title}
      data-player="showcase"
      data-playback={player.playback}
      data-connection={player.connection}
    >
      <div className={styles.dockInner}>
        <div className={styles.identity}>
          {performance && (
            <PerformanceArtwork performance={performance} className={styles.cover} />
          )}
          <div className={styles.identityText}>
            {performance && <ServiceStatus tone="live">{copy.live}</ServiceStatus>}
            <strong>
              {performance ? (
                <Link href={publicPerformanceHref(performance.id)} prefetch={false}>
                  {performance.title}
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
          <ServiceButton tone="primary" onClick={shouldPause ? onPause : onStart}>
            {action}
          </ServiceButton>
          <ServiceButton tone="quiet" onClick={onToggleMute}>
            {muted ? copy.unmute : copy.mute}
          </ServiceButton>
          <label className={styles.volume}>
            <span>{copy.volume}</span>
            <input
              type="range"
              min="0"
              max="100"
              value={Math.round(volume * 100)}
              onChange={(event) => onVolume(event.currentTarget.valueAsNumber / 100)}
            />
          </label>
          {voiceBlocked && (
            <ServiceButton onClick={onEnableVoice}>{copy.enableVoice}</ServiceButton>
          )}
          {!inVenue && (
            <ServiceLink href="/venue" tone="secondary">
              {copy.venue}
            </ServiceLink>
          )}
          {player.active && (
            <ServiceButton tone="quiet" onClick={onEnd}>
              {copy.end}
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
