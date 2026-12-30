"use client";
import { useEffect, useState } from "react";
import { label } from "../../i18n/launch";
import type { ArtistPerformance } from "../../showcase/artist-performances";
import { remaining } from "../../showcase/calendar";
import { highlight } from "../../showcase/reaction-bins";
import { ServiceButton, ServiceLink } from "../service-ui";
import { PrintCard } from "../showcases/print-card";
import { useProgress } from "./studio-guide";
import styles from "./recap.module.css";

type Data = {
  artistName: string;
  artistPublicId: string;
  newFollowers: number;
  totals: {
    peak: number;
    entries: number;
    reactions: number;
    bins?: number[] | null;
  } | null;
};
export function Recap({ show }: { show: ArtistPerformance }) {
  const mark = useProgress();
  const [result, set] = useState<Data | "busy" | "error">();
  const [canShare, setCanShare] = useState(false);
  useEffect(() => setCanShare(typeof navigator.share === "function"), []);
  const [caption, setCaption] = useState<string>();
  const [copyState, setCopyState] = useState<"idle" | "copied" | "manual">("idle");
  async function load() {
    set("busy");
    try {
      const r = await fetch(
        `/api/engagement/performances/${encodeURIComponent(show.id)}?recap=1`,
        { cache: "no-store", signal: AbortSignal.timeout(9000) },
      );
      if (!r.ok) throw Error();
      set(await r.json());
      mark("result", true);
    } catch {
      set("error");
    }
  }
  if (!result || typeof result === "string")
    return (
      <ServiceButton
        data-testid="load-result"
        onClick={load}
        disabled={result === "busy"}
      >
        {result === "busy"
          ? "…"
          : result === "error"
            ? label("Try again", "다시 시도", "再試行")
            : label("Set results", "공연 결과", "公演結果")}
      </ServiceButton>
    );
  const bins = result.totals?.bins;
  const top = highlight(bins, result.totals?.reactions ?? 0);
  const duration = Date.parse(show.endsAt) - Date.parse(show.startsAt);
  const moment = (i: number) => {
    const ms = Math.floor((duration * i) / 8);
    const seconds = remaining(Math.floor(ms / 1000) * 1000).replace(/^00:/, "");
    return duration >= 8000
      ? seconds
      : `${seconds}.${String(ms % 1000).padStart(3, "0")}`;
  };
  const path = `/discover/artists/${encodeURIComponent(result.artistPublicId)}`;
  const section = top ? `${moment(top.index)} – ${moment(top.index + 1)}` : undefined;
  function preparePost() {
    if (result === undefined || typeof result === "string") return;
    setCopyState("idle");
    setCaption(
      [
        `${result.artistName} · ${show.title ?? "SUBLEVEL 01"} / FIRST STAGE`,
        label(
          "Thanks for being there.",
          "같은 무대에서 함께해 줘서 고마워요.",
          "一緒に過ごしてくれてありがとう。",
        ),
        section
          ? `${label("Biggest response", "가장 뜨거웠던 순간", "反応のピーク")} · ${section}`
          : null,
        new URL(path, location.origin).href,
      ]
        .filter(Boolean)
        .join("\n"),
    );
  }
  const stats: [string, string][] = [
    [
      label("PEAK AUDIENCE", "최고 동시 관객", "最大同時観客"),
      String(result.totals?.peak ?? "—"),
    ],
    [
      label("REACTIONS", "관객 반응", "リアクション"),
      String(result.totals?.reactions ?? "—"),
    ],
    [label("NEW FOLLOWS", "신규 팔로우", "新規フォロー"), String(result.newFollowers)],
  ];
  return (
    <div data-testid="recap" style={{ maxWidth: "100%", overflowWrap: "anywhere" }}>
      <dl className={styles.metrics}>
        {[
          ...stats,
          [
            label("ROOM ENTRIES", "입장 횟수", "入場回数"),
            String(result.totals?.entries ?? "—"),
          ],
        ].map(([k, v]) => (
          <div key={k}>
            <dt>{k}</dt>
            <dd>{v}</dd>
          </div>
        ))}
      </dl>
      {top && bins && (
        <figure className={styles.figure} data-testid="reaction-graph">
          <figcaption>
            {label("Biggest response", "반응이 가장 많았던 구간", "反応のピーク")} ·{" "}
            {moment(top.index)} – {moment(top.index + 1)} · {top.peak}
          </figcaption>
          <ol>
            {bins.map((value, i) => (
              <li key={moment(i)} title={`${moment(i)} – ${moment(i + 1)} · ${value}`}>
                <span className="sr-only">
                  {moment(i)} – {moment(i + 1)}{" "}
                </span>
                {value}
                <i
                  data-peak={value === top.peak}
                  style={{ height: (value / top.peak) * 50 + 2 }}
                />
              </li>
            ))}
          </ol>
          <div>
            <span>0:00</span>
            <span>{moment(8)}</span>
          </div>
        </figure>
      )}
      <small>
        {label(
          "Room peak includes lite, excludes /listen. Entries include returns. Reactions can repeat. Follows still active. — unavailable",
          "경량 포함, 청취 전용 페이지 제외. 재입장과 반복 반응을 포함하며 팔로우는 유지 중인 수입니다. — 집계 없음",
          "軽量モードを含み、視聴専用は除外。再入場と複数の反応を含みます。現在有効なフォロー。— 未集計",
        )}
      </small>
      <div style={{ display: "flex", gap: 6, flexWrap: "wrap" }}>
        <ServiceLink
          href={`/discover/artists/${encodeURIComponent(result.artistPublicId)}`}
        >
          {label("Artist page", "아티스트 페이지", "アーティストページ")} ↗
        </ServiceLink>
        <ServiceButton
          data-testid="recap-caption"
          aria-expanded={!!caption}
          onClick={() => (caption ? setCaption(undefined) : preparePost())}
        >
          {label("Share text", "공유 문구", "シェア文")}
        </ServiceButton>
        <PrintCard
          show={{
            artistName: result.artistName,
            title: show.title ?? "SUBLEVEL 01",
            path,
            highlight:
              top && bins && section
                ? { bins, peak: top.peak, range: section }
                : undefined,
            startsAt: show.startsAt,
            coverUrl: show.coverUrl,
            stats,
          }}
        />
      </div>
      {caption && (
        <div>
          <textarea
            data-testid="share-text"
            aria-label={label("Share text", "공유 문구", "シェア文")}
            rows={5}
            style={{ width: "100%", boxSizing: "border-box" }}
            readOnly
            value={caption}
            onFocus={(e) => e.currentTarget.select()}
          />
          <ServiceButton
            onClick={async () => {
              try {
                await navigator.clipboard.writeText(caption);
                setCopyState("copied");
              } catch {
                setCopyState("manual");
              }
            }}
          >
            {copyState === "copied"
              ? label("Copied", "복사됨", "コピー済み")
              : label("Copy", "복사", "コピー")}
          </ServiceButton>
          {canShare && (
            <ServiceButton
              data-testid="share-recap"
              onClick={async () => {
                try {
                  await navigator.share({ text: caption });
                  setCopyState("idle");
                } catch (e) {
                  if (!(e instanceof DOMException && e.name === "AbortError"))
                    setCopyState("manual");
                }
              }}
            >
              {label("Share thank-you", "감사 글 공유", "お礼をシェア")}
            </ServiceButton>
          )}
          {copyState === "manual" && (
            <p role="status">
              {label(
                "Select the text above to copy it.",
                "위 문구를 선택해 직접 복사하세요.",
                "上の文章を選択してコピーしてください。",
              )}
            </p>
          )}
        </div>
      )}
    </div>
  );
}
