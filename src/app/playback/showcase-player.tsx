"use client";

import { usePathname } from "next/navigation";
import {
  createContext,
  type ReactNode,
  useCallback,
  useContext,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
} from "react";
import { createPortal } from "react-dom";
import {
  keepsVoiceDuringPause,
  type ListenerMix,
  listenerBalance,
  liveBalance,
  playbackLevels,
} from "../../audio/listener-mix";
import { useSharedPlayback } from "../../audio/use-shared-playback";
import { useVocalActivity } from "../../audio/use-vocal-activity";
import { vocalTiming } from "../../audio/vocal-activity";
import { authClient } from "../../auth/client";
import type { ShowcasePerformanceView } from "../../showcase/types";
import { useLivePerformance } from "../../showcase/use-live-performance";
import { FollowAlert, useFollowAlert } from "./follow-alert";
import { MiniPlayer } from "./mini-player";
import { SetReminder } from "./set-reminder";
import styles from "./showcase-player.module.css";

function applyVolume(audio: HTMLAudioElement, gain: number) {
  try {
    audio.volume = gain;
    return Math.abs(audio.volume - gain) < 0.001;
  } catch {
    return false;
  }
}

type AlternateKind = "demo" | "preview";
type Alternate = { kind: AlternateKind; stop: () => void };
type PlaybackAccess = {
  hasLiveSession: boolean;
  startAlternate: (kind: AlternateKind, stop: () => void) => void;
  releaseAlternate: (stop: () => void) => void;
  ownsAlternate: (stop: () => void) => boolean;
  resetForAuth: () => void;
};

type ShowcasePlayer = PlaybackAccess & {
  player: ReturnType<typeof useSharedPlayback>;
  live: ReturnType<typeof useLivePerformance>;
  currentPerformance: ShowcasePerformanceView | null;
  followAlert: ReturnType<typeof useFollowAlert>;
  listen: () => void;
  mix: ListenerMix;
  automaticMix: boolean;
  sensitivity: "soft" | "normal" | "loud";
  setSensitivity: (v: "soft" | "normal" | "loud") => void;
  release: number;
  setRelease: (v: number) => void;
  vocalActivity: ReturnType<typeof useVocalActivity>;
  voiceWhilePaused: boolean;
  setMix: (levels: ListenerMix | null) => void;
  masterMuted: boolean;
  masterVolume: number;
  deviceVolumeOnly: boolean;
  setVenueGain: (gain: number) => void;
  setVenueDockTarget: (element: HTMLDivElement | null) => void;
};

const ShowcaseContext = createContext<ShowcasePlayer | null>(null);
const PlaybackAccessContext = createContext<PlaybackAccess | null>(null);

export function useShowcasePlayer() {
  const player = useContext(ShowcaseContext);
  if (!player)
    throw new Error("The showcase player must be mounted in the root layout.");
  return player;
}

export function usePlaybackAccess() {
  const access = useContext(PlaybackAccessContext);
  if (!access) throw new Error("Playback access requires the root showcase player.");
  return access;
}

