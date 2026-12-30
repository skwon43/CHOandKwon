"use client";
import Link from "next/link";
import { useEffect, useState } from "react";
import { label } from "../../i18n/launch";
import { remaining } from "../../showcase/calendar";
import type { ShowcasePerformanceView } from "../../showcase/types";
import { GoingButton } from "../showcases/going-button";
import { publicPerformanceHref } from "../showcases/public-schedule-links";
import styles from "./listen.module.css";

type Track = {
  ownerPublicId: string;
  title: string;
  artistName: string | null;
  ownerDisplayName: string;
};
export function Standby({
  next,
  clock,
}: {
  next?: ShowcasePerformanceView;
  clock: () => number;
}) {
  const [until, setUntil] = useState<number>();
  const [artists, setArtists] = useState<Track[]>([]);
  const [catalog, setCatalog] = useState<"loading" | "ready" | "error">("loading");
  const [attempt, retry] = useState(0);
  const start = next?.startsAt;
  useEffect(() => {
    if (!start) return;
    const refresh = () => {
      if (!document.hidden && clock()) setUntil(Date.parse(start) - clock());
    };
    refresh();
    const timer = window.setInterval(refresh, 1000);
    document.addEventListener("visibilitychange", refresh);
    return () => {
      window.clearInterval(timer);
      document.removeEventListener("visibilitychange", refresh);
    };
  }, [start, clock]);
  useEffect(() => {
    if (start) return;
    let active = true;
    setCatalog("loading");
    const cancel = new AbortController();
    const timer = window.setTimeout(() => cancel.abort(), attempt ? 12000 : 7500);
    void fetch("/api/discovery/tracks", { cache: "no-store", signal: cancel.signal })
      .then(async (r) => {
        if (!r.ok) throw new Error("Artist list unavailable");
        const { items }: { items: Track[] } = await r.json();
        const seen = new Set<string>();
        const rows = items.filter((t) => {
          if (seen.has(t.ownerPublicId)) return false;
          seen.add(t.ownerPublicId);
          return true;
        });
        if (active && !cancel.signal.aborted) {
          setArtists(rows.slice(0, 3));
          setCatalog("ready");
        }
      })
      .catch(() => {
        if (active) setCatalog("error");
      })
      .finally(() => window.clearTimeout(timer));
    return () => {
      active = false;
      cancel.abort();
      window.clearTimeout(timer);
    };
  }, [start, attempt]);
  if (next)
    return (
      <>
        <Link
          prefetch={false}
          href={publicPerformanceHref(next.id)}
          className={styles.bill}
          data-testid="next-bill"
        >
          <span>
            {label("UP NEXT", "다음 공연", "次の公演")} ·{" "}
            {until === undefined
              ? "…"
              : until > 0
                ? `T − ${remaining(until)}`
                : label("Checking stage…", "무대 확인 중", "確認中…")}
          </span>
          <strong>
            {next.artistName} / {next.title} ↗
          </strong>
          <time dateTime={next.startsAt}>
            {new Date(next.startsAt).toLocaleString()}
          </time>
        </Link>
        {next.status === "scheduled" && (until === undefined || until > 0) && (
          <div className={styles.row}>
            <GoingButton show={next} until={until} />
          </div>
        )}
      </>
    );
  if (catalog === "loading")
    return (
      <p role="status">
        {label("Finding artists…", "아티스트를 찾는 중…", "アーティストを検索中…")}
      </p>
    );
  if (catalog === "error")
    return (
      <div className={styles.row} data-testid="discovery-retry">
        <span role="status">
          {label(
            "Artists unavailable.",
            "아티스트 목록을 불러오지 못했어요.",
            "アーティストを読み込めません。",
          )}
        </span>
        <button
          type="button"
          className="service-button"
          onClick={() => retry((x) => x + 1)}
        >
          {label("Try again", "다시 시도", "再試行")}
        </button>
      </div>
    );
  return (
    <section className={styles.crate} data-testid="room-discovery">
      <h2>
        {artists.length
          ? label("New on the floor", "새로 만나는 아티스트", "新着アーティスト")
          : label("Your first set", "첫 공연 준비", "初めてのステージ")}
      </h2>
      {artists.length ? (
        <div>
          {artists.map((track, i) => (
            <Link
              key={track.ownerPublicId}
              prefetch={false}
              href={`/discover/artists/${encodeURIComponent(track.ownerPublicId)}`}
            >
              <span>0{i + 1}　↗</span>
              <strong>{track.artistName || track.ownerDisplayName}</strong>
              <small>{track.title}</small>
            </Link>
          ))}
        </div>
      ) : (
        <Link prefetch={false} href="/tracks#upload-audio">
          {label(
            "Bring an original track to the stage",
            "내 곡으로 무대 준비하기",
            "自分の曲でステージへ",
          )}{" "}
          ↗
        </Link>
      )}
    </section>
  );
}
