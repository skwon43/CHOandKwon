"use client";

import Link from "next/link";
import { useCallback, useEffect, useLayoutEffect, useRef, useState } from "react";
import { useSharedPlayback } from "../../audio/use-shared-playback";
import { audioPocMessages } from "../../i18n/audio-poc-messages";
import { label } from "../../i18n/launch";
import { defaultLocale } from "../../i18n/messages";
import { publicShowcaseMessages } from "../../i18n/public-showcase-messages";
import { showcaseMessages } from "../../i18n/showcase-messages";
import {
  createLiveVocalChain,
  type LiveVocalChain,
  type VocalPreset,
  vocalCaptureConstraints,
} from "../../showcase/live-vocal-chain";
import type { ShowcasePerformanceView } from "../../showcase/types";
import {
  checkedGain,
  levelCheck,
  networkWarning,
  type VoiceSample,
} from "../../showcase/voice-diagnostics";
import { ReactionKeys } from "../playback/crowd-reactions";
import { ListenerMixPanel } from "../playback/listener-mix";
import { usePlaybackAccess, useShowcasePlayer } from "../playback/showcase-player";
import { PerformanceArtwork, ServiceLink } from "../service-ui";
import { publicPerformanceHref } from "../showcases/public-schedule-links";
import styles from "./audio-room.module.css";

function VoiceDiagnostics() {
  const { live } = useShowcasePlayer();
  const [open, setOpen] = useState(false);
  const [sample, setSample] = useState<VoiceSample>();
  const read = live.sampleVoice;
  useEffect(() => {
    if (!open) return;
    let active = true;
    let timer: number | undefined;
    let pending = false;
    async function measure() {
      window.clearTimeout(timer);
      if (document.hidden || pending || !active) return;
      pending = true;
      const data = await read();
      pending = false;
      if (!active) return;
      setSample(data);
      timer = window.setTimeout(measure, 3000);
    }
    void measure();
    document.addEventListener("visibilitychange", measure);
    return () => {
      active = false;
      window.clearTimeout(timer);
      document.removeEventListener("visibilitychange", measure);
    };
  }, [open, read]);
  const time = (value?: number) => (value === undefined ? "—" : `${value} ms`);
  return (
    <details
      data-testid="voice-network"
      onToggle={(event) => {
        setOpen(event.currentTarget.open);
        setSample(undefined);
      }}
    >
      <summary>{label("Voice connection", "음성 연결 상태", "音声接続")}</summary>
      {sample && (
        <div data-testid="voice-sample" data-connected={sample.connected}>
          <p>
            {label("Connected peers", "연결된 상대", "接続先")} · {sample.connected}
          </p>
          <small data-testid="voice-ice-config" data-config={sample.configured}>
            {sample.configured === "turn"
              ? label("TURN configured", "TURN 설정됨", "TURN 設定済み")
              : sample.configured === "stun"
                ? label(
                    "STUN configured · No TURN relay",
                    "STUN 설정됨 · TURN 중계 없음",
                    "STUN 設定済み · TURN 中継なし",
                  )
                : sample.configured === "direct"
                  ? label("No STUN or TURN", "STUN·TURN 미설정", "STUN・TURN 未設定")
                  : label("Checking connection…", "연결 확인 중…", "接続確認中…")}
          </small>
          {networkWarning(sample) && (
            <p role="status">
              {label(
                "Unstable voice connection. Check Wi-Fi or switch networks.",
                "음성 연결이 불안정합니다. 무선 신호를 확인하거나 회선을 바꿔 보세요.",
                "音声接続が不安定です。通信環境を確認してください。",
              )}
            </p>
          )}
          {sample.connected > 0 && (
            <>
              {live.isPerformer && (
                <small>
                  {label(
                    "One listener at a time · rotating sample",
                    "관객 한 명씩 순서대로 측정 중",
                    "観客1人ずつ順番に計測中",
                  )}
                </small>
              )}
              <p>
                {sample.route === "relay"
                  ? "TURN"
                  : sample.route === "direct"
                    ? "P2P"
                    : "—"}{" "}
                · RTT {time(sample.rtt)}
              </p>
              <p>
                {sample.payloadKbps !== undefined && (
                  <span data-testid="voice-throughput">
                    {live.isPerformer
                      ? label(
                          "Audio sent to sample",
                          "표본 관객에 전송",
                          "サンプルへの送信",
                        )
                      : label("Audio received", "음성 수신", "音声受信")}{" "}
                    · {sample.payloadKbps} kbps
                    <br />
                  </span>
                )}
                {label("Jitter", "지터", "ジッター")} {time(sample.jitter)} ·{" "}
                {label("Loss", "손실", "損失")}{" "}
                {sample.loss === undefined ? "—" : `${sample.loss}%`}
              </p>
            </>
          )}
        </div>
      )}
    </details>
  );
}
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

