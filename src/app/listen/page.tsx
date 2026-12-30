"use client";
import { label } from "../../i18n/launch";
import DiscoveryShell from "../discover/discovery-shell";
import { ListenerMixPanel } from "../playback/listener-mix";
import { useShowcasePlayer } from "../playback/showcase-player";
import { ServiceButton, ServiceLink } from "../service-ui";
import { publicPerformanceHref } from "../showcases/public-schedule-links";
import styles from "./listen.module.css";
import { Standby } from "./standby";

export default function Listen() {
  const { player, currentPerformance: show, listen } = useShowcasePlayer();
  const next = player.schedule.find((s) => s.status === "scheduled");
  const connected = player.connection === "connected";
  const active = player.listening && player.playback === "playing";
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
              onClick={listen}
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
        <ListenerMixPanel />
        <p>
          {label(
            "Listen without an account. Sign in to dance, chat and follow.",
            "가입 없이 들을 수 있어요. 춤·채팅·팔로우는 로그인 후 이용하세요.",
            "登録なしで聴けます。ダンス・チャット・フォローにはログインが必要です。",
          )}
        </p>
        <div className={styles.row}>
          {next && show && (
            <ServiceLink href={publicPerformanceHref(next.id)}>
              {label("Up next", "다음 공연", "次の公演")} · {next.artistName}
            </ServiceLink>
          )}
          <ServiceLink href="/showcases">
            {label("Lineup", "라인업", "ラインナップ")} ↗
          </ServiceLink>
        </div>
      </section>
    </DiscoveryShell>
  );
}
