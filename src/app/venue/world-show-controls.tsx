"use client";
import { useEffect, useRef, useState } from "react";
import { label } from "../../i18n/launch";
import { defaultLocale } from "../../i18n/messages";
import type { danceCircle } from "../../venue/dance-circle";
import type { WorldGuest } from "../../venue/world-contract";
import {
  artistGestures,
  type CameraMode,
  clubLooks,
  commands,
  defaultStyle,
  type LiveCommand,
  type Program,
  type ShowDesk,
  type Style,
  tryLook,
} from "../../venue/world-show";
import { ProgramEditor } from "./world-program-editor";
import styles from "./world-show-controls.module.css";
export type VenueControls = {
  lookSpeed: number;
  setLookSpeed: (v: number) => void;
  cameraMode: CameraMode;
  hide: () => void;
  photo: () => void;
  film: "idle" | "busy" | "error";
  seconds: 15 | 30;
  duration: (seconds: 15 | 30) => void;
  clip: (vertical: boolean) => void;
  dance: (index?: number) => void;
  setCameraMode: (value: CameraMode) => void;
  effectLevel: number;
  muted: boolean;
  setEffectLevel: (value: number) => void;
  previewSound: (kind: "fog" | "confetti") => void;
  distanceSound: boolean;
  setDistanceSound: (value: boolean) => void;
  changeStyle: (value: Style) => void;
  publishProgram: (id: string, plan: Program) => void;
  directShow: (id: string, action: LiveCommand) => void;
  metrics: () =>
    | { fps: number; drawCalls: number; triangles: number; queue: string }
    | undefined;
};
const copy = {
  en: {
    camera: "Camera",
    follow: "Follow",
    free: "Free · WASD + R/Q",
    cinema: "Cinema",
    portrait: "Artist close-up",
    shoulder: "Over the shoulder",
    crane: "High angle",
    photo: "Save photo",
    clip: "12s silent clip",
    hide: "Hide HUD",
    error: "Video capture unavailable",
    dance: "Dance",
    moves: [
      "Pocket",
      "Skate",
      "Body Roll",
      "Lock",
      "Running Man",
      "Drop Low",
      "Liquid",
      "Jump Up",
      "Spin",
    ],
    autoDance: "Auto · Follow the music",
    stopDance: "Stop",
    eyes: "First person",
    stage: "Stage",
    distance: "Sound follows distance",
    avatar: "My look",
    outfit: "Outfit",
    tone: "Skin tone",
    shape: "Head shape",
    hair: "Hair color",
    cut: "Hair style",
    saved: "Saved to your account. Hats cover some hairstyles.",
    desk: "Stage controls",
    actions: [
      "Auto",
      "Redline",
      "Halogen",
      "Acid",
      "Floor fog",
      "Blackout",
      "Spotlight",
      "Lasers",
      "Cover art",
      "Confetti",
      "Phone lights",
      "LED glitch",
    ],
    calls: "draws",
  },
  ko: {
    camera: "시점",
    follow: "3인칭",
    free: "자유 · WASD + R/Q",
    cinema: "시네마",
    portrait: "아티스트 근접",
    shoulder: "공연자 어깨 너머",
    crane: "하이 앵글",
    photo: "사진 저장",
    clip: "무음 영상 12초",
    hide: "HUD 숨기기",
    error: "녹화 불가",
    dance: "춤",
    moves: [
      "포켓",
      "스케이트",
      "바디 롤",
      "락킹",
      "러닝맨",
      "드롭 로우",
      "웨이브",
      "점프",
      "스핀",
    ],
    autoDance: "자동 · 음악에 맞춰 춤추기",
    stopDance: "정지",
    eyes: "1인칭",
    stage: "무대 감상",
    distance: "거리에 따라 음량 조절",
    avatar: "내 외형",
    outfit: "의상",
    tone: "피부색",
    shape: "얼굴형",
    hair: "머리색",
    cut: "헤어스타일",
    saved: "계정에 저장합니다. 모자에 따라 머리 모양이 가려질 수 있어요.",
    desk: "무대 제어",
    actions: [
      "자동",
      "레드라인",
      "할로겐",
      "애시드",
      "바닥 안개",
      "암전",
      "집중 조명",
      "레이저",
      "커버 이미지",
      "꽃가루",
      "휴대폰 조명",
      "LED 글리치",
    ],
    calls: "그리기 호출",
  },
  ja: {
    camera: "視点",
    follow: "三人称",
    free: "自由 · WASD + R/Q",
    cinema: "シネマ",
    portrait: "クローズアップ",
    shoulder: "肩越し",
    crane: "ハイアングル",
    photo: "写真保存",
    clip: "無音動画12秒",
    hide: "HUDを隠す",
    error: "録画不可",
    dance: "ダンス",
    moves: [
      "ポケット",
      "スケート",
      "ボディロール",
      "ロック",
      "ランニングマン",
      "ドロップ",
      "ウェーブ",
      "ジャンプ",
      "スピン",
    ],
    autoDance: "自動 · 音楽に合わせる",
    stopDance: "停止",
    eyes: "一人称",
    stage: "ステージ",
    distance: "距離に合わせて音量を調整",
    avatar: "アバター",
    outfit: "衣装",
    tone: "肌の色",
    shape: "輪郭",
    hair: "髪の色",
    cut: "髪型",
    saved: "アカウントに保存します。帽子で髪型が隠れる場合があります。",
    desk: "ステージ操作",
    actions: [
      "自動",
      "レッド",
      "ハロゲン",
      "アシッド",
      "足元の霧",
      "暗転",
      "スポット",
      "レーザー",
      "カバー画像",
      "紙吹雪",
      "スマホライト",
      "LEDグリッチ",
    ],
    calls: "描画",
  },
}[defaultLocale];
export function ViewControls({ controls }: { controls: VenueControls }) {
  return (
    <>
      <label>
        {copy.camera}
        <select
          data-testid="venue-camera"
          value={controls.cameraMode}
          onChange={(e) => controls.setCameraMode(e.target.value as CameraMode)}
        >
          {(
            [
              "follow",
              "eyes",
              "stage",
              "cinema",
              "portrait",
              "shoulder",
              "crane",
              "free",
            ] as const
          ).map((mode) => (
            <option key={mode} value={mode}>
              {copy[mode]}
            </option>
          ))}
        </select>
      </label>
      <label>
        <span>{label("Look speed", "시점 감도", "視点感度")}</span>
        <select
          data-testid="look-speed"
          value={controls.lookSpeed}
          onChange={(e) => controls.setLookSpeed(Number(e.target.value))}
        >
          {[0.5, 0.75, 1, 1.25, 1.5, 2].map((v) => (
            <option key={v} value={v}>
              {v}×
            </option>
          ))}
        </select>
      </label>
    </>
  );
}
export function SoundControls({ controls }: { controls: VenueControls }) {
  const { effectLevel, muted, setEffectLevel, previewSound } = controls;
  const title = label("Stage sounds", "무대 효과음", "ステージ効果音");
  return (
    <section className={styles.sound}>
      <h3>{label("Sound", "사운드", "サウンド")}</h3>
      <label className={styles.level}>
        {title}
        <output>
          {effectLevel === 0 ? label("Off", "꺼짐", "オフ") : `${effectLevel}%`}
        </output>
        <input
          type="range"
          data-testid="fx-level"
          aria-label={title}
          value={effectLevel}
          min="0"
          max="100"
          step="5"
          onChange={(e) => setEffectLevel(e.currentTarget.valueAsNumber)}
        />
      </label>
      <div className={styles.preview}>
        <span>
          {muted
            ? label("Muted", "음소거", "ミュート")
            : label("Preview", "미리 듣기", "試聴")}
        </span>
        {(["fog", "confetti"] as const).map((kind) => (
          <button
            type="button"
            key={kind}
            disabled={muted || !effectLevel}
            data-testid={`fx-${kind}`}
            onClick={() => previewSound(kind)}
          >
            <svg aria-hidden="true" viewBox="0 0 12 12" width="11" height="11">
              <path d="M2 1v10l9-5z" fill="currentColor" />
            </svg>
            {kind === "fog" ? copy.actions[4] : copy.actions[9]}
          </button>
        ))}
      </div>
      <label>
        {copy.distance}
        <input
          type="checkbox"
          data-testid="venue-distance"
          checked={controls.distanceSound}
          onChange={(e) => controls.setDistanceSound(e.target.checked)}
        />
      </label>
    </section>
  );
}

