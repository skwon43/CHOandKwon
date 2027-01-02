import { defaultLocale } from "../../i18n/messages";

const english = {
  justPlayed: "Just played",
  nextShow: "Next set",
  unscheduled: "No next set announced yet.",
  scheduleLink: "Check artist schedule",
  dismiss: "Dismiss",
  liveAlert: "{artist} is on stage now",
  enter: "Enter venue",
  stats: "Show live stats details",
  audience: "In room",
  reactions: "Reactions",
  followers: "New follows",
  explainStats:
    "Other people here now · reactions received this session · follows added during this set and still active, refreshed every 10s.",
  tour: "Venue tour",
  skip: "Skip",
  next: "Next",
  done: "Done",
  replay: "Replay venue tour",
  listen: "Hear the show",
  listenHint:
    "Press play to join. Pause stops the backing track. Mute silences both vocals and music.",
  move: "Find your spot",
  moveHint:
    "WASD or arrows to walk. Hold Shift to jog. Drag to look. Dance with 1–9 and stop with 0.",
  liteHint: "Open Participants to see who’s here. Use Chat to say hello.",
  connect: "Stay for the next set",
  connectHint:
    "Follow from the stage card. When an artist you follow plays again, look for a live notice here.",
};

const messages: Record<"en" | "ko" | "ja", Record<keyof typeof english, string>> = {
  en: english,
  ko: {
    justPlayed: "방금 끝난 공연",
    nextShow: "다음 공연",
    unscheduled: "아직 다음 공연 일정이 없어요.",
    scheduleLink: "아티스트 일정 보기",
    dismiss: "닫기",
    liveAlert: "{artist} 님이 지금 무대에 올랐어요",
    enter: "공연장 입장",
    stats: "공연 통계 설명 보기",
    audience: "현재 관객",
    reactions: "받은 반응",
    followers: "새 팔로우",
    explainStats:
      "현재 본인을 제외한 접속자 · 이번 접속 중 받은 반응 · 공연 중 추가되어 유지 중인 팔로우(10초마다 갱신)",
    tour: "공연장 가이드",
    skip: "건너뛰기",
    next: "다음",
    done: "완료",
    replay: "공연장 가이드 다시 보기",
    listen: "공연 듣기",
    listenHint:
      "재생을 누르면 공연에 합류합니다. 일시정지는 반주만, 음소거는 보컬까지 멈춰요.",
    move: "내 자리 찾기",
    moveHint:
      "WASD나 화살표로 걷고 Shift를 누르면 달려요. 드래그로 둘러보고 1~9로 춤을 바꾸세요. 0으로 멈춰요.",
    liteHint: "참가자 목록에서 관객을 확인하고 채팅으로 인사해 보세요.",
    connect: "다음 무대도 함께",
    connectHint:
      "무대 카드에서 팔로우해 보세요. 다음 공연이 시작되면 사이트에서 알려드려요.",
  },
  ja: {
    justPlayed: "先ほどの公演",
    nextShow: "次の公演",
    unscheduled: "次の公演は未定です。",
    scheduleLink: "アーティストの予定を見る",
    dismiss: "閉じる",
    liveAlert: "{artist} が出演中です",
    enter: "会場へ",
    stats: "公演データの説明",
    audience: "観客",
    reactions: "反応",
    followers: "新規フォロー",
    explainStats:
      "自分以外の在室者 · 今回の接続中に受けた反応 · 公演中に追加され現在も有効なフォロー（10秒ごとに更新）",
    tour: "会場ガイド",
    skip: "スキップ",
    next: "次へ",
    done: "完了",
    replay: "会場ガイドをもう一度見る",
    listen: "公演を聴く",
    listenHint: "再生で参加。一時停止は伴奏のみ、ミュートは声も消します。",
    move: "場所を探す",
    moveHint:
      "WASDか矢印で歩き、Shiftを押しながら走ります。ドラッグで見回し、1〜9でダンス、0で止まります。",
    liteHint: "参加者を確認して、チャットで挨拶しましょう。",
    connect: "次の公演も一緒に",
    connectHint: "ステージカードからフォローすると、次の出演をサイトでお知らせします。",
  },
};
export const journeyCopy = messages[defaultLocale];
