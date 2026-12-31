import { sql } from "kysely";
import { passwordResetEmailConfig } from "../../../auth/password-reset-email";
import { supportContact } from "../../../auth/support-contact";
import { database } from "../../../db/database";
import { label } from "../../../i18n/launch";
import { isShowcaseOperator } from "../../../showcase/operators";
import { metricsEnabled } from "../../../showcase/set-metrics";
import {
  percentOf,
  weeklyActivation,
  weeklyActivity,
} from "../../../showcase/weekly-activity";
import { ServiceCard, ServiceNotice } from "../../service-ui";

import { floorCount, openingChecks } from "../../../showcase/room-budget";
import { worldMode } from "../../../venue/world-environment";
import { worldRoomKey } from "../../../venue/world-server";
import { SoundBudget } from "./sound-budget";

export async function VenuePulse({ userId }: { userId: string }) {
  try {
    if (!(await isShowcaseOperator(database, userId))) return null;
    const mode = worldMode();
    const [
      {
        rows: [activity],
      },
      activation,
      floor,
      guard,
    ] = await Promise.all([
      weeklyActivity.execute(database),
      weeklyActivation
        .execute(database)
        .then((r) => r.rows[0])
        .catch(() => null),
      mode
        ? floorCount(worldRoomKey(mode))
            .execute(database)
            .then((r) => r.rows[0]?.audience)
            .catch(() => undefined)
        : undefined,
      openingChecks
        .execute(database)
        .then((r) => r.rows[0])
        .catch(() => undefined),
    ]);
    const limit = Number(process.env.WORLD_AUDIENCE_LIMIT);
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
      recent: boolean;
      removed: number | null;
      capped: boolean | null;
      completed: string | null;
      manual: string | null;
      manual_removed: number | null;
    }>`
      select coalesce(s.completed_at between now()-interval '26 hours' and now(),false) recent, s.removed, s.batch_limit_reached capped,
      to_char(s.completed_at at time zone 'UTC','YYYY-MM-DD HH24:MI') completed,
      to_char(m.completed_at at time zone 'UTC','YYYY-MM-DD HH24:MI') manual, m.removed manual_removed
      from (select 1) singleton left join venue_retention_status s on s.trigger_kind='scheduled'
      left join venue_retention_status m on m.trigger_kind='manual'
    `
      .execute(database)
      .catch(() => null);
    const status = checks?.rows[0];
    const readiness = [
      [
        label("Rights & account contact", "권리·계정 문의처", "権利・アカウント窓口"),
        !!supportContact(process.env.KC_SUPPORT_EMAIL),
      ],
      [
        label(
          "Report coverage · next hour",
          "향후 1시간 신고 처리 권한",
          "次の1時間の通報対応権限",
        ),
        guard?.coverage,
      ],
      [
        label(
          "No public messages older than 48h",
          "48시간 지난 공개 채팅 잔여 없음",
          "48時間以上の公開チャットなし",
        ),
        guard && !guard.overdue,
      ],
      [label("Report operator", "신고 담당자", "通報担当"), guard?.moderation],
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
    const gaps = readiness.filter(([, ok]) => ok !== true).length;
    const tiles = [
      [label("Distinct fans", "팔로우한 관객", "フォローした人"), activity.listeners],
      [
        label(
          "Artists gaining fans",
          "팬을 얻은 아티스트",
          "新規ファンを得たアーティスト",
        ),
        activity.reached,
      ],
      [
        label("Follows during sets", "공연 중 팔로우", "公演中のフォロー"),
        activity.during,
      ],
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
        <section data-testid="weekly-connections">
          <h3>
            {label(
              "Weekly new artist–fan connections",
              "주간 신규 아티스트·팬 연결",
              "週間の新規アーティスト・ファン接点",
            )}
          </h3>
          <strong
            data-testid="weekly-pairs"
            style={{ fontSize: "2rem", color: "#dcfb84" }}
          >
            {activity.fans}
          </strong>
          <p data-testid="weekly-delta">
            {label(
              "Previous 7 days · retained pairs",
              "직전 7일 · 유지 중인 팔로우 쌍",
              "前の7日間 · 継続中のフォロー",
            )}{" "}
            {activity.priorFans}　/　Δ {activity.fans > activity.priorFans ? "+" : ""}
            {activity.fans - activity.priorFans}
          </p>
          <p>
            {label(
              "Active follow pairs created in the last 7 days. Re-following counts again. Set times do not prove attendance.",
              "최근 7일 동안 생성되어 현재 유지 중인 팔로우 쌍입니다. 재팔로우도 포함하며 공연 시간과 일치해도 실제 청취를 뜻하지는 않습니다.",
              "過去7日間の現在有効なフォロー関係。再フォローを含みます。公演中のフォローは視聴を示すものではありません。",
            )}
          </p>
        </section>
        <section data-testid="activation">
          <h3>
            {label("New accounts · 7 days", "최근 7일 가입자", "直近7日の新規登録")}
          </h3>
          {activation ? (
            <>
              <p>
                {label(
                  "Joined → uploaded → started a set",
                  "가입 → 업로드 → 공연 시작",
                  "登録 → アップロード → 出演",
                )}
                　
                <strong>
                  {activation.signups} → {activation.uploads} → {activation.debut}
                </strong>
              </p>
              <p>
                {label(
                  "New accounts following an artist",
                  "신규 가입자 중 팔로우한 사람",
                  "新規登録後にフォロー",
                )}
                　{activation.connected} / {activation.signups}
              </p>
              <p>
                {label(
                  "Last week's artists back on stage",
                  "이전 7일 출연자 중 다시 공연한 사람",
                  "前週から再出演",
                )}
                　{activation.returning} / {activation.previous}
              </p>
              <dl
                data-testid="weekly-rates"
                style={{
                  display: "grid",
                  gridTemplateColumns: "repeat(auto-fit,minmax(min(100%,10rem),1fr))",
                  gap: "1rem",
                }}
              >
                {(
                  [
                    [
                      label("Accounts uploading", "가입 후 업로드", "新規登録から投稿"),
                      activation.uploads,
                      activation.signups,
                    ],
                    [
                      label(
                        "Uploaders starting a set",
                        "업로드 후 공연",
                        "投稿者の出演",
                      ),
                      activation.debut,
                      activation.uploads,
                    ],
                    [
                      label(
                        "New accounts following",
                        "가입 후 팔로우",
                        "新規登録からフォロー",
                      ),
                      activation.connected,
                      activation.signups,
                    ],
                    [
                      label("Artists returning", "재출연", "再出演"),
                      activation.returning,
                      activation.previous,
                    ],
                  ] as const
                ).map(([title, n, d]) => (
                  <div key={title}>
                    <dt>{title}</dt>
                    <dd
                      style={{
                        margin: 0,
                        fontWeight: 700,
                        fontSize: "1.3rem",
                        color: "#ffb997",
                      }}
                    >
                      {percentOf(n, d)}{" "}
                      <small style={{ color: "#dfd9e3", fontSize: ".8rem" }}>
                        ({n}/{d})
                      </small>
                    </dd>
                  </div>
                ))}
              </dl>
              <small>
                {label(
                  "Counts include inactive uploads and interrupted sets. A follow must still be active. Repeat performers use two consecutive 7-day windows.",
                  "비활성 음원과 중단된 공연을 포함하고 팔로우는 유지 중인 건만 셉니다. 재출연은 연속한 두 7일 구간을 비교합니다.",
                  "非公開の楽曲と中断した公演を含みます。現在有効なフォローのみ。再出演は連続する7日間同士の比較です。",
                )}
              </small>
            </>
          ) : (
            <p role="status">
              {label("Summary unavailable", "집계 불가", "集計できません")}
            </p>
          )}
        </section>
        <section data-testid="operator-readiness">
          <h3>{label("Before opening", "개장 전 점검", "開場前チェック")}</h3>
          <p
            data-testid="opening-review"
            style={{ color: gaps ? "#ffaf82" : "#bcf592" }}
          >
            {label("Checks needing review", "확인이 필요한 항목", "要確認項目")} ·{" "}
            {gaps} / {readiness.length}
          </p>
          {guard?.moderation === false ? (
            <p data-testid="report-coverage-gap" role="status">
              {label(
                "No active report reviewer. Reports are saved. Arrange content access for a reviewer before opening and check both pending queues.",
                "유효한 신고 담당 권한이 없습니다. 신고는 계속 보관됩니다. 입장 전에 담당자의 콘텐츠 권한을 확인하고 접수·검토 중 목록을 모두 점검하세요.",
                "有効な通報担当権限がありません。通報は保存されます。開場前に担当者の権限を確認し、受付済みと確認中の両方を確認してください。",
              )}
            </p>
          ) : (
            guard?.coverage === false && (
              <p data-testid="report-coverage-short">
                {label(
                  "Confirm a report handler through the end of the show.",
                  "공연 종료까지 신고 담당자의 권한과 대기 여부를 확인하세요.",
                  "終演までの担当権限と待機を確認してください。",
                )}
              </p>
            )
          )}
          {guard?.overdue && (
            <p>
              {label(
                "Review scheduled cleanup logs before opening.",
                "개장 전 예약 정리 실행 기록을 확인하세요.",
                "開場前に定期削除のログを確認してください。",
              )}
            </p>
          )}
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
          <p>
            {label("Room audience limit", "공연장 관객 상한", "観客数上限")} ·{" "}
            {Number.isSafeInteger(limit) && limit > 0
              ? limit
              : label("Not set", "미설정", "未設定")}
          </p>
          <p data-testid="floor-count">
            {label(
              "Room audience at page load",
              "페이지를 열 때 공연장 관객",
              "読込時の会場の観客",
            )}{" "}
            · {floor ?? "—"}
            {floor !== undefined &&
              Number.isSafeInteger(limit) &&
              limit > 0 &&
              floor >= limit * 0.8 && (
                <strong style={{ color: "#ffad83" }}>
                  {" "}
                  ·{" "}
                  {label(
                    "Near capacity · share /listen",
                    "혼잡 · /listen 안내 권장",
                    "混雑 · /listen を案内",
                  )}
                </strong>
              )}
          </p>
          <SoundBudget />
          <div data-testid="cleanup-history">
            <strong>
              {label(
                "Last chat cleanups · UTC / removed",
                "최근 채팅 정리 · UTC / 삭제 건수",
                "最新のチャット整理 · UTC / 削除数",
              )}
            </strong>
            <p>
              {label("Scheduled", "예약", "定期")} · {status?.completed ?? "—"} /{" "}
              {status?.removed ?? "—"}
            </p>
            <p>
              {label("Manual", "수동", "手動")} · {status?.manual ?? "—"} /{" "}
              {status?.manual_removed ?? "—"}
            </p>
            {status?.capped && (
              <p role="status">
                {label(
                  "Scheduled batch limit reached. Check for expired rows.",
                  "예약 정리 상한에 도달했습니다. 만료 메시지가 남았는지 확인하세요.",
                  "定期処理が上限に達しました。期限切れの残数を確認してください。",
                )}
              </p>
            )}
          </div>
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