// Each silhouette is a compact key pose of its corresponding move.
const poses = [
  "M10 8l4 1 3 5 5-2M10 8l-4 6-4-2m10-3-2 8 5 2 1 7m-6-9-5 3-1 6",
  "M11 9 6 10l-4 5m9-6 5 4 7 1M11 9l3 8 5 3 3 5m-8-8-4 5-8 2",
  "M12 8 6 6 3 11m9-3 5 3 5-5M12 8l3 5-5 4 6 3-1 6m-5-9-4 4 3 5",
  "M12 9H5V4m7 5h7v6M12 9v8l-5 3v6m5-9 6 3 3 6",
  "M12 9 7 13l-6-2m11-2 4 5 6-4M12 9l-3 8 9-1 3 6M9 17l-2 6-5 2",
  "M12 10 6 16l-4-4m10-2 6 6 4-4m-10-2v9l-7-2 2 8m5-6 7-2-2 8",
  "M12 10 7 8l-5 3m10-1 5-5 5 2m-10 3 2 7 5 4 2 5m-7-9-6 3-3 6",
  "M12 9 7 7 3 1m9 8 6-2 3-6m-9 8v7l-5 3-5-2m10-1 5 3 5-2",
  "M12 9 6 9 2 5m10 4 7-1 3-4M12 9v8l6 1-2 4m-4-5-3 9M3 15q-6 7 15 1",
];
function MoveIcon({ index }: { index: number }) {
  return (
    <svg
      className={styles.pose}
      aria-hidden="true"
      viewBox="0 0 24 28"
      fill="none"
      stroke="currentColor"
      strokeWidth="2.3"
      strokeLinecap="round"
      strokeLinejoin="round"
    >
      <circle
        cx={index === 0 ? 11 : 12}
        cy={index === 5 ? 5 : 4}
        r="2.65"
        fill="currentColor"
        stroke="none"
      />
      <path d={poses[index]} />
    </svg>
  );
}

