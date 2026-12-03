"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { defaultLocale } from "../../i18n/messages";
import { playerMessages } from "../../i18n/player-messages";
import { ServiceButton, ServiceNotice } from "../service-ui";
import { usePlaybackAccess } from "./showcase-player";
import styles from "./showcase-player.module.css";

const copy = playerMessages[defaultLocale];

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
  const previewButton = useRef<HTMLButtonElement>(null);
  const keepButton = useRef<HTMLButtonElement>(null);
  const attempt = useRef(0);
  const [confirming, setConfirming] = useState(false);
  const [open, setOpen] = useState(false);
  const [failed, setFailed] = useState(false);

  const stop = useCallback(() => {
    attempt.current++;
    clearAudio(audioRef.current);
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
        onEnded={finish}
        onError={() => {
          if (!ownsAlternate(stop)) return;
          finish();
          setFailed(true);
        }}
      />
      {failed && <ServiceNotice tone="error">{copy.previewError}</ServiceNotice>}
    </div>
  );
}
