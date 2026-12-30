"use client";
import Link from "next/link";
import { useEffect, useRef, useState } from "react";
import { label } from "../../i18n/launch";
import DiscoveryShell from "../discover/discovery-shell";
import { ListenerMixPanel } from "../playback/listener-mix";
import { useShowcasePlayer } from "../playback/showcase-player";
import { ServiceButton, ServiceLink } from "../service-ui";
import { MyNights } from "../showcases/my-nights";
import { GoingButton } from "../showcases/going-button";
import { LocalPerformanceTime } from "../showcases/public-performance-view";
import { publicPerformanceHref } from "../showcases/public-schedule-links";
import styles from "./listen.module.css";
import { Standby } from "./standby";

export default function Listen() {
  const { player, currentPerformance: show, listen } = useShowcasePlayer();
  const scheduled = player.schedule.filter((s) => s.status === "scheduled");
  const next = scheduled[0];
  const later = scheduled.slice(show ? 0 : 1, show ? 3 : 4);
  const connected = player.connection === "connected";
  const active = player.listening && player.playback === "playing";
  const click = useRef<{ id: string; start: number } | null>(null);
  const [timing, setTiming] = useState<{ id: string; ms: number }>();
  useEffect(() => {
    const request = click.current;
    if (!request) return;
    if (request.id !== show?.id || !connected) {
      click.current = null;
      return;
    }
    if (active) {
      setTiming({ id: request.id, ms: Math.round(performance.now() - request.start) });
      click.current = null;
    }
  }, [active, show?.id, connected]);
  return (
    <DiscoveryShell>
      <section className={styles.room} data-testid="listen-room">
        <div className={styles.tag}>
          SUBLEVEL 01　/　
          {!connected
            ? label("Connecting", "연결 중", "接続中")
            : show
              ? "ON AIR"
              : "STANDBY"}
        </div>
        <h1>
          {show?.artistName ??
            label("Between sets", "다음 공연 준비 중", "次のライブを準備中")}
        </h1>
        <p>
          {show?.title ??
            label(
              "Discover an artist while the stage is quiet.",
              "공연을 기다리며 새로운 아티스트를 만나 보세요.",
              "開演まで新しいアーティストを探そう。",
            )}
        </p>
        <div className={styles.row}>
          {show && connected ? (
            <ServiceButton
              tone="primary"
              disabled={active}
              onClick={() => {
                click.current = { id: show.id, start: performance.now() };
                setTiming(undefined);
                listen();
              }}
              data-testid="listen-now"
            >
              {active
                ? label("Playing", "재생 중", "再生中")
                : label("Listen live", "실시간 듣기", "ライブを聴く")}
            </ServiceButton>
          ) : (
            <ServiceLink tone="primary" href="/discover">
              {label("Explore tracks", "음원 탐색", "曲を探す")}
            </ServiceLink>
          )}
          <ServiceLink href="/venue">
            {label("Join the 3D floor", "3D 공연장 입장", "3Dフロアへ")}
          </ServiceLink>
        </div>
        {connected && !show && (
          <Standby key={next?.id} next={next} clock={player.estimatedServerTime} />
        )}
        {active && timing && timing.id === show?.id && (
          <small data-testid="listen-timing" style={{ color: "#e3e0e7" }}>
            {label(
              "Play to backing track",
              "버튼에서 반주 재생까지",
              "操作から伴奏再生まで",
            )}{" "}
            · {timing.ms} ms
          </small>
        )}
        <ListenerMixPanel />
        <MyNights schedule={connected ? player.schedule : undefined} />
        {connected && later.length > 0 && (
          <section className={styles.run} data-testid="listen-bill">
            <h2 className={styles.tag}>
              {show
                ? label("UP NEXT", "다음 공연", "次の公演")
                : label("LATER ON STAGE", "이후 라인업", "この後の出演")}
            </h2>
            {later.map((set) => (
              <div key={set.id}>
                <Link prefetch={false} href={publicPerformanceHref(set.id)}>
                  <LocalPerformanceTime value={set.startsAt} />
                  <strong>
                    {set.artistName}　/　{set.title} ↗
                  </strong>
                </Link>
                <GoingButton show={set} />
              </div>
            ))}
          </section>
        )}
        <p>
          {label(
            "Listen without an account. Sign in to dance, chat and follow.",
            "가입 없이 들을 수 있어요. 춤·채팅·팔로우는 로그인 후 이용하세요.",
            "登録なしで聴けます。ダンス・チャット・フォローにはログインが必要です。",
          )}
        </p>
        <div className={styles.row}>
          <ServiceLink href="/showcases">
            {label("Lineup", "라인업", "ラインナップ")} ↗
          </ServiceLink>
        </div>
      </section>
    </DiscoveryShell>
  );
}
