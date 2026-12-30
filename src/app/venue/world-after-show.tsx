"use client";

import Link from "next/link";
import { useEffect, useRef, useState } from "react";
import { label } from "../../i18n/launch";
import type { ShowcasePerformanceView } from "../../showcase/types";
import type { VenueFollows } from "../../venue/world-follow";
import { finishedSet } from "../../venue/world-stage-program";
import { useShowcasePlayer } from "../playback/showcase-player";
import { GoingButton } from "../showcases/going-button";
import { LocalPerformanceTime } from "../showcases/public-performance-view";
import { publicPerformanceHref } from "../showcases/public-schedule-links";
import { WorldFollowButton } from "./world-follow-button";
import styles from "./world-journey.module.css";
import { journeyCopy as copy } from "./world-journey-copy";

type Booking = Pick<
  ShowcasePerformanceView,
  "id" | "status" | "artistPublicId" | "startsAt"
>;

export function AfterShow({
  viewerId,
  current,
  connected,
  lastServerTime,
  follows,
}: {
  viewerId: string;
  current?: ShowcasePerformanceView;
  connected: boolean;
  lastServerTime: () => number;
  follows: VenueFollows;
}) {
  const previous = useRef<ShowcasePerformanceView | undefined>(undefined);
  const [ended, setEnded] = useState<ShowcasePerformanceView>();
  useEffect(() => {
    if (!connected) return;
    const done = finishedSet(previous.current, current, lastServerTime());
    previous.current = current;
    if (done) setEnded(done);
  }, [connected, current, lastServerTime]);
  useEffect(() => {
    if (!ended) return;
    const timer = window.setTimeout(
      () => setEnded(undefined),
      Math.max(0, Date.parse(ended.endsAt) + 45_000 - lastServerTime()),
    );
    return () => window.clearTimeout(timer);
  }, [ended, lastServerTime]);

  if (!ended || !connected) return null;
  if (ended.artistPublicId === viewerId) {
    if (current?.artistPublicId === viewerId) return null;
    return (
      <div className={styles.extra} data-testid="artist-after-show">
        <div className={styles.row}>
          <div className={styles.copy}>
            <span className={styles.tag}>{copy.justPlayed}</span>
            <strong>{ended.title}</strong>
          </div>
          <button
            type="button"
            className={styles.close}
            aria-label={copy.dismiss}
            onClick={() => setEnded(undefined)}
          >
            ×
          </button>
        </div>
        <Link href="/tracks#my-performances" prefetch={false}>
          {label(
            "See results & thank your crowd",
            "결과 확인하고 관객에게 감사 전하기",
            "結果を確認してお礼を伝える",
          )}{" "}
          ↗
        </Link>
      </div>
    );
  }
  const artistId = ended.artistPublicId;
  return (
    <div className={styles.extra} data-testid="world-after-show">
      <div className={styles.row}>
        <div className={styles.copy}>
          <span className={styles.tag}>{copy.justPlayed}</span>
          <strong>{ended.artistName}</strong>
          <span>{ended.title}</span>
        </div>
        <WorldFollowButton
          follows={follows}
          viewerId={viewerId}
          artistId={artistId}
          stageArtist={ended.artistName}
        />
        <button
          type="button"
          className={styles.close}
          aria-label={copy.dismiss}
          onClick={() => setEnded(undefined)}
        >
          ×
        </button>
      </div>
      <Link
        data-testid="after-artist"
        prefetch={false}
        href={`/discover/artists/${encodeURIComponent(artistId)}`}
      >
        {label(
          "More from this artist",
          "이 아티스트 더 보기",
          "アーティストをもっと見る",
        )}{" "}
        ↗
      </Link>
      <NextBooking key={ended.id} artistId={artistId} />
    </div>
  );
}

function NextBooking({ artistId }: { artistId: string }) {
  // A new booking can arrive after this card opens. Reuse the room's live lineup.
  const {
    player: { schedule },
  } = useShowcasePlayer();
  const [next, setNext] = useState<Booking | null | undefined>();
  const [failed, setFailed] = useState(false);
  useEffect(() => {
    const booked = schedule.find(
      (item) => item.artistPublicId === artistId && item.status === "scheduled",
    );
    setFailed(false);
    setNext(booked);
    if (booked) return;
    // The public artist schedule can extend beyond the room's limited lineup.
    const controller = new AbortController();
    const { signal } = controller;
    void fetch(`/api/showcase/schedule?artist=${encodeURIComponent(artistId)}`, {
      signal,
      cache: "no-store",
    })
      .then(async (response) => {
        if (!response.ok) throw new Error("Schedule unavailable");
        const { items }: { items: Booking[] } = await response.json();
        if (!signal.aborted)
          setNext(
            items.find(
              (item) => item.status === "scheduled" && item.artistPublicId === artistId,
            ) ?? null,
          );
      })
      .catch(() => {
        if (!signal.aborted) setFailed(true);
      });
    return () => controller.abort();
  }, [artistId, schedule]);
  if (failed)
    return (
      <small>
        {label(
          "Next set unavailable",
          "다음 일정을 불러오지 못했어요",
          "次回の予定を確認できません",
        )}
      </small>
    );
  if (next === undefined) return null;
  if (!next) return <small>{copy.unscheduled}</small>;
  return (
    <div style={{ display: "grid", gap: 6, marginTop: 8 }}>
      <Link href={publicPerformanceHref(next.id)} prefetch={false}>
        {copy.nextShow} · <LocalPerformanceTime value={next.startsAt} />
      </Link>
      <GoingButton key={next.id} show={next} />
    </div>
  );
}
