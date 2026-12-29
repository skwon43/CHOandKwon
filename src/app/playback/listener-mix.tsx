"use client";

import { useId } from "react";
import { originalMix, trackOnly, vocalFocus } from "../../audio/listener-mix";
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
      aria-label={label("Personal mix", "개인 믹스", "自分用ミックス")}
    >
      <div className={styles.head}>
        <strong>{label("My mix", "내 믹스", "マイミックス")}</strong>
        <button
          type="button"
          data-testid="mix-reset"
          onClick={() => setMix(originalMix)}
        >
          {label("Reset", "초기화", "リセット")}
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
          : label(
              "Only for you, for this set.",
              "이번 공연에서 나에게만 적용돼요.",
              "この公演中、自分にだけ適用されます。",
            )}
      </small>
      {notice && <small role="status">{notice}</small>}
    </section>
  );
}
