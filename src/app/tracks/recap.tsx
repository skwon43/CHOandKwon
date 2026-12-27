"use client";
import { useState } from "react";
import { label } from "../../i18n/launch";
import type { ArtistPerformance } from "../../showcase/artist-performances";
import { ServiceButton } from "../service-ui";
import { PrintCard } from "../showcases/print-card";

type Data = {
  artistName: string;
  artistPublicId: string;
  newFollowers: number;
  totals: { peak: number; entries: number; reactions: number } | null;
};
export function Recap({ show }: { show: ArtistPerformance }) {
  const [result, set] = useState<Data | "busy" | "error">();
  async function load() {
    set("busy");
    try {
      const r = await fetch(
        `/api/engagement/performances/${encodeURIComponent(show.id)}?recap=1`,
        { cache: "no-store", signal: AbortSignal.timeout(9000) },
      );
      if (!r.ok) throw Error();
      set(await r.json());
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
      {stats.map(([k, v]) => (
        <p key={k}>
          {k}　<strong>{v}</strong>
        </p>
      ))}
      <small>
        {label(
          "3D room peak incl. lite · follows still active · — unavailable",
          "경량 모드 포함 · 현재 유지 중인 팔로우 · — 집계 없음",
          "軽量モードを含む · 現在も有効なフォロー · — 未集計",
        )}
      </small>
      <div style={{ display: "flex", gap: 6, flexWrap: "wrap" }}>
        <PrintCard
          show={{
            artistName: result.artistName,
            title: show.title ?? "SUBLEVEL 01",
            path: `/discover/artists/${encodeURIComponent(result.artistPublicId)}`,
            startsAt: show.startsAt,
            coverUrl: show.coverUrl,
            stats,
          }}
        />
      </div>
    </div>
  );
}
