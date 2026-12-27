import { sql } from "kysely";
import { database } from "../../../db/database";
import { label } from "../../../i18n/launch";
import { isShowcaseOperator } from "../../../showcase/operators";
import { metricsEnabled } from "../../../showcase/set-metrics";
import { ServiceCard, ServiceNotice } from "../../service-ui";

export async function VenuePulse({ userId }: { userId: string }) {
  try {
    if (!(await isShowcaseOperator(database, userId))) return null;
    const {
      rows: [activity],
    } = await sql<{ fans: number; saves: number; sets: number; artists: number }>`
 select
 (select count(*)::int from artist_follows where created_at>=now()-interval '7 days') fans,
 (select count(*)::int from saved_tracks where created_at>=now()-interval '7 days') saves,
 count(*)::int as sets, count(distinct artist_user_id)::int as artists
 from performances where starts_at between now()-interval '7 days' and now()
 and status in ('live','scheduled','completed','interrupted')`.execute(database);
    const metrics = metricsEnabled()
      ? await sql<{
          peak: number;
          entries: number;
          reactions: number;
          offers: number;
          answers: number;
        }>`
 select coalesce(max(m.peak),0) as peak,coalesce(sum(m.entries),0)::int as entries,coalesce(sum(m.reactions),0)::int as reactions,coalesce(sum(m.offers),0)::int as offers,coalesce(sum(m.answers),0)::int as answers
 from showcase_metrics m join performances p on p.public_id=m.performance_id where p.starts_at between now()-interval '7 days' and now()`.execute(
          database,
        )
      : null;
    const totals = metrics?.rows[0];
    const tiles = [
      [label("New follows", "신규 팔로우", "新規フォロー"), activity.fans],
      [label("Track saves", "곡 저장", "楽曲保存"), activity.saves],
      [label("Sets started", "시작 공연", "公演"), activity.sets],
      [label("Artists", "아티스트", "アーティスト"), activity.artists],
      [label("Peak audience", "최고 동시 관객", "最大同時観客"), totals?.peak],
      [label("Room entries", "공연 중 입장", "入場"), totals?.entries],
      [label("Reactions", "반응", "リアクション"), totals?.reactions],
      [
        label("RTC offers / answers", "음성 제안 / 응답", "音声オファー / 応答"),
        totals && [totals.offers, totals.answers].join(" / "),
      ],
    ];
    return (
      <ServiceCard>
        <h2 data-testid="operator-pulse">SUBLEVEL 01　/　7D</h2>
        <dl
          style={{
            display: "grid",
            gridTemplateColumns: "repeat(auto-fit,minmax(min(100%,9rem),1fr))",
            gap: "1rem",
            marginBlock: "1rem",
          }}
        >
          {tiles.map(([key, value]) => (
            <div key={key}>
              <dt>{key}</dt>
              <dd style={{ margin: 0, fontSize: "1.6rem", fontWeight: 800 }}>
                {value ?? "—"}
              </dd>
            </div>
          ))}
        </dl>
        <small>
          {label(
            "Past 7 days at page load. Retained follows and saves. Entries include re-entry. Signalling does not confirm listening.",
            "페이지를 열 때 기준 최근 7일. 유지 중인 팔로우·저장, 재입장 포함. 연결 신호만으로 청취 여부를 확인할 수 없습니다.",
            "直近7日間。現在も有効なフォロー・保存、再入場を含みます。通信だけでは視聴を確認できません。",
          )}
        </small>
      </ServiceCard>
    );
  } catch {
    return (
      <ServiceNotice tone="error">
        {label(
          "Metrics unavailable",
          "집계를 불러오지 못했어요",
          "統計を取得できません",
        )}
      </ServiceNotice>
    );
  }
}
