"use client";

import { useProgress } from "../tracks/studio-guide";
import dynamic from "next/dynamic";
import { useCallback, useEffect, useRef, useState } from "react";
import { label } from "../../i18n/launch";
import { defaultLocale } from "../../i18n/messages";
import { playerMessages } from "../../i18n/player-messages";
import { ServiceButton, ServiceNotice } from "../service-ui";
import { usePlaybackAccess } from "./showcase-player";
import styles from "./showcase-player.module.css";

const copy = playerMessages[defaultLocale];
const MicCheck = dynamic(
  () => import("../audio-poc/audio-room").then((m) => m.MicCheck),
  { ssr: false },
);

function Rehearsal({ audio }: { audio: HTMLAudioElement }) {
  const [count, setCount] = useState(0);
  const [blocked, setBlocked] = useState(false);
  useEffect(() => {
    if (!count) return;
    const cancel = () => setCount(0);
    audio.addEventListener("play", cancel);
    document.addEventListener("visibilitychange", cancel);
    const timer = window.setTimeout(() => {
      if (document.hidden) return cancel();
      if (count > 1) return setCount(count - 1);
      cancel();
      if (audio.isConnected && audio.hasAttribute("src")) {
        audio.currentTime = 0;
        void audio.play().catch(() => setBlocked(true));
      }
    }, 1000);
    return () => {
      window.clearTimeout(timer);
      audio.removeEventListener("play", cancel);
      document.removeEventListener("visibilitychange", cancel);
    };
  }, [audio, count]);
  return (
    <section data-testid="rehearsal" className={styles.rehearsal}>
      <h3>{label("Private rehearsal", "비공개 리허설", "非公開リハーサル")}</h3>
      <p>
        {label(
          "No slot booked. Only you hear this track. Put on headphones, check your level and restart with a count-in.",
          "공연 대기열에 등록되지 않으며 나만 듣습니다. 헤드폰을 착용하고 입력을 확인한 뒤 카운트다운으로 곡을 다시 시작하세요.",
          "予約や配信はありません。ヘッドホンを着けて入力を確認し、カウント後に曲を最初から再生します。",
        )}
      </p>
      <MicCheck />
      <ServiceButton
        type="button"
        data-testid="count-in"
        onClick={() => {
          setBlocked(false);
          if (count) return setCount(0);
          audio.pause();
          setCount(3);
        }}
      >
        {count
          ? `${label("Cancel", "취소", "キャンセル")} · ${count}`
          : label("Restart in 3 seconds", "3초 후 처음부터", "3秒後に再スタート")}
      </ServiceButton>
      {blocked && (
        <p role="status">
          {label(
            "Press play in the preview to resume.",
            "미리듣기 재생 버튼을 눌러 주세요.",
            "プレビューの再生ボタンを押してください。",
          )}
        </p>
      )}
    </section>
  );
}

function clearAudio(audio: HTMLAudioElement | null) {
  if (!audio) return;
  audio.pause();
  if (audio.hasAttribute("src")) {
    audio.removeAttribute("src");
    audio.load();
  }
}

export function OwnerPreview({ publicId }: { publicId: string }) {
  const { hasLiveSession, startAlternate, releaseAlternate, ownsAlternate } =
    usePlaybackAccess();
  const audioRef = useRef<HTMLAudioElement>(null);
  const mark = useProgress();
  const previewButton = useRef<HTMLButtonElement>(null);
  const keepButton = useRef<HTMLButtonElement>(null);
  const attempt = useRef(0);
  const [confirming, setConfirming] = useState(false);
  const [open, setOpen] = useState(false);
  const [failed, setFailed] = useState(false);
  const [practice, setPractice] = useState(false);
  const [element, setElement] = useState<HTMLAudioElement | null>(null);

  const stop = useCallback(() => {
    attempt.current++;
    clearAudio(audioRef.current);
    setPractice(false);
    setElement(null);
    setOpen(false);
    setConfirming(false);
  }, []);

  useEffect(() => {
    const audio = audioRef.current;
    return () => {
      attempt.current++;
      clearAudio(audio);
      releaseAlternate(stop);
    };
  }, [releaseAlternate, stop]);

  useEffect(() => {
    if (confirming) keepButton.current?.focus();
    else if (open) audioRef.current?.focus();
  }, [confirming, open]);

  function finish() {
    releaseAlternate(stop);
    stop();
  }

  function playPreview() {
    const audio = audioRef.current;
    if (!audio) return;
    startAlternate("preview", stop);
    setConfirming(false);
    setFailed(false);
    setElement(audio);
    setOpen(true);
    const run = ++attempt.current;
    audio.src = `/api/tracks/${publicId}/audio`;
    void audio.play().catch(() => {
      if (attempt.current !== run || !ownsAlternate(stop)) return;
      finish();
      setFailed(true);
    });
  }

  return (
    <div className={styles.preview}>
      {!open && !confirming && (
        <ServiceButton
          ref={previewButton}
          onClick={() => {
            setFailed(false);
            if (hasLiveSession) setConfirming(true);
            else playPreview();
          }}
        >
          {copy.preview}
        </ServiceButton>
      )}
      {confirming && (
        <fieldset className={styles.previewPrompt}>
          <legend>{copy.switchQuestion}</legend>
          <div className={styles.actions}>
            <ServiceButton tone="primary" onClick={playPreview}>
              {copy.switchPreview}
            </ServiceButton>
            <ServiceButton
              ref={keepButton}
              onClick={() => {
                setConfirming(false);
                requestAnimationFrame(() => previewButton.current?.focus());
              }}
            >
              {copy.keepListening}
            </ServiceButton>
          </div>
        </fieldset>
      )}
      {open && (
        <ServiceButton
          tone="quiet"
          onClick={() => {
            finish();
            requestAnimationFrame(() => previewButton.current?.focus());
          }}
        >
          {copy.stopPreview}
        </ServiceButton>
      )}
      {/* biome-ignore lint/a11y/useMediaCaption: An owner preview plays the artist's original audio without caption data. */}
      <audio
        ref={audioRef}
        aria-label={copy.previewLabel}
        data-playback-engine="preview"
        controls={open}
        hidden={!open}
        preload="none"
        onPlay={(event) => {
          if (!ownsAlternate(stop)) event.currentTarget.pause();
        }}
        onPlaying={() => {
          if (ownsAlternate(stop)) mark("preview", true);
        }}
        onEnded={finish}
        onError={() => {
          if (!ownsAlternate(stop)) return;
          finish();
          setFailed(true);
        }}
      />
      {open && element && (
        <>
          <ServiceButton
            type="button"
            data-testid="toggle-rehearsal"
            aria-expanded={practice}
            onClick={() => setPractice((v) => !v)}
          >
            {practice
              ? label("End rehearsal", "리허설 종료", "リハーサル終了")
              : label("Rehearse with mic", "마이크로 리허설", "マイクでリハーサル")}
          </ServiceButton>
          {practice && <Rehearsal audio={element} />}
        </>
      )}
      {failed && <ServiceNotice tone="error">{copy.previewError}</ServiceNotice>}
    </div>
  );
}
