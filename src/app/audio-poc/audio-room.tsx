"use client";

import Link from "next/link";
import { useEffect } from "react";
import { useSharedPlayback } from "../../audio/use-shared-playback";
import { audioPocMessages } from "../../i18n/audio-poc-messages";
import { defaultLocale } from "../../i18n/messages";
import { publicShowcaseMessages } from "../../i18n/public-showcase-messages";
import { showcaseMessages } from "../../i18n/showcase-messages";
import type { ShowcasePerformanceView } from "../../showcase/types";
import { usePlaybackAccess, useShowcasePlayer } from "../playback/showcase-player";
import { PerformanceArtwork, ServiceLink } from "../service-ui";
import { publicPerformanceHref } from "../showcases/public-schedule-links";
import styles from "./audio-room.module.css";

const copy = audioPocMessages[defaultLocale];
const showcaseCopy = showcaseMessages[defaultLocale];
const relativeTime = new Intl.NumberFormat(defaultLocale, {
  style: "unit",
  unit: "second",
  unitDisplay: "short",
  minimumFractionDigits: 2,
  maximumFractionDigits: 2,
});
const timeOfDay = new Intl.DateTimeFormat(defaultLocale, {
  hour: "numeric",
  minute: "2-digit",
});

function TrackHeading({
  title,
  sessionLabel,
  description,
  performance,
}: {
  title: string;
  sessionLabel: string;
  description: string;
  performance?: ShowcasePerformanceView | null;
}) {
  return (
    <div className={styles.track}>
      <p className={styles.sessionLabel}>{sessionLabel}</p>
      <div className={styles.trackTitle}>
        {performance && (
          <PerformanceArtwork performance={performance} className={styles.currentArt} />
        )}
        <h2 id="session-track">
          {performance ? (
            <Link href={publicPerformanceHref(performance.id)} prefetch={false}>
              {title}
            </Link>
          ) : (
            title
          )}
        </h2>
      </div>
      <p>{description}</p>
    </div>
  );
}

function RoomStatus({
  player,
  showcase = false,
}: {
  player: Pick<
    ReturnType<typeof useSharedPlayback>,
    "connection" | "playback" | "track"
  >;
  showcase?: boolean;
}) {
  return (
    <dl className={styles.statuses}>
      <div>
        <dt>{copy.connectionLabel}</dt>
        <dd
          role="status"
          className={styles.connection}
          data-connection={player.connection}
        >
          {copy.connection[player.connection]}
        </dd>
      </div>
      <div>
        <dt>{copy.playbackLabel}</dt>
        <dd aria-live="polite">
          {showcase && !player.track
            ? showcaseCopy.waiting
            : copy.playback[player.playback]}
        </dd>
      </div>
    </dl>
  );
}

function DemoRoom() {
  const player = useSharedPlayback("/api/audio-poc/session");
  const { startAlternate, releaseAlternate } = usePlaybackAccess();
  const { endListening } = player;
  const retry = player.playback === "blocked" || player.playback === "error";
  const buttonLabel = retry ? copy.retry : player.listening ? copy.pause : copy.join;

  useEffect(
    () => () => releaseAlternate(endListening),
    [endListening, releaseAlternate],
  );

  function toggleDemo() {
    if (player.listening && !retry) {
      player.pause();
      releaseAlternate(endListening);
    } else {
      startAlternate("demo", endListening);
      if (player.active) player.resume();
      else player.startListening();
    }
  }

  return (
    <section className={styles.player} aria-labelledby="session-track" data-mode="demo">
      <TrackHeading
        title={player.track?.title ?? copy.trackLoading}
        sessionLabel={copy.sessionLabel}
        description={copy.trackDescription}
      />

      <div className={styles.playerBody}>
        {/* biome-ignore lint/a11y/useMediaCaption: The original test track is instrumental. */}
        <audio
          ref={player.audioRef}
          data-playback-engine="demo"
          preload="auto"
          loop
          onLoadedMetadata={player.onLoadedMetadata}
          onPlaying={player.onPlaying}
          onWaiting={player.onWaiting}
          onError={player.onError}
          onTimeUpdate={(event) => player.onTimeUpdate(event.currentTarget.currentTime)}
        />

        <RoomStatus player={player} />

        <div className={styles.progress}>
          <div className={styles.position}>
            <span>{copy.position}</span>
            <span>
              {relativeTime.format(player.position)}
              {player.track &&
                ` / ${relativeTime.format(player.track.durationSeconds)}`}
            </span>
          </div>
          <progress
            aria-label={copy.position}
            value={player.position}
            max={player.track?.durationSeconds ?? 1}
          />
        </div>

        <div className={styles.controls}>
          <button
            type="button"
            className={styles.playButton}
            disabled={
              !player.listening && (player.connection !== "connected" || !player.track)
            }
            onClick={toggleDemo}
          >
            {buttonLabel}
          </button>
          <label className={styles.volume}>
            <span>{copy.volume}</span>
            <input
              type="range"
              min="0"
              max="100"
              defaultValue="100"
              onChange={(event) => {
                if (player.audioRef.current) {
                  player.audioRef.current.volume =
                    event.currentTarget.valueAsNumber / 100;
                }
              }}
            />
          </label>
        </div>
      </div>
    </section>
  );
}