export function DancePad({
  controls,
  guest,
  circle,
}: {
  circle?: ReturnType<typeof danceCircle>;
  controls: VenueControls;
  guest?: WorldGuest;
}) {
  const [queue, showQueue] = useState("");
  const metrics = useRef(controls.metrics);
  useEffect(() => {
    const timer = setInterval(() => showQueue(metrics.current()?.queue ?? ""), 200);
    return () => clearInterval(timer);
  }, []);
  return (
    <fieldset
      className={styles.dances}
      aria-label={copy.dance}
      disabled={!guest || !!guest.seat}
    >
      <span className={styles.combo} data-testid="dance-combo">
        {guest?.seat
          ? label(
              "Stand up to dance",
              "자리에서 일어나면 춤출 수 있어요",
              "立ち上がると踊れます",
            )
          : !guest
            ? label("Joining the floor…", "입장 중…", "入場中…")
            : queue
              ? `♫  ${queue}`
              : label(
                  "Tap a move or press 1–9. Chain moves on the beat.",
                  "동작을 누르거나 1–9 키로 비트에 맞춰 이어 보세요.",
                  "動きをタップ、または1〜9でビートに合わせてつなげます。",
                )}
      </span>
      {circle && (
        <button
          data-testid="join-dance-circle"
          className={styles.joinCircle}
          type="button"
          disabled={guest?.dance === circle.move}
          onClick={() => controls.dance(circle.move)}
        >
          <span>
            {guest?.dance === circle.move
              ? label("In sync", "함께 춤추는 중", "一緒にダンス")
              : circle.byArtist
                ? label(
                    "Follow the artist’s move",
                    "공연자 댄스 따라하기",
                    "出演者と踊る",
                  )
                : label("Join the floor", "같이 춤추기", "みんなと踊る")}
          </span>
          <strong>
            {copy.moves[circle.move - 1]}　×{circle.count}
          </strong>
        </button>
      )}
      {[1, 2, 3, 4, 5, 6, 7, 8, 9].map((n) => (
        <button
          key={n}
          type="button"
          aria-pressed={guest?.dance === n}
          aria-keyshortcuts={String(n)}
          data-testid={`world-dance-${n}`}
          onClick={() => controls.dance(n)}
        >
          <kbd>{n}</kbd>
          <MoveIcon index={n - 1} />
          <span>{copy.moves[n - 1]}</span>
        </button>
      ))}
      <button
        type="button"
        data-testid="world-dance-auto"
        className={styles.auto}
        aria-pressed={!!guest && guest.dance === undefined}
        onClick={() => controls.dance()}
      >
        {copy.autoDance}
      </button>
      <button
        type="button"
        className={styles.stop}
        data-testid="world-dance-0"
        aria-pressed={guest?.dance === 0}
        aria-keyshortcuts="0"
        onClick={() => controls.dance(0)}
      >
        <kbd>0</kbd>
        {copy.stopDance}
      </button>
    </fieldset>
  );
}
export function RoomControls({
  onLite,
  hide,
  controls,
  guest,
}: {
  controls: VenueControls;
  hide: () => void;
  onLite: () => void;
  guest?: WorldGuest;
}) {
  const { film, seconds, duration } = controls;
  const [slow, setSlow] = useState(false);
  const read = useRef(controls.metrics);
  const [stats, setStats] = useState<ReturnType<VenueControls["metrics"]>>();
  useEffect(() => {
    let slowSamples = 0;
    const handle = setInterval(() => {
      if (document.hidden) {
        slowSamples = 0;
        return;
      }
      const current = read.current();
      setStats(current);
      slowSamples =
        current && current.fps > 0 && current.fps < 20 ? slowSamples + 1 : 0;
      setSlow(slowSamples >= 4);
    }, 900);
    return () => clearInterval(handle);
  }, []);
  return (
    <>
      <details className={styles.tools}>
        <summary data-testid="open-capture">
          {label("Photos & clips", "사진과 영상", "写真と動画")}
        </summary>
        <div className={styles.capture}>
          <button type="button" data-testid="venue-photo" onClick={controls.photo}>
            {copy.photo}
          </button>
          <button
            type="button"
            data-testid="venue-clip"
            disabled={film === "busy" || stats === undefined}
            onClick={() => controls.clip(false)}
          >
            {film === "busy" ? "● REC" : film === "error" ? copy.error : copy.clip}
          </button>
          <button
            type="button"
            data-testid="venue-shorts"
            disabled={film === "busy" || stats === undefined}
            onClick={() => controls.clip(true)}
          >
            {
              {
                en: "9:16 · Silent",
                ko: "세로 9:16 · 무음",
                ja: "縦 9:16 · 無音",
              }[defaultLocale]
            }
          </button>
          <select
            data-testid="shorts-duration"
            aria-label={label("Portrait length", "세로 영상 길이", "縦動画の長さ")}
            value={seconds}
            disabled={film === "busy"}
            onChange={(e) => duration(e.target.value === "30" ? 30 : 15)}
          >
            <option value="15">15s</option>
            <option value="30">30s</option>
          </select>
          <button type="button" data-testid="venue-clean" onClick={hide}>
            {copy.hide}
          </button>
        </div>
      </details>
      {stats && (
        <output className={styles.meter} data-testid="world-frame-rate">
          {stats.fps > 0
            ? `${stats.fps} FPS · ${stats.drawCalls} ${copy.calls}`
            : label("Measuring FPS…", "FPS 측정 중…", "FPSを計測中…")}
        </output>
      )}
      {slow && film !== "busy" && (
        <div className={styles.capture}>
          <button data-testid="fps-lite" type="button" onClick={onLite}>
            {label(
              "Low FPS · switch to Lite and keep listening",
              "프레임 저하 · 경량 모드에서 계속 듣기",
              "低FPS・軽量モードで聴き続ける",
            )}
          </button>
        </div>
      )}
      {guest && <Wardrobe key={guest.id} guest={guest} save={controls.changeStyle} />}
    </>
  );
}
const styleFields = [
  ["outfit", 12],
  ["tone", 8],
  ["cut", 4],
  ["hair", 6],
  ["shape", 4],
] as const;

