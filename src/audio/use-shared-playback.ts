"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import type { ShowcasePerformanceView } from "../showcase/types";
import {
  idleListening,
  type ListeningEvent,
  transitionListening,
} from "./listening-state";
import {
  type AudioTrack,
  type ClockSample,
  getPositionGap,
  getSharedPosition,
  isSamePlaybackRun,
  type PlaybackSession,
  sampleClock,
} from "./timeline";

type ConnectionStatus = "connecting" | "connected" | "reconnecting" | "disconnected";
type SessionResponse = {
  track: AudioTrack | null;
  startedAtMs: number | null;
  serverTimeMs: number;
  serverProcessingMs?: number;
  loop?: boolean;
  schedule?: ShowcasePerformanceView[];
};

const POLL_INTERVAL_MS = 1_000;
const REQUEST_TIMEOUT_MS = 1_500;
const MAX_CORRECTION_REQUEST_MS = 350;
const DRIFT_CORRECTION_SECONDS = 0.2;

function mediaPosition(clock: ClockSample) {
  return getSharedPosition(clock, performance.now());
}

function reachedEnd(clock: ClockSample, position: number) {
  return (
    clock.session.loop === false && position >= clock.session.track.durationSeconds
  );
}

function clearSource(audio: HTMLAudioElement | null) {
  if (audio?.hasAttribute("src")) {
    audio.removeAttribute("src");
    audio.load();
  }
}

