import { sql } from "kysely";
import { passwordResetEmailConfig } from "../../../auth/password-reset-email";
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
    const checks = await sql<{
      moderation: boolean;
      recent: boolean;
      removed: number | null;
      capped: boolean | null;
    }>`
      select exists (select 1 from showcase_content_operators where expires_at is null or expires_at > now()) moderation,
      coalesce(completed_at >= now()-interval '26 hours',false) recent, removed, batch_limit_reached capped
      from (select 1) singleton left join venue_retention_status on trigger_kind='scheduled'
    `
      .execute(database)
      .catch(() => null);
    const status = checks?.rows[0];
    const readiness = [
      [label("Report operator", "신고 담당자", "通報担当"), status?.moderation],
      [
        label("Chat cleanup · 26h", "채팅 정리 · 26시간", "チャット整理 · 26時間"),
        status?.recent && !status.capped,
      ],
      [
        label("Reset email configured", "복구 메일 설정", "再設定メール設定"),
        !!passwordResetEmailConfig(),
      ],
      [
        label("Voice relay configured", "음성 중계 설정", "音声中継設定"),
        !!(
          process.env.TURNIX_API_TOKEN?.trim() ||
          (process.env.WEBRTC_TURN_URLS?.trim() &&
            process.env.WEBRTC_TURN_SECRET?.trim())
        ),
      ],
      [label("Set metrics", "공연 집계", "公演集計"), metricsEnabled()],
    ] as const;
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
        <section data-testid="operator-readiness">
          <h3>{label("Before opening", "개장 전 점검", "開場前チェック")}</h3>
          <ul style={{ paddingInlineStart: "1rem", lineHeight: 1.7 }}>
            {readiness.map(([title, ok]) => (
              <li key={title}>
                {title} ·{" "}
                <strong style={{ color: ok ? "#bcf592" : "#ffaf82" }}>
                  {ok === undefined
                    ? "—"
                    : ok
                      ? label("Ready", "확인", "確認済み")
                      : label("Review", "확인 필요", "要確認")}
                </strong>
              </li>
            ))}
          </ul>
          <small>
            {label(
              "Configuration only. Confirm inbox delivery and audio in rehearsal.",
              "설정 여부만 표시합니다. 실제 메일 수신과 음성 연결은 리허설에서 확인하세요.",
              "設定の確認のみです。メール受信と音声はリハーサルで確認してください。",
            )}
          </small>
        </section>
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
