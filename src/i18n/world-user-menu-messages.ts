const en = {
  profile: "View profile",
  profileTitle: "Music profile",
  close: "Close user profile",
  online: "Online in SUBLEVEL 01",
};

export const worldUserMenuMessages = {
  en,
  ko: {
    profile: "프로필 보기",
    profileTitle: "음악 프로필",
    close: "사용자 프로필 닫기",
    online: "SUBLEVEL 01에 접속 중",
  },
  ja: {
    profile: "プロフィールを見る",
    profileTitle: "音楽プロフィール",
    close: "ユーザープロフィールを閉じる",
    online: "SUBLEVEL 01に接続中",
  },
} satisfies Record<"en" | "ja" | "ko", Record<keyof typeof en, string>>;
