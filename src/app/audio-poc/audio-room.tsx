"use client";

import { useSharedPlayback } from "../../audio/use-shared-playback";
import { audioPocMessages } from "../../i18n/audio-poc-messages";
import { defaultLocale } from "../../i18n/messages";
import { showcaseMessages } from "../../i18n/showcase-messages";
import { useLivePerformance } from "../../showcase/use-live-performance";
import { PerformanceArtwork } from "../service-ui";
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

export default function AudioRoom({ mode = "demo" }: { mode?: "demo" | "showcase" }) {
  const isShowcase = mode === "showcase";
  const player = useSharedPlayback(
    isShowcase ? "/api/showcase/session" : "/api/audio-poc/session",
  );
  const buttonLabel = player.listening
    ? copy.pause
    : player.playback === "error"
      ? copy.retry
      : copy.join;
  const currentPerformance =
    isShowcase && player.track
      ? (player.schedule.find((entry) => entry.id === player.track?.id) ?? null)
      : null;
  const live = useLivePerformance(
    currentPerformance?.id ?? null,
    currentPerformance?.artistPublicId ?? null,
  );
  const voiceStatus =
    live.voice === "connecting"
      ? showcaseCopy.audienceVoiceConnecting
      : live.voice === "live"
        ? showcaseCopy.audienceVoiceLive
        : live.voice === "blocked"
          ? showcaseCopy.audienceVoiceBlocked
          : live.voice === "error"
            ? showcaseCopy.audienceVoiceError
            : showcaseCopy.audienceVoiceWaiting;

  return (
    <section className={styles.player} aria-labelledby="session-track" data-mode={mode}>
      <div className={styles.track}>
        <p className={styles.sessionLabel}>
          {isShowcase ? showcaseCopy.sessionLabel : copy.sessionLabel}
        </p>
        <div className={styles.trackTitle}>
          {currentPerformance && (
            <PerformanceArtwork
              performance={currentPerformance}
              className={styles.currentArt}
            />
          )}
          <h2 id="session-track">
            {player.track?.title ??
              (isShowcase ? showcaseCopy.noLivePerformance : copy.trackLoading)}
          </h2>
        </div>
        <p>{isShowcase ? showcaseCopy.description : copy.trackDescription}</p>
      </div>

      <div className={styles.playerBody}>
        {/* biome-ignore lint/a11y/useMediaCaption: The original test track is instrumental. */}
        <audio
          ref={player.audioRef}
          src={player.track?.src}
          preload="auto"
          loop={!isShowcase}
          onPlaying={player.onPlaying}
          onWaiting={player.onWaiting}
          onError={player.onError}
          onTimeUpdate={(event) => player.onTimeUpdate(event.currentTarget.currentTime)}
        />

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
              {isShowcase && !player.track
                ? showcaseCopy.waiting
                : copy.playback[player.playback]}
            </dd>
          </div>
        </dl>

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
            onClick={player.toggleListening}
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

        {isShowcase && currentPerformance && (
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
                <button
                  type="button"
                  className={styles.playButton}
                  disabled={live.microphone === "requesting"}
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
                <p role="status">
                  {live.microphone === "requesting"
                    ? showcaseCopy.microphoneRequesting
                    : live.microphone === "live"
                      ? showcaseCopy.microphoneLive
                      : live.microphone === "error"
                        ? showcaseCopy.microphoneError
                        : showcaseCopy.audienceVoiceWaiting}
                </p>
              </div>
            ) : (
              <div className={styles.voiceControls}>
                {/* biome-ignore lint/a11y/useMediaCaption: Live artist speech has no generated caption track in this POC. */}
                <audio ref={live.remoteAudioRef} autoPlay controls />
                <p role="status">{voiceStatus}</p>
                {live.voice === "blocked" && (
                  <button
                    type="button"
                    className={styles.playButton}
                    onClick={live.enableVoice}
                  >
                    {showcaseCopy.enableVoice}
                  </button>
                )}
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

        {isShowcase && (
          <section className={styles.schedule} aria-labelledby="showcase-schedule">
            <h3 id="showcase-schedule">{showcaseCopy.schedule}</h3>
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
                        {performance.title}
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
        )}
      </div>
    </section>
  );
}
