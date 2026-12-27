"use client";
import { useEffect, useRef, useState } from "react";
import { defaultLocale } from "../../i18n/messages";
import { suggestCues } from "../../venue/world-arrangement";
import { analyzeSong } from "../../venue/world-audio-map";
import { type Command, commands, type Program } from "../../venue/world-show";
import css from "./world-show-controls.module.css";

const copy = {
  en: [
    "Cue sheet",
    "Analyze track",
    "Analyzing…",
    "Analysis unavailable",
    "Seconds",
    "Add cue",
    "Apply to stage",
    "Save preset",
    "Load preset",
    "Remove",
    "Already passed",
    "Applied",
    "Drops",
    "Saved",
    "No preset",
    "Tempo uncertain",
    "Unable to save",
    "Upcoming cues only",
  ],
  ko: [
    "연출 시간표",
    "곡 분석",
    "분석 중…",
    "분석 실패",
    "초",
    "예약 추가",
    "무대에 적용",
    "설정 저장",
    "불러오기",
    "삭제",
    "지난 시점",
    "적용됨",
    "드롭",
    "저장됨",
    "저장된 설정 없음",
    "박자 불확실",
    "저장 실패",
    "앞으로 남은 연출만 실행합니다",
  ],
  ja: [
    "演出タイムライン",
    "曲を分析",
    "分析中…",
    "分析失敗",
    "秒",
    "追加",
    "ステージに適用",
    "保存",
    "読み込み",
    "削除",
    "経過済み",
    "適用済み",
    "ドロップ",
    "保存済み",
    "未保存",
    "テンポ不明",
    "保存失敗",
    "今後の演出のみ実行します",
  ],
}[defaultLocale];
const blank: Program = { bpm: 0, offset: 0, drops: [], cues: [] };
export function ProgramEditor({
  id,
  duration,
  elapsed,
  active,
  send,
  names,
  hasCover,
}: {
  id: string;
  duration: number;
  elapsed: number;
  active?: Program;
  send: (id: string, p: Program) => void;
  names: string[];
  hasCover: boolean;
}) {
  const [plan, set] = useState<Program>(active ?? blank);
  const [at, when] = useState(Math.ceil(elapsed) + 5);
  const [action, choose] = useState<Command>("Fog");
  const [note, say] = useState("");
  const [busy, wait] = useState(false);
  const abort = useRef<AbortController | null>(null);
  useEffect(() => () => abort.current?.abort(), []);
  async function analyze() {
    const controller = new AbortController();
    abort.current = controller;
    wait(true);
    say("");
    try {
      if (duration > 600) throw Error();
      const res = await fetch(
        `/api/showcase/performances/${encodeURIComponent(id)}/audio`,
        { signal: controller.signal },
      );
      if (!res.ok || Number(res.headers.get("Content-Length")) > 50 * 1024 * 1024)
        throw Error();
      const map = await analyzeSong(await res.blob());
      if (controller.signal.aborted) return;
      set((p) => ({ ...p, bpm: map.bpm, offset: map.offset, drops: map.drops }));
      if (!map.bpm) say(copy[15]);
    } catch {
      if (!controller.signal.aborted) say(copy[3]);
    } finally {
      if (!controller.signal.aborted) wait(false);
    }
  }
  const key = "kc-light-preset-v1";
  function load() {
    try {
      const data = JSON.parse(localStorage.getItem(key) ?? "null");
      if (
        !Array.isArray(data) ||
        data.length > 12 ||
        !data.every(
          (c, i) =>
            Number.isInteger(c.at) &&
            c.at >= 0 &&
            c.at <= 600 &&
            commands.includes(c.action) &&
            (!i || c.at > data[i - 1].at),
        )
      )
        throw Error();
      set({
        ...plan,
        cues: data
          .filter((c) => c.at < duration && (c.action !== "Cover" || hasCover))
          .map(({ at, action }) => ({ at, action })),
      });
      say("");
    } catch {
      say(copy[14]);
    }
  }
  const suggested = suggestCues(plan, elapsed, duration);
  const marked = plan.drops.includes(at);
  const canMark =
    Number.isInteger(at) &&
    at >= 4 &&
    at <= 600 &&
    at < duration &&
    at > elapsed + 1 &&
    plan.drops.length < 10 &&
    plan.drops.every((t) => Math.abs(t - at) >= 4);
  const valid =
    Number.isInteger(at) &&
    at > elapsed &&
    at < duration &&
    at <= 600 &&
    plan.cues.length < 12 &&
    !plan.cues.some(
      (c) =>
        c.at === at ||
        (["Blackout", "Spotlight"].includes(c.action) &&
          ["Blackout", "Spotlight"].includes(action) &&
          Math.abs(c.at - at) < 4),
    );
  return (
    <details className={css.program}>
      <summary>
        {copy[0]} · {Math.floor(elapsed)} / {Math.ceil(duration)}s
      </summary>
      <button
        type="button"
        data-testid="analyze-song"
        disabled={busy}
        onClick={analyze}
      >
        {busy ? copy[2] : copy[1]}
      </button>
      <button
        type="button"
        disabled={busy || suggested.length === plan.cues.length}
        data-testid="suggest-cues"
        onClick={() => set({ ...plan, cues: suggested })}
      >
        {
          {
            en: "Draft remaining cues",
            ko: "남은 연출 초안 추가",
            ja: "残りの演出を提案",
          }[defaultLocale]
        }
      </button>
      <output data-testid="map-result">
        {plan.bpm ? `${plan.bpm} BPM` : ""} {note}
      </output>
      {plan.drops.length > 0 && (
        <p>
          {copy[12]}{" "}
          {plan.drops.map((t) => (
            <button
              type="button"
              key={t}
              aria-pressed={t === at}
              onClick={() => when(t)}
            >
              {t}s
            </button>
          ))}
        </p>
      )}
      <div>
        <input
          type="number"
          data-testid="cue-second"
          min={0}
          max={Math.floor(duration)}
          aria-label={copy[4]}
          value={Number.isFinite(at) ? at : ""}
          onChange={(e) => when(e.target.valueAsNumber)}
        />
        <select
          aria-label={copy[0]}
          value={action}
          onChange={(e) => choose(e.target.value as Command)}
        >
          {commands.map((cmd, i) => (
            <option key={cmd} value={cmd} disabled={cmd === "Cover" && !hasCover}>
              {names[i]}
            </option>
          ))}
        </select>
        <button
          type="button"
          disabled={!valid}
          onClick={() => {
            set({
              ...plan,
              cues: [...plan.cues, { at, action }].sort((a, b) => a.at - b.at),
            });
            when(at + 5);
          }}
        >
          {copy[5]}
        </button>
        <button
          type="button"
          data-testid="mark-drop"
          disabled={busy || (!marked && !canMark)}
          onClick={() =>
            set({
              ...plan,
              drops: marked
                ? plan.drops.filter((t) => t !== at)
                : [...plan.drops, at].sort((a, b) => a - b),
            })
          }
        >
          {marked
            ? { en: "Remove drop", ko: "드롭 삭제", ja: "ドロップ削除" }[defaultLocale]
            : { en: "Add drop", ko: "드롭 추가", ja: "ドロップ追加" }[defaultLocale]}
        </button>
        <button
          type="button"
          data-testid="apply-program"
          disabled={busy}
          onClick={() => send(id, plan)}
        >
          {copy[6]}
        </button>
      </div>
      <small>
        {active &&
        JSON.stringify(active.cues) === JSON.stringify(plan.cues) &&
        active.bpm === plan.bpm &&
        active.offset === plan.offset &&
        JSON.stringify(active.drops) === JSON.stringify(plan.drops)
          ? copy[11]
          : copy[17]}
      </small>
      {plan.cues.map((c) => (
        <p key={c.at}>
          {c.at}s · {names[commands.indexOf(c.action)]} {c.at <= elapsed && copy[10]}{" "}
          <button
            type="button"
            aria-label={`${copy[9]} ${c.at}`}
            onClick={() => set({ ...plan, cues: plan.cues.filter((row) => row !== c) })}
          >
            ×
          </button>
        </p>
      ))}
      <div>
        <button
          type="button"
          onClick={() => {
            try {
              localStorage.setItem(key, JSON.stringify(plan.cues));
              say(copy[13]);
            } catch {
              say(copy[16]);
            }
          }}
        >
          {copy[7]}
        </button>
        <button type="button" onClick={load}>
          {copy[8]}
        </button>
      </div>
    </details>
  );
}
