const en = {
  move: "Move window with arrow keys",
  minimize: "Minimize window",
  expand: "Expand window",
  reset: "Restore default position",
  close: "Close window",
};

export const worldFloatingWindowMessages = {
  en,
  ko: {
    move: "방향키로 창 이동",
    minimize: "창 최소화",
    expand: "창 펼치기",
    reset: "창 기본 위치 복원",
    close: "창 닫기",
  },
  ja: {
    move: "矢印キーでウィンドウを移動",
    minimize: "ウィンドウを最小化",
    expand: "ウィンドウを展開",
    reset: "ウィンドウを既定の位置に戻す",
    close: "ウィンドウを閉じる",
  },
} satisfies Record<"en" | "ja" | "ko", Record<keyof typeof en, string>>;
