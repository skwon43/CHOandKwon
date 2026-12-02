"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import {
  type AudioTrack,
  type ClockSample,
  getPositionGap,
  getSharedPosition,
  type PlaybackSession,
  sampleClock,
} from "./timeline";
import type { ShowcasePerformanceView } from "../showcase/types";

type ConnectionStatus = "connecting" | "connected" | "reconnecting";
type PlaybackStatus = "idle" | "joining" | "playing" | "buffering" | "error";
type SessionResponse = {
  track: AudioTrack | null;
  startedAtMs: number | null;
  serverTimeMs: number;
  loop?: boolean;
  schedule?: ShowcasePerformanceView[];
};

const POLL_INTERVAL_MS = 1_000;
const REQUEST_TIMEOUT_MS = 1_500;
const DRIFT_CORRECTION_SECONDS = 0.2;

export function useSharedPlayback(sessionUrl = "/api/audio-poc/session") {
  const audioRef = useRef<HTMLAudioElement>(null);
  const clockRef = useRef<ClockSample | null>(null);
  const wantsPlayback = useRef(false);
  const [connection, setConnection] = useState<ConnectionStatus>("connecting");
  const [playback, setPlayback] = useState<PlaybackStatus>("idle");
  const [track, setTrack] = useState<AudioTrack | null>(null);
  const [position, setPosition] = useState(0);
  const [schedule, setSchedule] = useState<ShowcasePerformanceView[]>([]);

  const playbackFailed = useCallback(() => {
    if (clockRef.current && wantsPlayback.current) {
      wantsPlayback.current = false;
      setPlayback("error");
    }
  }, []);

  const playAtSharedPosition = useCallback(() => {
    const audio = audioRef.current;
    const clock = clockRef.current;
    if (!audio || !clock) return;

    if (audio.error) audio.load();
    audio.currentTime = getSharedPosition(clock, performance.now());
    setPlayback("joining");

    // On the first join, play() runs inside the listener's click or key gesture.
    void audio.play().catch((error: unknown) => {
      if (error instanceof DOMException && error.name === "AbortError") return;
      playbackFailed();
    });
  }, [playbackFailed]);

  useEffect(() => {
    const audio = audioRef.current;
    if (!audio) return;

    let request: AbortController | null = null;

    function loseConnection() {
      clockRef.current = null;
      audio?.pause();
      setConnection("reconnecting");
      if (wantsPlayback.current) setPlayback("joining");
    }

    function goOffline() {
      request?.abort();
      request = null;
      loseConnection();
    }

    async function syncSession() {
      if (request || !audio || !navigator.onLine) return;

      const controller = new AbortController();
      request = controller;
      const timeout = window.setTimeout(() => controller.abort(), REQUEST_TIMEOUT_MS);

      try {
        const sentAt = performance.now();
        const response = await fetch(sessionUrl, {
          cache: "no-store",
          signal: controller.signal,
        });
        if (!response.ok) throw new Error("Session request failed");
        const responseBody: SessionResponse = await response.json();
        if (request !== controller) return;

        const nextSchedule = responseBody.schedule ?? [];
        setSchedule((current) =>
          JSON.stringify(current) === JSON.stringify(nextSchedule)
            ? current
            : nextSchedule,
        );
        if (!responseBody.track || responseBody.startedAtMs === null) {
          clockRef.current = null;
          audio.pause();
          setTrack(null);
          setConnection("connected");
          setPlayback(wantsPlayback.current ? "joining" : "idle");
          return;
        }

        const session: PlaybackSession = {
          track: responseBody.track,
          startedAtMs: responseBody.startedAtMs,
          serverTimeMs: responseBody.serverTimeMs,
          loop: responseBody.loop,
        };
        const clock = sampleClock(session, sentAt, performance.now());
        const previousClock = clockRef.current;
        clockRef.current = clock;
        const trackChanged =
          !previousClock || previousClock.session.track.id !== session.track.id;
        if (trackChanged) {
          setTrack(session.track);
          if (previousClock && wantsPlayback.current) audio.pause();
        }
        setConnection("connected");

        if (!wantsPlayback.current) return;
        if (trackChanged) return;
        if (audio.paused) {
          playAtSharedPosition();
        } else if (
          !audio.seeking &&
          audio.readyState >= HTMLMediaElement.HAVE_CURRENT_DATA
        ) {
          const target = getSharedPosition(clock, performance.now());
          const gap = getPositionGap(
            audio.currentTime,
            target,
            session.track.durationSeconds,
          );
          if (gap > DRIFT_CORRECTION_SECONDS) audio.currentTime = target;
        }
      } catch {
        if (request === controller) loseConnection();
      } finally {
        window.clearTimeout(timeout);
        if (request === controller) request = null;
      }
    }

    void syncSession();
    const interval = window.setInterval(syncSession, POLL_INTERVAL_MS);
    window.addEventListener("online", syncSession);
    window.addEventListener("offline", goOffline);
    document.addEventListener("visibilitychange", syncSession);
    if (!navigator.onLine) goOffline();

    return () => {
      window.clearInterval(interval);
      window.removeEventListener("online", syncSession);
      window.removeEventListener("offline", goOffline);
      document.removeEventListener("visibilitychange", syncSession);
      request?.abort();
      request = null;
      clockRef.current = null;
      audio.pause();
    };
  }, [playAtSharedPosition, sessionUrl]);

  useEffect(() => {
    const audio = audioRef.current;
    const clock = clockRef.current;
    const activeTrack = track;
    if (
      !audio ||
      !activeTrack ||
      !wantsPlayback.current ||
      clock?.session.track.id !== activeTrack.id
    )
      return;
    const activeTrackId = activeTrack.id;
    const activeTrackSource = activeTrack.src;

    function syncAndPlay() {
      const currentClock = clockRef.current;
      if (
        !audio ||
        !currentClock ||
        currentClock.session.track.id !== activeTrackId ||
        !wantsPlayback.current
      )
        return;
      audio.currentTime = getSharedPosition(currentClock, performance.now());
      setPlayback("joining");
      void audio.play().catch((error: unknown) => {
        if (error instanceof DOMException && error.name === "AbortError") return;
        playbackFailed();
      });
    }

    const source = new URL(activeTrackSource, document.baseURI).href;
    if (
      audio.readyState >= HTMLMediaElement.HAVE_METADATA &&
      audio.currentSrc === source
    ) {
      syncAndPlay();
      return;
    }
    audio.addEventListener("loadedmetadata", syncAndPlay, { once: true });
    return () => audio.removeEventListener("loadedmetadata", syncAndPlay);
  }, [playbackFailed, track]);

  const listening = playback !== "idle" && playback !== "error";

  function toggleListening() {
    if (wantsPlayback.current) {
      wantsPlayback.current = false;
      audioRef.current?.pause();
      setPlayback("idle");
    } else if (clockRef.current) {
      wantsPlayback.current = true;
      playAtSharedPosition();
    }
  }

  return {
    audioRef,
    track,
    schedule,
    connection,
    playback,
    position,
    listening,
    toggleListening,
    onPlaying: () => {
      if (wantsPlayback.current && clockRef.current) setPlayback("playing");
    },
    onWaiting: () => {
      if (wantsPlayback.current && clockRef.current) setPlayback("buffering");
    },
    onTimeUpdate: (time: number) => setPosition(time),
    onError: playbackFailed,
  };
}