function VocalDial({
  name,
  value,
  min,
  max,
  step = 1,
  unit,
  onChange,
}: {
  name: string;
  value: number;
  min: number;
  max: number;
  step?: number;
  unit: string;
  onChange: (next: number) => void;
}) {
  const drag = useRef<{ x: number; y: number; start: number } | null>(null);
  const degrees = (270 * (value - min)) / (max - min);
  return (
    <label className={styles.dial}>
      <span>{name}</span>
      <span
        className={styles.knob}
        aria-hidden="true"
        style={{
          backgroundImage: `conic-gradient(from 225deg, var(--venue-ink,#ffac84) ${degrees}deg,#414146 ${degrees}deg 270deg,transparent 270deg)`,
        }}
      >
        <i style={{ transform: `rotate(${degrees - 135}deg)` }} />
      </span>
      <input
        type="range"
        min={min}
        max={max}
        step={step}
        value={value}
        aria-label={name}
        aria-valuetext={value + unit}
        onChange={(event) => onChange(event.currentTarget.valueAsNumber)}
        onPointerDown={(e) => {
          if (!e.isPrimary || e.button !== 0) return;
          e.preventDefault();
          e.currentTarget.focus({ preventScroll: true });
          e.currentTarget.setPointerCapture(e.pointerId);
          drag.current = { x: e.clientX, y: e.clientY, start: value };
        }}
        onPointerMove={(e) => {
          const d = drag.current;
          if (!d || !e.currentTarget.hasPointerCapture(e.pointerId)) return;
          const delta = e.clientX - d.x + (d.y - e.clientY);
          const next =
            d.start + Math.round((delta * (max - min)) / (135 * step)) * step;
          const bounded = Math.min(max, Math.max(min, next));
          if (bounded !== value) onChange(bounded);
        }}
        onLostPointerCapture={() => {
          drag.current = null;
        }}
        onPointerCancel={() => {
          drag.current = null;
        }}
      />
      <output>
        {value}
        {unit}
      </output>
    </label>
  );
}
function VocalControls({
  checkState,
}: {
  checkState?: "idle" | "pending" | "ready" | "error";
}) {
  const { live } = useShowcasePlayer();
  const checking = checkState === "pending" || checkState === "ready";
  const capturing = checkState === "ready" || live.microphone === "live";
  const { setSelectedMicrophoneId } = live;
  const [inputs, setInputs] = useState<MediaDeviceInfo[]>([]);
  // Only enumerate inputs while the mic check or artist controls are mounted.
  // Permission can reveal additional inputs after capture starts.
  useEffect(() => {
    const media = navigator.mediaDevices;
    if (!media?.enumerateDevices) return;
    let generation = 0;
    const refresh = () => {
      const current = ++generation;
      void media
        .enumerateDevices()
        .then((devices) => {
          if (current !== generation) return;
          const microphones = devices.filter(
            (d) => d.kind === "audioinput" && d.deviceId,
          );
          setInputs(microphones);
          if (microphones.length && !capturing)
            setSelectedMicrophoneId((id) =>
              id && !microphones.some((d) => d.deviceId === id) ? "" : id,
            );
        })
        .catch(() => undefined);
    };
    refresh();
    media.addEventListener("devicechange", refresh);
    return () => {
      generation++;
      media.removeEventListener("devicechange", refresh);
    };
  }, [capturing, setSelectedMicrophoneId]);
  return (
    <details className={styles.vocalControls}>
      <summary>{showcaseCopy.vocalControls}</summary>
      <div className={styles.vocalGrid}>
        <label>
          <span>{showcaseCopy.vocalPreset}</span>
          <select
            value={live.vocalSettings.preset}
            onChange={(event) => {
              const preset = event.currentTarget.value;
              if (preset !== "custom") live.applyVocalPreset(preset as VocalPreset);
            }}
          >
            <option value="natural">{showcaseCopy.vocalPresetNatural}</option>
            <option value="warm">{showcaseCopy.vocalPresetWarm}</option>
            <option value="bright">{showcaseCopy.vocalPresetBright}</option>
            <option value="speech">{showcaseCopy.vocalPresetSpeech}</option>
            {live.vocalSettings.preset === "custom" && (
              <option value="custom">{showcaseCopy.vocalPresetCustom}</option>
            )}
          </select>
        </label>
        <label>
          <span>{showcaseCopy.microphoneDevice}</span>
          <select
            value={live.selectedMicrophoneId}
            disabled={
              checking || live.microphone === "live" || live.microphone === "requesting"
            }
            onChange={(event) =>
              live.setSelectedMicrophoneId(event.currentTarget.value)
            }
          >
            <option value="">{showcaseCopy.defaultMicrophone}</option>
            {inputs.map((device, index) => (
              <option key={device.deviceId} value={device.deviceId}>
                {device.label || `${showcaseCopy.microphoneDevice} ${index + 1}`}
              </option>
            ))}
          </select>
        </label>
        <div className={styles.dials}>
          <VocalDial
            name={showcaseCopy.inputGain}
            unit=" dB"
            min={-12}
            max={12}
            value={live.vocalSettings.inputGainDb}
            onChange={(inputGainDb) => live.updateVocalSettings({ inputGainDb })}
          />
          <VocalDial
            name={showcaseCopy.highpass}
            unit=" Hz"
            min={40}
            max={180}
            step={5}
            value={live.vocalSettings.highpassHz}
            onChange={(highpassHz) => live.updateVocalSettings({ highpassHz })}
          />
          <VocalDial
            name={showcaseCopy.warmth}
            unit=" dB"
            min={-6}
            max={6}
            value={live.vocalSettings.warmthDb}
            onChange={(warmthDb) => live.updateVocalSettings({ warmthDb })}
          />
          <VocalDial
            name={showcaseCopy.presence}
            unit=" dB"
            min={-6}
            max={6}
            value={live.vocalSettings.presenceDb}
            onChange={(presenceDb) => live.updateVocalSettings({ presenceDb })}
          />
          <VocalDial
            name={showcaseCopy.compression}
            unit="%"
            min={0}
            max={100}
            value={Math.round(live.vocalSettings.compression * 100)}
            onChange={(v) => live.updateVocalSettings({ compression: v / 100 })}
          />
          <VocalDial
            name={showcaseCopy.reverb}
            unit="%"
            min={0}
            max={40}
            value={Math.round(live.vocalSettings.reverb * 100)}
            onChange={(v) => live.updateVocalSettings({ reverb: v / 100 })}
          />
        </div>
        <small className={styles.dialHint}>
          {label(
            "Drag up or right to increase. Arrow keys fine-tune.",
            "위나 오른쪽으로 끌어 높이고 방향키로 미세 조절하세요.",
            "上か右にドラッグ、矢印キーで微調整。",
          )}
        </small>
      </div>
      <div className={styles.captureOptions}>
        {(
          [
            ["echoCancellation", showcaseCopy.echoCancellation],
            ["noiseSuppression", showcaseCopy.noiseSuppression],
            ["autoGainControl", showcaseCopy.autoGainControl],
          ] as const
        ).map(([setting, label]) => (
          <label key={setting}>
            <input
              type="checkbox"
              checked={live.vocalSettings[setting]}
              disabled={
                checking ||
                live.microphone === "live" ||
                live.microphone === "requesting"
              }
              onChange={(event) =>
                live.updateVocalSettings({
                  [setting]: event.currentTarget.checked,
                })
              }
            />
            <span>{label}</span>
          </label>
        ))}
      </div>
      <div className={styles.vocalActions}>
        <button
          type="button"
          data-testid="vocal-save"
          onClick={() => live.rememberVocal()}
        >
          {label("Save on this device", "이 기기에 저장", "この端末に保存")}
        </button>
        <button
          type="button"
          data-testid="vocal-clear"
          onClick={() => live.rememberVocal(true)}
        >
          {label("Reset & forget", "설정 초기화·삭제", "設定を削除してリセット")}
        </button>
      </div>
      {live.preferenceState !== "ready" && (
        <p role="status" className={styles.liveHint}>
          {live.preferenceState === "saved"
            ? label(
                "Vocal settings saved without device selection or mic permission.",
                "보컬 설정만 저장했어요. 마이크는 직접 켜야 합니다.",
                "設定のみ保存しました。マイクは手動で開始します。",
              )
            : live.preferenceState === "cleared"
              ? label(
                  "Saved settings cleared.",
                  "저장한 설정을 지웠어요.",
                  "保存設定を削除しました。",
                )
              : label(
                  "Cannot save on this device.",
                  "이 기기에는 저장할 수 없어요.",
                  "この端末では保存できません。",
                )}
        </p>
      )}
      <p className={styles.liveHint}>{showcaseCopy.captureRestartHint}</p>
      <p className={styles.liveHint}>{showcaseCopy.externalEffectsHint}</p>
    </details>
  );
}

