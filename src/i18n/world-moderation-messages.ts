import type {
  WorldReportEvidence,
  WorldReportReason,
  WorldReportStatus,
} from "../venue/world-moderation-contract";

type ModerationCopy = {
  title: string;
  queueLabel: string;
  accessUntil: string;
  accessLost: string;
  handoff: string;
  pending: string;
  replay: string;
  empty: string;
  unavailable: string;
  conflict: string;
  updated: string;
  refresh: string;
  loadMore: string;
  unavailableProfile: string;
  submitted: string;
  timeline: string;
  note: string;
  review: string;
  resolve: string;
  reasons: Record<WorldReportReason, string>;
  statuses: Record<WorldReportStatus, string>;
  evidence: Record<WorldReportEvidence["kind"], string>;
};

export const worldModerationMessages = {
  en: {
    title: "Venue reports",
    accessUntil: "Your review access ends",
    accessLost:
      "Review access has ended. Reload after signing in with an authorized account.",
    handoff: "Less than an hour left. Hand over both queues to the next reviewer.",
    pending: "Waiting for review · {received} / Under review · {reviewing}",
    replay: "This update was already saved.",
    queueLabel: "Report status",
    empty: "There are no reports in this queue.",
    unavailable: "Reports could not be loaded or updated.",
    conflict: "The report status changed. Refresh the queue and try again.",
    updated: "Report status updated.",
    refresh: "Refresh reports",
    loadMore: "More reports",
    unavailableProfile: "Profile unavailable",
    submitted: "Submitted",
    timeline: "Report history",
    note: "Review note (optional)",
    review: "Start review",
    resolve: "Mark resolved",
    reasons: {
      harassment: "Abuse or harassment",
      hate: "Hate or discrimination",
      spam: "Spam",
      impersonation: "Impersonation",
      inappropriate: "Inappropriate content",
      other: "Other",
    },
    statuses: { received: "Received", reviewing: "Under review", resolved: "Resolved" },
    evidence: { "world-chat": "Global chat", "direct-message": "Direct message" },
  },
  ja: {
    title: "会場の通報",
    accessUntil: "確認権限の終了",
    accessLost:
      "確認権限が無効になりました。権限のあるアカウントでログインし、再読み込みしてください。",
    handoff: "1時間以内に権限が切れます。両方の一覧を次の担当者に引き継いでください。",
    pending: "受付済み {received}件 / 確認中 {reviewing}件",
    replay: "この更新は既に保存されています。",
    queueLabel: "通報の状態",
    empty: "この状態の通報はありません。",
    unavailable: "通報を取得または更新できませんでした。",
    conflict: "通報の状態が変わりました。一覧を更新してやり直してください。",
    updated: "通報の状態を更新しました。",
    refresh: "通報を更新",
    loadMore: "さらに表示",
    unavailableProfile: "プロフィールを表示できません",
    submitted: "受付日時",
    timeline: "通報履歴",
    note: "審査メモ（任意）",
    review: "審査を開始",
    resolve: "対応済みにする",
    reasons: {
      harassment: "暴言・嫌がらせ",
      hate: "ヘイト・差別",
      spam: "スパム",
      impersonation: "なりすまし",
      inappropriate: "不適切なコンテンツ",
      other: "その他",
    },
    statuses: { received: "受付済み", reviewing: "審査中", resolved: "対応済み" },
    evidence: {
      "world-chat": "全体チャット",
      "direct-message": "ダイレクトメッセージ",
    },
  },
  ko: {
    title: "공연장 신고",
    accessUntil: "내 검토 권한 종료",
    accessLost:
      "검토 권한이 만료되었거나 회수됐습니다. 권한이 있는 계정으로 로그인한 후 새로고침하세요.",
    handoff:
      "권한이 1시간 이내에 만료됩니다. 다음 담당자에게 접수와 검토 중 목록을 모두 인계하세요.",
    pending: "접수 대기 {received}건 / 검토 중 {reviewing}건",
    replay: "이미 반영된 처리입니다.",
    queueLabel: "신고 상태",
    empty: "이 상태의 신고가 없습니다.",
    unavailable: "신고를 불러오거나 갱신하지 못했습니다.",
    conflict: "신고 상태가 변경됐습니다. 목록을 새로고침해 주세요.",
    updated: "신고 상태를 갱신했습니다.",
    refresh: "신고 새로고침",
    loadMore: "신고 더 보기",
    unavailableProfile: "프로필을 볼 수 없음",
    submitted: "신고 접수 시각",
    timeline: "신고 처리 기록",
    note: "검토 메모(선택 사항)",
    review: "검토 시작",
    resolve: "처리 완료",
    reasons: {
      harassment: "욕설 및 괴롭힘",
      hate: "혐오 및 차별",
      spam: "스팸",
      impersonation: "사칭",
      inappropriate: "부적절한 콘텐츠",
      other: "기타",
    },
    statuses: { received: "접수", reviewing: "검토 중", resolved: "처리 완료" },
    evidence: { "world-chat": "전체 채팅", "direct-message": "개인 메시지" },
  },
} satisfies Record<"en" | "ja" | "ko", ModerationCopy>;
