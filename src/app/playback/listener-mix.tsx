"use client";

import { useId } from "react";
import { trackOnly, vocalFocus, voiceOnly } from "../../audio/listener-mix";
import { label } from "../../i18n/launch";
import styles from "./listener-mix.module.css";
import { useShowcasePlayer } from "./showcase-player";

const channels = {
  track: label("Backing track", "반주", "伴奏"),
  voice: label("Live vocal", "라이브 보컬", "ライブボーカル"),
};

export function ListenerMixPanel() {
  const groupId = useId();
  const {
    player,
    currentPerformance,
    live,
    mix,
    automaticMix,
    sensitivity,
    setSensitivity,
    release,
    setRelease,
    vocalActivity,
    voiceWhilePaused,
    setMix,
    masterMuted,
    deviceVolumeOnly,
  } = useShowcasePlayer();
  if (!player.active || !currentPerformance || live.isPerformer) return null;
  const missingVoice = live.voice !== "live";
  const notice = masterMuted
    ? label(
        "Master volume is muted.",
        "전체 음량이 꺼져 있어요.",
        "全体がミュート中です。",
      )
    : voiceWhilePaused
      ? label(
          "Music paused. You can still hear the artist.",
          "반주를 멈춰도 공연자의 목소리는 계속 들려요.",
          "伴奏を止めても声は聞こえます。",
        )
      : !player.listening
        ? label("Playback paused.", "재생이 일시 정지됐어요.", "再生は一時停止中です。")
        : !mix.track && !mix.voice
          ? label(
              "Both channels muted.",
              "두 채널이 모두 꺼져 있어요.",
              "両方のチャンネルがミュート中です。",
            )
          : !mix.track && missingVoice
            ? label(
                "Track muted. No live vocal yet.",
                "반주가 꺼져 있고 아직 보컬이 연결되지 않았어요.",
                "伴奏はミュート中で、ボーカルは未接続です。",
              )
            : null;

  return (
    <section
      className={styles.mix}
      data-testid="listener-mix"
      data-ducking={automaticMix ? vocalActivity : "manual"}
      aria-label={label("Personal mix", "개인 믹스", "自分用ミックス")}
    >
      <div className={styles.head}>
        <strong>{label("My mix", "내 믹스", "マイミックス")}</strong>
        <button
          type="button"
          data-testid="mix-reset"
          aria-pressed={automaticMix}
          onClick={() => setMix(null)}
        >
          {label("Auto mix", "자동 믹스", "自動ミックス")}
        </button>
      </div>
      {(["track", "voice"] as const).map((channel) => (
        <div key={channel} className={styles.channel}>
          <label htmlFor={`${groupId}-${channel}`}>
            <span>{channels[channel]}</span>
            <span aria-hidden="true">
              {deviceVolumeOnly
                ? mix[channel]
                  ? label("On", "켜짐", "オン")
                  : label("Off", "꺼짐", "オフ")
                : `${mix[channel]}%`}
            </span>
            {deviceVolumeOnly ? (
              <input
                type="checkbox"
                checked={mix[channel] > 0}
                id={`${groupId}-${channel}`}
                onChange={(e) =>
                  setMix({ ...mix, [channel]: e.currentTarget.checked ? 100 : 0 })
                }
              />
            ) : (
              <input
                type="range"
                min="0"
                max="100"
                value={mix[channel]}
                id={`${groupId}-${channel}`}
                aria-valuetext={`${mix[channel]}%`}
                data-testid={`mix-${channel}`}
                onChange={(e) =>
                  setMix({ ...mix, [channel]: e.currentTarget.valueAsNumber })
                }
              />
            )}
          </label>
        </div>
      ))}
      <div className={styles.presets}>
        {!deviceVolumeOnly && (
          <button
            type="button"
            data-testid="mix-focus"
            aria-pressed={
              mix.track === vocalFocus.track && mix.voice === vocalFocus.voice
            }
            onClick={() => setMix(vocalFocus)}
          >
            {label("Vocal focus", "보컬 강조", "ボーカル重視")}
          </button>
        )}
        <button
          type="button"
          data-testid="mix-voice-only"
          aria-pressed={!mix.track && mix.voice === voiceOnly.voice}
          onClick={() => setMix(voiceOnly)}
        >
          {label("Voice only", "보컬만", "声のみ")}
        </button>
        <button
          type="button"
          data-testid="mix-track-only"
          aria-pressed={mix.track === trackOnly.track && mix.voice === trackOnly.voice}
          onClick={() => setMix(trackOnly)}
        >
          {label("Track only", "반주만", "伴奏のみ")}
        </button>
      </div>
      <small>
        {deviceVolumeOnly
          ? label(
              "Use device buttons for volume.",
              "음량은 기기에서 조절하세요.",
              "音量は端末で調整してください。",
            )
          : automaticMix && vocalActivity === "unavailable"
            ? label(
                "Auto detection unavailable. Choose Vocal focus.",
                "감지를 사용할 수 없어요. 보컬 강조를 선택해 주세요.",
                "自動検出が使えません。ボーカル重視を選択してください。",
              )
            : automaticMix && vocalActivity === "voiced"
              ? label(
                  "Voice detected · Music lowered",
                  "목소리 감지 · 반주 낮춤",
                  "声を検出 · 伴奏を調整中",
                )
              : automaticMix
                ? label(
                    "Music dips when the artist speaks or sings.",
                    "공연자가 말하거나 노래할 때 반주가 작아져요.",
                    "話し声や歌声に合わせて伴奏が小さくなります。",
                  )
                : label(
                    "Only for you, for this set.",
                    "이번 공연에서 나에게만 적용돼요.",
                    "この公演中、自分にだけ適用されます。",
                  )}
      </small>
      {automaticMix && !deviceVolumeOnly && (
        <details className={styles.tuning}>
          <summary>
            {label("Tune auto mix", "자동 믹스 조정", "自動ミックスの調整")}
          </summary>
          <label>
            {label("Voice detection", "보컬 감지", "ボーカル検出")}
            <select
              value={sensitivity}
              onChange={(e) => setSensitivity(e.target.value as typeof sensitivity)}
            >
              <option value="soft">
                {label("Quiet vocals", "작은 목소리까지", "小さな声も")}
              </option>
              <option value="normal">{label("Standard", "기본", "標準")}</option>
              <option value="loud">
                {label("Loud vocals only", "큰 목소리 위주", "大きな声のみ")}
              </option>
            </select>
          </label>
          <label>
            {label("Music fade back", "반주 복귀 시간", "伴奏の戻り")}
            <select
              value={release}
              onChange={(e) => setRelease(Number(e.target.value))}
            >
              {[220, 460, 850].map((ms) => (
                <option key={ms} value={ms}>
                  {ms} ms
                </option>
              ))}
            </select>
          </label>
        </details>
      )}
      {notice && <small role="status">{notice}</small>}
    </section>
  );
}