const checkText = {
  en: [
    "Mic check",
    "Private level check · no broadcast or recording. Stops after 30 seconds.",
    "Check input",
    "Stop check",
    "Requesting microphone…",
    "Check microphone access and the selected input, then try again.",
  ],
  ko: [
    "마이크 사전 준비",
    "송출이나 녹음 없이 입력 레벨만 확인합니다. 30초 후 자동 종료됩니다.",
    "입력 확인",
    "확인 종료",
    "마이크 권한 요청 중…",
    "마이크 권한과 선택한 입력 기기를 확인하고 다시 시도해 주세요.",
  ],
  ja: [
    "マイクチェック",
    "配信・録音なしで音量を確認します。30秒後に自動停止します。",
    "入力を確認",
    "確認を終了",
    "マイクをリクエスト中…",
    "マイク権限と入力機器を確認してください。",
  ],
}[defaultLocale];
export function MicCheck() {
  const { live } = useShowcasePlayer();
  const [state, status] = useState<"idle" | "pending" | "ready" | "error">("idle");
  const settings = useRef(live.vocalSettings);
  const meter = useRef<HTMLMeterElement>(null);
  const stream = useRef<MediaStream | null>(null);
  const chain = useRef<LiveVocalChain | null>(null);
  const timer = useRef<number | undefined>(undefined);
  const generation = useRef(0);
  const release = useCallback(() => {
    generation.current++;
    window.clearTimeout(timer.current);
    for (const t of stream.current?.getTracks() ?? []) t.stop();
    stream.current = null;
    void chain.current?.close().catch(() => undefined);
    chain.current = null;
    if (meter.current) meter.current.value = -60;
  }, []);
  const stop = useCallback(() => {
    release();
    status("idle");
  }, [release]);
  useLayoutEffect(() => {
    settings.current = live.vocalSettings;
    chain.current?.update(live.vocalSettings);
  }, [live.vocalSettings]);
  useLayoutEffect(() => {
    const hidden = () => {
      if (document.hidden) stop();
    };
    document.addEventListener("visibilitychange", hidden);
    window.addEventListener("pagehide", stop);
    return () => {
      document.removeEventListener("visibilitychange", hidden);
      window.removeEventListener("pagehide", stop);
      release();
    };
  }, [stop, release]);
  async function start() {
    release();
    const ticket = generation.current;
    status("pending");
    timer.current = window.setTimeout(stop, 30000);
    try {
      const source = await navigator.mediaDevices.getUserMedia({
        audio: vocalCaptureConstraints(settings.current, live.selectedMicrophoneId),
        video: false,
      });
      if (ticket !== generation.current) {
        for (const t of source.getTracks()) t.stop();
        return;
      }
      stream.current = source;
      for (const t of source.getAudioTracks())
        t.onended = () => {
          if (ticket === generation.current) stop();
        };
      const output = await createLiveVocalChain(source, settings.current);
      if (ticket !== generation.current) {
        await output.close();
        return;
      }
      chain.current = output;
      output.update(settings.current);
      output.monitor(meter);
      status("ready");
    } catch {
      if (ticket === generation.current) {
        release();
        status("error");
      }
    }
  }
  const [peak, setPeak] = useState<number | null>(null);
  const [grade, setGrade] = useState<ReturnType<typeof levelCheck>>();
  const [suggestion, suggest] = useState<number | null>(null);
  useEffect(() => {
    suggest(null);
    setPeak(null);
    setGrade(undefined);
    if (state !== "ready") return;
    let max = -60,
      frames = 0,
      valid = 0;
    const id = window.setInterval(() => {
      const db = meter.current?.value ?? -60;
      max = Math.max(max, db);
      if (db >= -36) valid++;
      if (++frames < 25) return;
      setGrade(levelCheck(max, valid));
      setPeak(Math.round(max));
      suggest(checkedGain(max, valid, live.vocalSettings.inputGainDb));
      max = -60;
      valid = frames = 0;
    }, 100);
    return () => window.clearInterval(id);
  }, [state, live.vocalSettings]);
  const checking = state === "pending" || state === "ready";
  return (
    <section
      className={styles.voiceControls}
      data-testid="mic-check"
      data-state={state}
    >
      <h3>{checkText[0]}</h3>
      <p className={styles.liveHint}>{checkText[1]}</p>
      <VocalControls checkState={state} />
      <label style={{ width: "100%" }}>
        {showcaseCopy.outputLevel}
        <meter
          aria-label={showcaseCopy.outputLevel}
          ref={meter}
          value={-60}
          min={-60}
          max={0}
          low={-12}
          high={-3}
          optimum={-18}
          style={{ width: "100%", display: "block" }}
        />
      </label>
      <button
        type="button"
        data-testid="mic-check-toggle"
        className={styles.playButton}
        onClick={() => (checking ? stop() : void start())}
      >
        {checkText[checking ? 3 : 2]}
      </button>
      {state === "ready" && (
        <>
          <label>
            <input
              type="checkbox"
              data-testid="monitor-headphones"
              onChange={(e) => chain.current?.headphones(e.target.checked)}
            />{" "}
            {label(
              "Monitor locally · headphones only",
              "내 목소리 듣기 · 헤드폰 전용",
              "モニター再生 · ヘッドホン専用",
            )}
          </label>
          <small data-testid="mic-guidance" role="status">
            {peak === null || grade === "brief"
              ? label(
                  "Sing a line at show volume for 3 seconds.",
                  "공연할 때 크기로 3초간 한 소절을 불러 보세요.",
                  "本番の声量で3秒間歌ってください。",
                )
              : `${label("Peak", "최고 출력", "ピーク")} ${peak} dBFS`}
          </small>
          {grade && grade !== "hot" && grade !== "brief" && (
            <p
              className={styles.liveHint}
              data-testid="soundcheck-result"
              data-level={grade}
            >
              {grade === "quiet"
                ? label(
                    "Very quiet. Check the input and sing closer to the mic.",
                    "입력이 매우 작아요. 장치를 확인하고 마이크에 가까이 불러 보세요.",
                    "入力が小さすぎます。機器を確認しマイクに近づいてください。",
                  )
                : grade === "low"
                  ? label(
                      "Low level. Move closer or increase gain.",
                      "입력이 작아요. 조금 더 다가가거나 게인을 높여 보세요.",
                      "入力が小さいです。近づくかゲインを上げてください。",
                    )
                  : grade === "high"
                    ? label(
                        "Leave more headroom. Lower the gain slightly.",
                        "큰 소리에 대비해 게인을 조금 낮춰 보세요.",
                        "ゲインを少し下げて余裕を持たせましょう。",
                      )
                    : label(
                        "Level in range · try the loudest line too.",
                        "적정 출력이에요. 가장 큰 소절도 불러 보세요.",
                        "適正レベルです。一番大きな部分でも確認してください。",
                      )}
            </p>
          )}
          {suggestion !== null && (
            <button
              type="button"
              data-testid="mic-match"
              className={styles.playButton}
              onClick={() => live.updateVocalSettings({ inputGainDb: suggestion })}
            >
              {label("Apply suggested gain", "추천 게인 적용", "推奨ゲインを適用")} ·{" "}
              {suggestion} dB
            </button>
          )}
          {grade === "hot" && (
            <p data-testid="soundcheck-result" data-level="hot" role="status">
              {label(
                "Hot signal · reduce input gain",
                "출력이 높아요. 입력 게인을 낮춰 주세요.",
                "出力が高すぎます。入力ゲインを下げてください。",
              )}
            </p>
          )}
        </>
      )}
      {state === "pending" && <p role="status">{checkText[4]}</p>}
      {state === "error" && <p role="alert">{checkText[5]}</p>}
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
    idle: showcaseCopy.microphoneStart,
    requesting: showcaseCopy.microphoneRequesting,
    live: showcaseCopy.microphoneLive,
    error: showcaseCopy.microphoneErrors[live.microphoneError],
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
        <details className={styles.network}>
          <summary>{label("Playback details", "재생 세부 정보", "再生の詳細")}</summary>
          <RoomStatus player={player} showcase />
        </details>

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
                {live.microphone === "live" &&
                  (live.rawAudio ? (
                    <p role="alert">{showcaseCopy.rawAudio}</p>
                  ) : (
                    <label style={{ width: "100%" }}>
                      {showcaseCopy.outputLevel}
                      <meter
                        ref={live.meterRef}
                        min={-60}
                        max={0}
                        low={-12}
                        high={-3}
                        optimum={-18}
                        style={{ width: "100%", display: "block" }}
                      />
                    </label>
                  ))}
                <button
                  data-broadcast={live.microphone === "live"}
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
                {live.hotInput && !live.inputInterrupted && (
                  <p role="status">
                    {label(
                      "Near peak. Lower input gain if your vocal distorts.",
                      "출력이 높아요. 목소리가 찢어지면 입력 게인을 낮춰 주세요.",
                      "出力が高めです。音が割れる場合は入力ゲインを下げてください。",
                    )}
                  </p>
                )}
                <p role="status" data-testid="mic-input-status">
                  {live.inputInterrupted
                    ? label(
                        "Microphone input interrupted. Check your headset, or stop the mic and select another input.",
                        "마이크 입력이 끊겼습니다. 헤드셋을 확인하거나 마이크를 끄고 다른 입력을 선택하세요.",
                        "マイク入力が中断しました。ヘッドセットを確認するか、マイクを止めて別の入力を選んでください。",
                      )
                    : microphoneStatus}
                </p>
                <VocalControls />
                {live.microphone === "live" && (
                  <p
                    className={styles.liveHint}
                    data-testid="mic-connections"
                    role="status"
                  >
                    {label("Voice connections", "음성 연결 수", "音声接続数")} ·{" "}
                    <strong>{live.voiceConnections}</strong>
                    {live.voiceConnections === 0 &&
                      label(
                        " — waiting for listeners",
                        " · 관객 연결 대기 중",
                        " · 接続待ち",
                      )}
                  </p>
                )}
              </div>
            ) : (
              <div className={styles.voiceControls}>
                <p role="status">
                  {player.active ? voiceStatus : showcaseCopy.audienceJoinHint}
                </p>
                <ListenerMixPanel />
              </div>
            )}

            {(live.voice === "live" || live.microphone === "live") && (
              <VoiceDiagnostics />
            )}
            <div className={styles.reactions}>
              <h4>{showcaseCopy.reactions}</h4>
              <ReactionKeys />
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
            <>
              <p>{showcaseCopy.empty}</p>
              <ServiceLink href="/tracks">
                {label("Open Studio", "스튜디오 열기", "スタジオを開く")}
              </ServiceLink>
            </>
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
