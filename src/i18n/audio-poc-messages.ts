type AudioPocMessages = {
  openDemo: string;
  home: string;
  title: string;
  description: string;
  sessionLabel: string;
  trackLoading: string;
  trackDescription: string;
  join: string;
  pause: string;
  retry: string;
  connectionLabel: string;
  connection: Record<
    "connecting" | "connected" | "reconnecting" | "disconnected",
    string
  >;
  playbackLabel: string;
  playback: Record<
    | "idle"
    | "joining"
    | "playing"
    | "buffering"
    | "paused"
    | "waiting"
    | "blocked"
    | "error",
    string
  >;
  position: string;
  volume: string;
};

export const audioPocMessages = {
  en: {
    openDemo: "Try shared listening",
    home: "Back to home",
    title: "Shared listening",
    description: "Open this room in two browsers to hear the same track in sync.",
    sessionLabel: "Local audio session",
    trackLoading: "Finding the session…",
    trackDescription: "Original test track · On repeat",
    join: "Join listening",
    pause: "Pause listening",
    retry: "Retry playback",
    connectionLabel: "Connection",
    connection: {
      connecting: "Connecting",
      connected: "Connected",
      reconnecting: "Reconnecting",
      disconnected: "Disconnected",
    },
    playbackLabel: "Playback",
    playback: {
      idle: "Ready to join",
      joining: "Finding the live position",
      playing: "Playing",
      buffering: "Buffering",
      paused: "Paused",
      waiting: "Waiting for playback",
      blocked: "The browser blocked playback. Select Retry playback to continue.",
      error: "Playback interrupted. Try again.",
    },
    position: "Playback position",
    volume: "Volume",
  },
  ja: {
    openDemo: "同時試聴を試す",
    home: "ホームに戻る",
    title: "同時試聴",
    description:
      "2つのブラウザーでこの部屋を開き、同じ曲を同じ位置から聴いてみましょう。",
    sessionLabel: "ローカル試聴セッション",
    trackLoading: "セッションを検索中…",
    trackDescription: "オリジナルのテスト曲・リピート再生",
    join: "試聴する",
    pause: "試聴を一時停止",
    retry: "再生をやり直す",
    connectionLabel: "接続",
    connection: {
      connecting: "接続中",
      connected: "接続済み",
      reconnecting: "再接続中",
      disconnected: "未接続",
    },
    playbackLabel: "再生",
    playback: {
      idle: "試聴できます",
      joining: "現在の再生位置を取得中",
      playing: "再生中",
      buffering: "読み込み中",
      paused: "一時停止中",
      waiting: "再生を待っています",
      blocked:
        "ブラウザーが再生をブロックしました。「再生をやり直す」を選んでください。",
      error: "再生が中断されました。もう一度お試しください。",
    },
    position: "再生位置",
    volume: "音量",
  },
  ko: {
    openDemo: "공동 청취 체험하기",
    home: "홈으로 돌아가기",
    title: "공동 청취",
    description: "브라우저 두 개에서 이 방을 열고 같은 구간의 음악을 함께 들어보세요.",
    sessionLabel: "로컬 오디오 세션",
    trackLoading: "세션을 찾는 중…",
    trackDescription: "오리지널 테스트 음원 · 반복 재생",
    join: "청취 참여",
    pause: "청취 일시 정지",
    retry: "다시 재생",
    connectionLabel: "연결",
    connection: {
      connecting: "연결 중",
      connected: "연결됨",
      reconnecting: "재연결 중",
      disconnected: "연결 끊김",
    },
    playbackLabel: "재생",
    playback: {
      idle: "참여 대기",
      joining: "현재 재생 위치를 찾는 중",
      playing: "재생 중",
      buffering: "버퍼링 중",
      paused: "일시 정지",
      waiting: "재생 대기 중",
      blocked: "브라우저가 재생을 차단했습니다. 다시 재생을 선택하세요.",
      error: "재생이 중단되었습니다. 다시 시도해 주세요.",
    },
    position: "재생 위치",
    volume: "음량",
  },
} satisfies Record<"en" | "ja" | "ko", AudioPocMessages>;
