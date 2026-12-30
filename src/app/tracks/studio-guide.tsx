"use client";
import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useState,
  type ReactNode,
} from "react";
import { label } from "../../i18n/launch";
import styles from "./tracks.module.css";

type Stage = "track" | "preview" | "booked" | "result";
type Flags = Partial<Record<Stage, boolean>>;
const Progress = createContext<Flags>({});
const Update = createContext<(step: Stage, value: boolean) => void>(() => {});
export function StudioProgress({ children }: { children: ReactNode }) {
  const [steps, set] = useState<Flags>({});
  const mark = useCallback(
    (step: Stage, value: boolean) =>
      set((prev) => (prev[step] === value ? prev : { ...prev, [step]: value })),
    [],
  );
  return (
    <Update.Provider value={mark}>
      <Progress.Provider value={steps}>{children}</Progress.Provider>
    </Update.Provider>
  );
}
export function useProgress() {
  return useContext(Update);
}
export function BookingProgress({ booked }: { booked: boolean }) {
  const mark = useProgress();
  useEffect(() => {
    mark("booked", booked);
  }, [mark, booked]);
  return null;
}
export function Guide({ expanded }: { expanded: boolean }) {
  const steps = useContext(Progress);
  const count = Object.values(steps).filter(Boolean).length;
  return (
    <details
      open={expanded}
      className={styles.guide}
      id="first-set"
      data-testid="first-set"
    >
      <summary>
        {label(
          "Your first set in four steps",
          "첫 공연 준비 4단계",
          "初ステージまでの4ステップ",
        )}{" "}
        <span data-testid="studio-progress">{count} / 4</span>
      </summary>
      <progress
        value={count}
        max={4}
        aria-label={label("Studio steps", "스튜디오 진행률", "スタジオ進捗")}
      />
      <small>
        {label(
          "Tracks and bookings on this page. Preview and results are checked as you open them here.",
          "이 페이지의 트랙과 공연 기준입니다. 미리듣기와 결과 확인은 현재 화면에서만 표시해요.",
          "このページの曲と公演が対象です。試聴と結果の確認はこの画面のみです。",
        )}
      </small>
      <ol>
        <li data-done={!!steps.track}>
          <a href="#upload-audio">
            {label(
              "Upload an original MP3 or WAV you can share.",
              "공유할 권리가 있는 MP3 또는 WAV를 올리세요.",
              "共有できる自作のMP3かWAVをアップロード。",
            )}
          </a>
        </li>
        <li data-done={!!steps.preview}>
          <a href="#studio-tracks">
            {label(
              "Preview your track. For live vocals, rehearse privately with headphones.",
              "미리듣기를 누르세요. 라이브 보컬을 쓰려면 헤드폰으로 비공개 리허설을 해 보세요.",
              "楽曲をプレビューし、非公開リハーサルでヘッドホンを使いマイクをチェック。",
            )}
          </a>
        </li>
        <li data-done={!!steps.booked}>
          {label(
            "Book a set or join the public queue. Enter the venue and switch on the mic only if you want to sing live.",
            "준비되면 공개 공연 대기열에 등록하세요. 공연장에서 라이브를 원할 때만 마이크를 켜세요.",
            "準備ができたら公開キューへ。会場で歌うときだけマイクをオンにしてください。",
          )}
        </li>
        <li data-done={!!steps.result}>
          <a href="#my-performances">
            {label(
              "After the set, check your results and prepare a thank-you post.",
              "공연을 마치면 결과를 확인하고 감사 글을 준비하세요.",
              "終演後に結果を確認し、お礼の投稿を準備。",
            )}
          </a>
        </li>
      </ol>
    </details>
  );
}
