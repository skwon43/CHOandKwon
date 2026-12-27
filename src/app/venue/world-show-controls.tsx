"use client";
import { useEffect, useRef, useState } from "react";
import { defaultLocale } from "../../i18n/messages";
import type { WorldGuest } from "../../venue/world-contract";
import {
  type CameraMode,
  type Command,
  commands,
  defaultStyle,
  type Program,
  type ShowDesk,
  type Style,
} from "../../venue/world-show";
import { ProgramEditor } from "./world-program-editor";
import styles from "./world-show-controls.module.css";
export type VenueControls = {
  cameraMode: CameraMode;
  hide: () => void;
  photo: () => void;
  clip: (vertical?: boolean, onError?: () => void) => boolean;
  dance: (index: number) => void;
  setCameraMode: (value: CameraMode) => void;
  distanceSound: boolean;
  setDistanceSound: (value: boolean) => void;
  changeStyle: (value: Style) => void;
  publishProgram: (id: string, plan: Program) => void;
  directShow: (id: string, action: Command) => void;
  metrics: () => { fps: number; drawCalls: number; triangles: number } | undefined;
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
export function RoomControls({
  hide,
  controls,
  guest,
}: {
  controls: VenueControls;
  hide: () => void;
  guest?: WorldGuest;
}) {
  const [film, setFilm] = useState<"idle" | "busy" | "error">("idle");
  useEffect(() => {
    if (film === "busy") {
      const timer = setTimeout(() => setFilm("idle"), 12100);
      return () => clearTimeout(timer);
    }
  }, [film]);
  const read = useRef(controls.metrics);
  const [stats, setStats] = useState<ReturnType<VenueControls["metrics"]>>();
  useEffect(() => {
    const handle = setInterval(() => setStats(read.current()), 900);
    return () => clearInterval(handle);
  }, []);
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
        {copy.distance}
        <input
          type="checkbox"
          data-testid="venue-distance"
          checked={controls.distanceSound}
          onChange={(e) => controls.setDistanceSound(e.target.checked)}
        />
      </label>
      <div className={styles.capture}>
        <button type="button" data-testid="venue-photo" onClick={controls.photo}>
          {copy.photo}
        </button>
        <button
          type="button"
          data-testid="venue-clip"
          disabled={film === "busy" || stats === undefined}
          onClick={() => {
            if (controls.clip()) {
              controls.setCameraMode("cinema");
              setFilm("busy");
            } else setFilm("error");
          }}
        >
          {film === "busy" ? "● REC" : film === "error" ? copy.error : copy.clip}
        </button>
        <button
          type="button"
          data-testid="venue-shorts"
          disabled={film === "busy" || stats === undefined}
          onClick={() => {
            if (controls.clip(true, () => setFilm("error"))) {
              controls.setCameraMode("portrait");
              setFilm("busy");
            } else setFilm("error");
          }}
        >
          {
            {
              en: "9:16 · 12s silent",
              ko: "세로 9:16 · 무음 12초",
              ja: "縦 9:16 · 無音12秒",
            }[defaultLocale]
          }
        </button>
        <button type="button" data-testid="venue-clean" onClick={hide}>
          {copy.hide}
        </button>
      </div>
      <div className={styles.dances}>
        {copy.dance}
        {[1, 2, 3, 4, 5].map((n) => (
          <button key={n} type="button" onClick={() => controls.dance(n)}>
            {n}
          </button>
        ))}
        <button type="button" onClick={() => controls.dance(0)}>
          0 · {copy.stopDance}
        </button>
      </div>
      {stats && (
        <output className={styles.meter}>
          {stats.fps} FPS · {stats.drawCalls} {copy.calls}
        </output>
      )}
      {guest && <Wardrobe key={guest.id} guest={guest} save={controls.changeStyle} />}
    </>
  );
}
function Wardrobe({
  guest,
  save,
}: {
  guest: WorldGuest;
  save: VenueControls["changeStyle"];
}) {
  const [selection, select] = useState<Style>();
  const current = selection ?? guest.style ?? defaultStyle(guest.id);
  return (
    <details className={styles.wardrobe}>
      <summary>{copy.avatar}</summary>
      {(["outfit", "tone", "cut", "hair", "shape"] as const).map((key, i) => {
        const count = [12, 8, 4, 6, 4][i];
        function step(delta: number) {
          const next = { ...current, [key]: (current[key] + count + delta) % count };
          select(next);
          save(next);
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
      <p>{copy.saved}</p>
    </details>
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
  const [pending, setPending] = useState<Command | null>(null);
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
