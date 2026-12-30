import { database } from "../../db/database";
import { label } from "../../i18n/launch";
import { artistWeek } from "../../showcase/artist-week";
import { metricsEnabled } from "../../showcase/set-metrics";
import styles from "./tracks.module.css";

export async function ArtistWeek({ userId }: { userId: string }) {
  const data = await artistWeek(userId)
    .execute(database)
    .catch(() => null);
  const row = data?.rows[0];
  if (!row)
    return (
      <p role="status">
        {label(
          "Weekly summary unavailable.",
          "주간 요약을 불러올 수 없어요.",
          "週間集計を取得できません。",
        )}
      </p>
    );
  const shows = (n: number) => label(n === 1 ? "set" : "sets", "공연", "公演");
  const fans = (n: number) =>
    label(n === 1 ? "new follow" : "new follows", "신규 팔로우", "新規フォロー");
  const visible = metricsEnabled() && row.measured > 0;
  return (
    <details className={styles.guide} data-testid="artist-week">
      <summary>
        {label("My last 7 days", "나의 최근 7일", "自分の直近7日間")}　/　{row.sets}{" "}
        {shows(row.sets)} · {row.fans} {fans(row.fans)}
      </summary>
      <p>
        {label("Previous 7 days", "이전 7일", "前の7日間")}　/　{row.prior_sets}{" "}
        {shows(row.prior_sets)} · {row.prior_fans} {fans(row.prior_fans)}
      </p>
      {visible && (
        <p>
          {label("Measured sets", "집계된 공연", "計測した公演")} {row.measured}/
          {row.sets} · {label("Room peak", "최고 동시 관객", "最大同時観客")} {row.peak}{" "}
          · {label("Reactions", "반응", "反応")} {row.reactions}
        </p>
      )}
      <small>
        {label(
          "Started sets include interruptions. Only follows still active are counted, across all pages. Room counts exclude guest listening.",
          "중단된 공연을 포함합니다. 모든 페이지에서 발생한 팔로우 중 현재 유지된 건만 셉니다. 청취 전용 페이지 관객은 제외합니다.",
          "中断した公演を含みます。全ページで現在も有効なフォローのみ集計。視聴専用ページの人数は除外。",
        )}
      </small>
    </details>
  );
}