function Wardrobe({
  guest,
  save,
}: {
  guest: WorldGuest;
  save: VenueControls["changeStyle"];
}) {
  const [selection, select] = useState<Style>();
  const current = selection ?? guest.style ?? defaultStyle(guest.id);
  const [previous, remember] = useState<Style>();
  function apply(next: Style) {
    // A repeated tap must not replace the last distinct look or send another update.
    if (styleFields.every(([key]) => current[key] === next[key])) return;
    remember(current);
    select(next);
    save(next);
  }
  return (
    <section className={styles.wardrobe} aria-label={copy.avatar}>
      <h4>{label("Quick looks", "추천 스타일", "おすすめスタイル")}</h4>
      <div className={styles.looks}>
        {clubLooks.map((look) => (
          <button
            key={look.name}
            type="button"
            data-testid={`look-${look.name}`}
            aria-pressed={
              look.outfit === current.outfit &&
              look.hair === current.hair &&
              look.cut === current.cut
            }
            onClick={() => apply(tryLook(current, look))}
          >
            <i aria-hidden="true" style={{ background: look.color }} />
            {look.name}
          </button>
        ))}
        <button
          type="button"
          data-testid="look-undo"
          disabled={!previous}
          onClick={() => {
            if (previous) {
              select(previous);
              save(previous);
              remember(undefined);
            }
          }}
        >
          {label("Undo", "되돌리기", "元に戻す")}
        </button>
        <button
          type="button"
          data-testid="look-reset"
          onClick={() => apply(defaultStyle(guest.id))}
        >
          {label("Default", "기본 외형", "初期設定")}
        </button>
      </div>
      <details>
        <summary data-testid="wardrobe-toggle">{copy.avatar}</summary>
        {styleFields.map(([key, count]) => {
          function step(delta: number) {
            const next = { ...current, [key]: (current[key] + count + delta) % count };
            apply(next);
          }
          return (
            <div key={key}>
              <span>{copy[key]}</span>
              <button
                aria-label={`${copy[key]} −`}
                type="button"
                onClick={() => step(-1)}
              >
                −
              </button>
              <output>
                {current[key] + 1} / {count}
              </output>
              <button
                aria-label={`${copy[key]} +`}
                data-testid={`style-${key}`}
                type="button"
                onClick={() => step(1)}
              >
                +
              </button>
            </div>
          );
        })}
      </details>
      <p>{copy.saved}</p>
    </section>
  );
}
export function LiveDesk({
  controls,
  id,
  desk,
  serverTime,
  duration,
  started,
  hasCover,
}: {
  controls: VenueControls;
  id: string;
  desk?: ShowDesk;
  serverTime?: number;
  duration: number;
  started: number;
  hasCover: boolean;
}) {
  const active = desk?.performanceId === id ? desk : undefined;
  const cooling =
    active?.solo && serverTime !== undefined && serverTime - active.solo.at < 4000;
  const [pending, setPending] = useState<LiveCommand | null>(null);
  useEffect(() => {
    if (!pending) return;
    const timer = setTimeout(() => setPending(null), 560);
    return () => clearTimeout(timer);
  }, [pending]);
  return (
    <section className={styles.desk} aria-label={copy.desk}>
      <h3>{copy.desk}</h3>
      <div>
        {commands.map((cmd, i) => (
          <button
            key={cmd}
            type="button"
            data-testid={`desk-${cmd}`}
            disabled={
              (cmd === "Cover" && !hasCover) ||
              !!pending ||
              !!(cooling && (cmd === "Blackout" || cmd === "Spotlight"))
            }
            aria-pressed={
              i < 4
                ? cmd === (active?.scene ?? "Auto")
                : cmd === "Cover"
                  ? !!active?.cover
                  : cmd === "Phones"
                    ? !!active?.phones
                    : cmd === "Laser"
                      ? (active?.lasers ?? true)
                      : undefined
            }
            onClick={() => {
              controls.directShow(id, cmd);
              setPending(cmd);
            }}
          >
            {copy.actions[i]}
          </button>
        ))}
      </div>
      <h3>
        {
          { en: "Stage gestures", ko: "무대 제스처", ja: "ステージアクション" }[
            defaultLocale
          ]
        }
      </h3>
      <div>
        <button
          type="button"
          data-testid="desk-Unison"
          disabled={
            !!pending ||
            !!(active?.rallyAt && serverTime && serverTime < active.rallyAt + 12000)
          }
          onClick={() => {
            controls.directShow(id, "Unison");
            setPending("Unison");
          }}
        >
          {label("Group dance", "단체 댄스", "一斉ダンス")}
        </button>
        {artistGestures.map((cmd, i) => (
          <button
            key={cmd}
            type="button"
            data-testid={`desk-${cmd}`}
            disabled={
              !!pending ||
              !!(
                active?.gesture &&
                serverTime !== undefined &&
                serverTime - active.gesture.at < 2400
              )
            }
            onClick={() => {
              controls.directShow(id, cmd);
              setPending(cmd);
            }}
          >
            {
              {
                en: ["Hands up", "Wave", "Mic out"],
                ko: ["호응 유도", "손 흔들기", "마이크 내밀기"],
                ja: ["盛り上げる", "手を振る", "マイクを向ける"],
              }[defaultLocale][i]
            }
          </button>
        ))}
      </div>
      <ProgramEditor
        id={id}
        duration={duration}
        elapsed={Math.max(0, ((serverTime ?? Date.now()) - started) / 1000)}
        active={active?.program}
        send={controls.publishProgram}
        names={copy.actions}
        hasCover={hasCover}
      />
    </section>
  );
}