export function useSharedPlayback(
  sessionUrl = "/api/audio-poc/session",
  { observe = true }: { observe?: boolean } = {},
) {
  const audioRef = useRef<HTMLAudioElement>(null);
  const clockRef = useRef<ClockSample | null>(null);
  const observedAt = useRef(0);
  const lastServerTime = useCallback(() => observedAt.current, []);
  // Interpolate countdowns while the stage is empty. Keep authoritative events on the raw sample.
  const sampledAt = useRef(0);
  const estimatedServerTime = useCallback(
    () =>
      observedAt.current
        ? observedAt.current + performance.now() - sampledAt.current
        : 0,
    [],
  );
  const lastSessionRef = useRef<PlaybackSession | null>(null);
  const loadedSessionRef = useRef<PlaybackSession | null>(null);
  const attemptRef = useRef<symbol | null>(null);
  const refreshRef = useRef<(() => void) | null>(null);
  const stateRef = useRef(idleListening);
  const [state, setState] = useState(idleListening);
  const [connection, setConnection] = useState<ConnectionStatus>("connecting");
  const [track, setTrack] = useState<AudioTrack | null>(null);
  const [mediaSrc, setMediaSrc] = useState<string | null>(null);
  const [position, setPosition] = useState(0);
  const [livePosition, setLivePosition] = useState(0);
  const [schedule, setSchedule] = useState<ShowcasePerformanceView[]>([]);
  const active = state.intent !== "off";
  const enabled = active || observe;
  const getSharedClock = useCallback(() => clockRef.current, []);

  const dispatch = useCallback((event: ListeningEvent) => {
    const next = transitionListening(stateRef.current, event);
    if (next !== stateRef.current) {
      stateRef.current = next;
      setState(next);
    }
  }, []);

  const stopAudio = useCallback(() => {
    attemptRef.current = null;
    const audio = audioRef.current;
    if (audio && !audio.paused) audio.pause();
  }, []);

  const releaseMedia = useCallback(() => {
    stopAudio();
    loadedSessionRef.current = null;
    clearSource(audioRef.current);
    setMediaSrc(null);
    setPosition(0);
  }, [stopAudio]);

  const playbackFailed = useCallback(
    (reason: "blocked" | "error") => {
      if (stateRef.current.intent !== "play" || !loadedSessionRef.current) return;
      stopAudio();
      dispatch(reason);
    },
    [dispatch, stopAudio],
  );

  const playAtSharedPosition = useCallback(() => {
    const audio = audioRef.current;
    const clock = clockRef.current;
    if (!audio || !clock || stateRef.current.intent !== "play") return;

    const target = mediaPosition(clock);
    if (reachedEnd(clock, target)) {
      stopAudio();
      dispatch("waiting");
      return;
    }

    if (!isSamePlaybackRun(loadedSessionRef.current, clock.session)) {
      stopAudio();
      loadedSessionRef.current = clock.session;
      audio.loop = clock.session.loop !== false;
      const source = clock.session.track.src;
      // Own the element's source directly, so a React render cannot assign it a second time.
      if (audio.getAttribute("src") !== source) {
        audio.src = source;
        setMediaSrc(source);
      }
    }
    if (attemptRef.current) return;
    if (audio.error) audio.load();
    audio.currentTime = target;
    dispatch("connect");

    const attempt = Symbol();
    attemptRef.current = attempt;
    // When a clock is already known, this call stays inside the user's gesture.
    void audio.play().then(
      () => {
        if (attemptRef.current !== attempt) return;
        attemptRef.current = null;
        // Decoding and output startup can lag behind loadedmetadata. Correct once
        // when play() resolves, without waiting for the next timeline request.
        const latest = clockRef.current;
        if (
          !latest ||
          audio.paused ||
          audio.seeking ||
          !isSamePlaybackRun(loadedSessionRef.current, latest.session)
        )
          return;
        const now = mediaPosition(latest);
        if (
          !reachedEnd(latest, now) &&
          getPositionGap(
            audio.currentTime,
            now,
            latest.session.track.durationSeconds,
            latest.session.loop !== false,
          ) > DRIFT_CORRECTION_SECONDS
        )
          audio.currentTime = now;
      },
      (error: unknown) => {
        if (attemptRef.current !== attempt) return;
        attemptRef.current = null;
        const name =
          error instanceof DOMException || error instanceof Error ? error.name : "";
        if (name !== "AbortError")
          playbackFailed(name === "NotAllowedError" ? "blocked" : "error");
      },
    );
  }, [dispatch, playbackFailed, stopAudio]);

  const onLoadedMetadata = useCallback(() => {
    const audio = audioRef.current;
    const clock = clockRef.current;
    if (
      !audio ||
      !clock ||
      stateRef.current.intent !== "play" ||
      !isSamePlaybackRun(loadedSessionRef.current, clock.session) ||
      audio.currentSrc !== new URL(clock.session.track.src, document.baseURI).href
    )
      return;
    const target = mediaPosition(clock);
    if (reachedEnd(clock, target)) {
      stopAudio();
      dispatch("waiting");
    } else if (audio.paused && !attemptRef.current) {
      playAtSharedPosition();
    } else if (Math.abs(audio.currentTime - target) > 0.05) {
      audio.currentTime = target;
    }
  }, [dispatch, playAtSharedPosition, stopAudio]);

  useEffect(() => {
    const audio = audioRef.current;
    if (!enabled || !audio) return;

    let request: AbortController | null = null;
    let idleSamples = 0;
    let nextPoll = 0;
    setConnection("connecting");

    function loseConnection(forceStop = false) {
      idleSamples = 0;
      nextPoll = 0;
      setConnection("reconnecting");
      const clock = clockRef.current;
      // A failed timeline poll is not a playback command for a known run.
      if (!forceStop && clock) {
        if (reachedEnd(clock, mediaPosition(clock))) {
          stopAudio();
          dispatch("waiting");
        }
        return;
      }
      clockRef.current = null;
      stopAudio();
      dispatch("connect");
    }

    function goOffline() {
      request?.abort();
      request = null;
      loseConnection(true);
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
        if (request !== controller) return;
        if (!response.ok) {
          loseConnection(response.status === 401 || response.status === 403);
          return;
        }
        const body: SessionResponse = await response.json();
        if (request !== controller) return;
        if (controller.signal.aborted) {
          loseConnection();
          return;
        }
        const receivedAt = performance.now();
        observedAt.current = body.serverTimeMs;
        sampledAt.current = receivedAt;
        const nextSchedule = body.schedule ?? [];
        // Only throttle a confirmed empty stage. User actions bypass the timer.
        idleSamples =
          sessionUrl === "/api/showcase/session" &&
          !body.track &&
          nextSchedule.length === 0
            ? Math.min(6, idleSamples + 1)
            : 0;
        nextPoll =
          idleSamples === 6
            ? sentAt + (document.hidden ? 3.8 : 1.8) * POLL_INTERVAL_MS
            : 0;
        setSchedule((current) =>
          JSON.stringify(current) === JSON.stringify(nextSchedule)
            ? current
            : nextSchedule,
        );
        setConnection("connected");

        if (!body.track || body.startedAtMs === null) {
          if (lastSessionRef.current || loadedSessionRef.current) releaseMedia();
          lastSessionRef.current = null;
          clockRef.current = null;
          setTrack(null);
          setLivePosition(0);
          dispatch("waiting");
          return;
        }

        const session: PlaybackSession = {
          track: body.track,
          startedAtMs: body.startedAtMs,
          serverTimeMs: body.serverTimeMs,
          loop: body.loop,
        };
        const previous = clockRef.current;
        const changed = !isSamePlaybackRun(lastSessionRef.current, session);
        const sampled = sampleClock(
          session,
          sentAt,
          receivedAt,
          body.serverProcessingMs,
        );
        // Retain a good clock through slow responses for the same run, including during navigation.
        const clock =
          !changed && previous && sampled.roundTripMs > MAX_CORRECTION_REQUEST_MS
            ? previous
            : sampled;
        clockRef.current = clock;
        lastSessionRef.current = session;
        setLivePosition(mediaPosition(clock));
        if (changed) {
          setTrack(session.track);
          setPosition(0);
          if (stateRef.current.intent !== "play") releaseMedia();
        }

        if (stateRef.current.intent !== "play") return;
        if (changed || (audio.paused && !audio.ended)) {
          playAtSharedPosition();
          return;
        }
        if (
          !audio.paused &&
          !audio.seeking &&
          audio.readyState >= HTMLMediaElement.HAVE_CURRENT_DATA
        ) {
          const target = mediaPosition(clock);
          const gap = getPositionGap(
            audio.currentTime,
            target,
            session.track.durationSeconds,
            session.loop !== false,
          );
          if (!reachedEnd(clock, target) && gap > DRIFT_CORRECTION_SECONDS)
            audio.currentTime = target;
        }
      } catch {
        if (request === controller) loseConnection();
      } finally {
        window.clearTimeout(timeout);
        if (request === controller) request = null;
      }
    }

    function refresh() {
      void syncSession();
    }

    refreshRef.current = refresh;
    refresh();
    function resume(event: PageTransitionEvent) {
      if (event.persisted) refresh();
    }
    window.addEventListener("pageshow", resume);
    const interval = window.setInterval(() => {
      if (performance.now() >= nextPoll) refresh();
    }, POLL_INTERVAL_MS);
    window.addEventListener("online", refresh);
    window.addEventListener("offline", goOffline);
    document.addEventListener("visibilitychange", refresh);
    if (!navigator.onLine) goOffline();

    return () => {
      window.clearInterval(interval);
      window.removeEventListener("pageshow", resume);
      window.removeEventListener("online", refresh);
      window.removeEventListener("offline", goOffline);
      document.removeEventListener("visibilitychange", refresh);
      request?.abort();
      request = null;
      refreshRef.current = null;
      clockRef.current = null;
    };
  }, [dispatch, enabled, playAtSharedPosition, releaseMedia, sessionUrl, stopAudio]);

  useEffect(() => {
    const audio = audioRef.current;
    return () => {
      attemptRef.current = null;
      audio?.pause();
      clearSource(audio);
    };
  }, []);

  const startListening = useCallback(() => {
    if (stateRef.current.intent === "play") return;
    dispatch("begin");
    if (clockRef.current) playAtSharedPosition();
    else refreshRef.current?.();
  }, [dispatch, playAtSharedPosition]);

  const pause = useCallback(() => {
    dispatch("pause");
    stopAudio();
  }, [dispatch, stopAudio]);

  const endListening = useCallback(() => {
    dispatch("end");
    releaseMedia();
  }, [dispatch, releaseMedia]);

  const toggleListening = useCallback(() => {
    if (stateRef.current.intent === "play") pause();
    else startListening();
  }, [pause, startListening]);

  return {
    audioRef,
    getSharedClock,
    lastServerTime,
    estimatedServerTime,
    track,
    schedule,
    mediaSrc,
    connection: enabled ? connection : ("disconnected" as const),
    playback: state.playback,
    position,
    livePosition,
    active,
    listening: state.intent === "play",
    startListening,
    pause,
    resume: startListening,
    endListening,
    toggleListening,
    onLoadedMetadata,
    onPlaying: () => {
      const clock = clockRef.current;
      if (
        clock &&
        isSamePlaybackRun(loadedSessionRef.current, clock.session) &&
        !audioRef.current?.paused
      ) {
        dispatch("playing");
      }
    },
    onWaiting: () => {
      const clock = clockRef.current;
      if (
        clock &&
        isSamePlaybackRun(loadedSessionRef.current, clock.session) &&
        !audioRef.current?.paused
      ) {
        dispatch("buffering");
      }
    },
    onTimeUpdate: (time: number) => {
      const clock = clockRef.current;
      if (!clock || !isSamePlaybackRun(loadedSessionRef.current, clock.session)) return;
      setPosition(time);
      setLivePosition(mediaPosition(clock));
    },
    onError: () => {
      if (audioRef.current?.error) playbackFailed("error");
    },
  };
}
