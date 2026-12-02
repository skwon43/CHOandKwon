type ShowcaseMessages = {
  sessionLabel: string;
  noLivePerformance: string;
  description: string;
  waiting: string;
  schedule: string;
  empty: string;
  status: Record<"scheduled" | "live" | "completed", string>;
};

export const showcaseMessages = {
  en: {
    sessionLabel: "Community showcase",
    noLivePerformance: "No performance is live right now.",
    description: "Artists' original tracks play in queue order.",
    waiting: "Waiting for the next performance",
    schedule: "Performance schedule",
    empty: "No tracks are queued yet. Artists can add their tracks from Tracks.",
    status: {
      scheduled: "Scheduled",
      live: "Live",
      completed: "Completed",
    },
  },
  ja: {
    sessionLabel: "コミュニティ・ショーケース",
    noLivePerformance: "現在ライブ中のパフォーマンスはありません。",
    description: "アーティストのオリジナル曲を順番に再生します。",
    waiting: "次のパフォーマンスを待っています",
    schedule: "公演スケジュール",
    empty: "まだ曲が登録されていません。Tracksから登録できます。",
    status: {
      scheduled: "予定",
      live: "ライブ",
      completed: "完了",
    },
  },
  ko: {
    sessionLabel: "커뮤니티 쇼케이스",
    noLivePerformance: "현재 진행 중인 공연이 없습니다.",
    description: "아티스트가 등록한 음원을 대기열 순서로 재생합니다.",
    waiting: "다음 공연을 기다리는 중",
    schedule: "공연 일정",
    empty: "대기 중인 음원이 없습니다. 트랙 페이지에서 공연을 신청할 수 있습니다.",
    status: {
      scheduled: "예정",
      live: "공연 중",
      completed: "완료",
    },
  },
} satisfies Record<"en" | "ja" | "ko", ShowcaseMessages>;