function ShowcaseRoom() {
  const { player, currentPerformance, live } = useShowcasePlayer();
  const voiceStatus = {
    waiting: showcaseCopy.audienceVoiceWaiting,
    connecting: showcaseCopy.audienceVoiceConnecting,
    live: showcaseCopy.audienceVoiceLive,
    blocked: showcaseCopy.audienceVoiceBlocked,
    error: showcaseCopy.audienceVoiceError,
  }[live.voice];
  const microphoneStatus = {
    idle: showcaseCopy.audienceVoiceWaiting,
    requesting: showcaseCopy.microphoneRequesting,
    live: showcaseCopy.microphoneLive,
    error: showcaseCopy.microphoneError,
  }[live.microphone];

  return (
    <section
      className={styles.player}
      aria-labelledby="session-track"
      data-mode="showcase"
    >
      <TrackHeading
        title={player.track?.title ?? showcaseCopy.noLivePerformance}
        sessionLabel={showcaseCopy.sessionLabel}
        description={showcaseCopy.description}
        performance={currentPerformance}
      />

      <div className={styles.playerBody}>
        <RoomStatus player={player} showcase />

        {currentPerformance && (
          <section className={styles.livePanel} aria-labelledby="live-voice-title">
            <div className={styles.liveHeading}>
              <div>
                <p className={styles.liveEyebrow}>LIVE</p>
                <h3 id="live-voice-title">{showcaseCopy.liveVoiceTitle}</h3>
              </div>
              <span data-connected={live.transportConnected}>
                {live.transportConnected
                  ? copy.connection.connected
                  : copy.connection.reconnecting}
              </span>
            </div>

            {live.isPerformer ? (
              <div className={styles.voiceControls}>
                <p>{showcaseCopy.performerLive}</p>
                <p className={styles.liveHint}>{showcaseCopy.headphoneHint}</p>
                <p className={styles.liveHint}>{showcaseCopy.microphoneLeaveHint}</p>
                <button
                  type="button"
                  className={styles.playButton}
                  disabled={
                    live.microphone === "requesting" ||
                    (!live.transportConnected && live.microphone !== "live")
                  }
                  onClick={() =>
                    live.microphone === "live"
                      ? live.stopMicrophone()
                      : void live.startMicrophone()
                  }
                >
                  {live.microphone === "live"
                    ? showcaseCopy.microphoneStop
                    : showcaseCopy.microphoneStart}
                </button>
                <p role="status">{microphoneStatus}</p>
              </div>
            ) : (
              <div className={styles.voiceControls}>
                <p role="status">
                  {player.active ? voiceStatus : showcaseCopy.audienceJoinHint}
                </p>
              </div>
            )}

            <div className={styles.reactions}>
              <h4>{showcaseCopy.reactions}</h4>
              <div>
                {(["clap", "heart", "fire"] as const).map((reaction) => (
                  <button
                    type="button"
                    key={reaction}
                    onClick={() => live.sendReaction(reaction)}
                    disabled={!live.transportConnected}
                  >
                    {reaction === "clap" ? "👏" : reaction === "heart" ? "♥" : "🔥"}
                    <span>{showcaseCopy.reaction[reaction]}</span>
                    <strong>{live.reactions[reaction]}</strong>
                  </button>
                ))}
              </div>
              <p aria-live="polite" className={styles.liveHint}>
                {live.lastReaction &&
                  `${live.lastReaction.displayName} · ${showcaseCopy.reaction[live.lastReaction.reaction]}`}
              </p>
            </div>
          </section>
        )}

        <section className={styles.schedule} aria-labelledby="showcase-schedule">
          <h3 id="showcase-schedule">{showcaseCopy.schedule}</h3>
          <ServiceLink href="/showcases" tone="quiet">
            {publicShowcaseMessages[defaultLocale].title}
          </ServiceLink>
          {player.schedule.length === 0 ? (
            <p>{showcaseCopy.empty}</p>
          ) : (
            <ol>
              {player.schedule.map((performance) => (
                <li key={performance.id} data-status={performance.status}>
                  <time dateTime={performance.startsAt}>
                    {timeOfDay.format(new Date(performance.startsAt))}
                  </time>
                  <div className={styles.scheduleEntry}>
                    <PerformanceArtwork
                      performance={performance}
                      className={styles.scheduleArt}
                    />
                    <span>
                      <strong>{performance.artistName}</strong>
                      {" · "}
                      <Link
                        href={publicPerformanceHref(performance.id)}
                        prefetch={false}
                      >
                        {performance.title}
                      </Link>
                    </span>
                  </div>
                  <span className={styles.scheduleStatus}>
                    {showcaseCopy.status[performance.status]}
                  </span>
                </li>
              ))}
            </ol>
          )}
        </section>
      </div>
    </section>
  );
}

export default function AudioRoom({ mode = "demo" }: { mode?: "demo" | "showcase" }) {
  return mode === "showcase" ? <ShowcaseRoom /> : <DemoRoom />;
}