export function ShowcasePlayerProvider({ children }: { children: ReactNode }) {
  const pathname = usePathname();
  const inVenue = pathname === "/venue";
  const session = authClient.useSession();
  const identity = session.data?.user.id ?? (session.isPending ? undefined : null);
  const previousIdentity = useRef<string | null | undefined>(undefined);
  const player = useSharedPlayback("/api/showcase/session", {
    observe: inVenue || pathname === "/listen",
  });
  const currentPerformance =
    player.connection === "disconnected"
      ? null
      : (player.schedule.find((performance) => performance.id === player.track?.id) ??
        null);
  const followAlert = useFollowAlert(
    identity,
    inVenue || player.active,
    player.connection === "connected" ? currentPerformance?.id : undefined,
  );
  const [venueGain, setVenueGain] = useState(1);
  const [volume, setVolume] = useState(1);
  const [muted, setMuted] = useState(false);
  const [personalMix, setPersonalMix] = useState<{
    performanceId: string;
    levels: ListenerMix;
  } | null>(null);
  const [sensitivity, setSensitivity] = useState<"soft" | "normal" | "loud">("normal");
  const [release, setRelease] = useState<number>(vocalTiming.releaseMs);
  const [deviceVolumeOnly, setDeviceVolumeOnly] = useState(false);
  const selectedMix =
    personalMix && personalMix.performanceId === currentPerformance?.id
      ? personalMix.levels
      : null;
  const [pausedFor, setPausedFor] = useState<string | null>(null);
  const distance = inVenue ? venueGain : 1;
  const alternate = useRef<Alternate | null>(null);
  const [alternateKind, setAlternateKind] = useState<AlternateKind | null>(null);
  const [returnPending, setReturnPending] = useState(false);
  const shell = useRef<HTMLDivElement>(null);
  const dock = useRef<HTMLElement>(null);
  const [venueDockTarget, setVenueDockTarget] = useState<HTMLDivElement | null>(null);
  const immersiveDock = inVenue ? venueDockTarget : null;
  const showDock = !immersiveDock && (pathname !== "/audio-poc" || player.active);
  const backingPaused = keepsVoiceDuringPause(
    player.playback,
    currentPerformance?.id,
    pausedFor,
    returnPending,
  );
  const audible =
    player.active &&
    (player.listening || backingPaused) &&
    player.connection === "connected" &&
    !muted &&
    volume * distance > 0 &&
    selectedMix?.voice !== 0 &&
    !returnPending &&
    !alternateKind;
  const live = useLivePerformance(
    currentPerformance?.id ?? null,
    currentPerformance?.artistPublicId ?? null,
    {
      receiveVoice: player.active,
      allowMicrophone: inVenue,
      audible,
      identityKey: identity ?? "guest",
    },
  );

  const liveVocal = live.voice === "live" && !live.isPerformer && !!currentPerformance;
  const vocalActivity = useVocalActivity(
    liveVocal && audible && !selectedMix && !deviceVolumeOnly ? live.voiceStream : null,
    sensitivity,
  );
  const mix = listenerBalance(
    selectedMix,
    vocalActivity === "voiced",
    deviceVolumeOnly,
  );
  const levels = playbackLevels(volume, distance, mix);
  const automaticBalance = mix === liveBalance;
  const previousBalance = useRef(false);
  const voiceWhilePaused = backingPaused && audible && liveVocal;

  const stopAlternate = useCallback(() => {
    const current = alternate.current;
    alternate.current = null;
    setAlternateKind(null);
    current?.stop();
  }, []);

  const quietVoice = useCallback(() => {
    if (live.remoteAudioRef.current) live.remoteAudioRef.current.muted = true;
  }, [live.remoteAudioRef]);

  const end = useCallback(() => {
    quietVoice();
    stopAlternate();
    setReturnPending(false);
    setPausedFor(null);
    setPersonalMix(null);
    player.endListening();
  }, [player.endListening, quietVoice, stopAlternate]);

  const resetForAuth = useCallback(() => {
    setSensitivity("normal");
    setRelease(vocalTiming.releaseMs);
    live.stopMicrophone();
    end();
  }, [end, live.stopMicrophone]);

  useEffect(() => {
    if (identity === undefined) return;
    const previous = previousIdentity.current;
    previousIdentity.current = identity;
    if (previous !== undefined && previous !== identity) resetForAuth();
  }, [identity, resetForAuth]);

  const startAlternate = useCallback(
    (kind: AlternateKind, stop: () => void) => {
      quietVoice();
      if (alternate.current?.stop !== stop) stopAlternate();
      if (player.active) {
        setPausedFor(null);
        player.pause();
        setReturnPending(true);
      }
      alternate.current = { kind, stop };
      setAlternateKind(kind);
    },
    [player.active, player.pause, quietVoice, stopAlternate],
  );

  const releaseAlternate = useCallback((stop: () => void) => {
    if (alternate.current?.stop !== stop) return;
    alternate.current = null;
    setAlternateKind(null);
  }, []);

  const ownsAlternate = useCallback(
    (stop: () => void) => alternate.current?.stop === stop,
    [],
  );

  const access = useMemo<PlaybackAccess>(
    () => ({
      hasLiveSession: player.active,
      startAlternate,
      releaseAlternate,
      ownsAlternate,
      resetForAuth,
    }),
    [player.active, startAlternate, releaseAlternate, ownsAlternate, resetForAuth],
  );

  useLayoutEffect(() => {
    const track = player.audioRef.current;
    const voice = live.remoteAudioRef.current;
    if (!track || !voice) return;
    // A short ramp only on automatic transitions. A fader or mute is immediate.
    const transition = previousBalance.current !== automaticBalance;
    previousBalance.current = automaticBalance;
    if (!applyVolume(voice, levels.voice)) setDeviceVolumeOnly(true);
    const target = levels.track;
    if (!transition || selectedMix || track.paused || !target || document.hidden) {
      if (!applyVolume(track, target)) setDeviceVolumeOnly(true);
      return;
    }
    const from = track.volume;
    const start = performance.now();
    const duration = automaticBalance ? vocalTiming.attackMs : release;
    let frame = 0;
    const step = (now: number) => {
      const elapsed = Math.max(0, now - start);
      const fraction = Math.min(1, elapsed / duration);
      if (!applyVolume(track, from + (target - from) * fraction)) {
        setDeviceVolumeOnly(true);
        return;
      }
      if (fraction < 1) frame = window.setTimeout(() => step(performance.now()), 16);
    };
    frame = window.setTimeout(() => step(performance.now()), 16);
    return () => window.clearTimeout(frame);
  }, [
    player.audioRef,
    live.remoteAudioRef,
    levels.track,
    levels.voice,
    automaticBalance,
    release,
    selectedMix,
  ]);

  useEffect(() => {
    const target = dock.current;
    const wrapper = shell.current;
    if (!showDock || !target || !wrapper) return;
    const update = () =>
      wrapper.style.setProperty("--showcase-dock-size", `${target.offsetHeight}px`);
    const observer = new ResizeObserver(update);
    update();
    observer.observe(target);
    return () => observer.disconnect();
  }, [showDock]);

  function start() {
    setPausedFor(null);
    stopAlternate();
    setReturnPending(false);
    if (player.active) {
      if (
        !muted &&
        levels.voice > 0 &&
        player.connection === "connected" &&
        live.remoteAudioRef.current
      ) {
        live.remoteAudioRef.current.muted = false;
        live.enableVoice();
      }
      player.resume();
    } else player.startListening();
  }

  function pause() {
    setPausedFor(liveVocal && currentPerformance ? currentPerformance.id : null);
    player.pause();
  }

  const playerControls = (
    <MiniPlayer
      dockRef={dock}
      player={player}
      performance={currentPerformance}
      inVenue={inVenue}
      immersive={Boolean(immersiveDock)}
      alternateKind={alternateKind}
      returnPending={returnPending}
      volume={volume}
      muted={muted || volume === 0}
      backingControl={liveVocal || backingPaused}
      voiceWhilePaused={voiceWhilePaused}
      voiceBlocked={live.voice === "blocked" && audible}
      microphoneEnded={live.microphoneStoppedOnLeave}
      onStart={start}
      onPause={pause}
      onEnd={end}
      onEnableVoice={live.enableVoice}
      onVolume={(next) => {
        setVolume(next);
        if (next > 0) setMuted(false);
      }}
      onToggleMute={() => {
        if (volume === 0) setVolume(1);
        setMuted(volume === 0 ? false : !muted);
      }}
    />
  );

  return (
    <PlaybackAccessContext.Provider value={access}>
      <ShowcaseContext.Provider
        value={{
          ...access,
          listen: start,
          mix,
          automaticMix: !selectedMix,
          sensitivity,
          setSensitivity,
          release,
          setRelease,
          vocalActivity,
          voiceWhilePaused,
          masterMuted: muted || volume === 0,
          masterVolume: volume,
          deviceVolumeOnly,
          setMix: (levels) => {
            if (currentPerformance && !live.isPerformer && player.active) {
              setPersonalMix(
                levels ? { performanceId: currentPerformance.id, levels } : null,
              );
            }
          },
          player,
          live,
          currentPerformance,
          followAlert,
          setVenueDockTarget,
          setVenueGain,
        }}
      >
        <div ref={shell} className={showDock ? styles.withDock : undefined}>
          {children}
          {!inVenue && <FollowAlert alert={followAlert} />}
          {!inVenue && !currentPerformance && !followAlert.notice && <SetReminder />}
          <audio
            ref={player.audioRef}
            data-playback-engine="showcase"
            data-performance-id={currentPerformance?.id}
            data-listening={player.active}
            preload="auto"
            muted={muted || levels.track === 0}
            onLoadedMetadata={player.onLoadedMetadata}
            onPlaying={player.onPlaying}
            onWaiting={player.onWaiting}
            onError={player.onError}
            onTimeUpdate={(event) =>
              player.onTimeUpdate(event.currentTarget.currentTime)
            }
          />
          <audio
            ref={live.remoteAudioRef}
            data-playback-engine="voice"
            muted={!audible}
          />
          {immersiveDock
            ? createPortal(playerControls, immersiveDock)
            : showDock && playerControls}
        </div>
      </ShowcaseContext.Provider>
    </PlaybackAccessContext.Provider>
  );
}
