const en = {
  profile: "View profile",
  close: "Close user profile",
  back: "Back",
  online: "Online in SUBLEVEL 01",
  loading: "Loading public profile…",
  error: "Couldn’t load this profile. Go back to try again.",
  empty: "No public details have been added.",
};

export const worldUserMenuMessages = {
  en,
  ko: {
    profile: "프로필 보기",
    close: "사용자 프로필 닫기",
    back: "뒤로",
    online: "SUBLEVEL 01에 접속 중",
    loading: "공개 프로필을 불러오는 중…",
    error: "프로필을 불러오지 못했습니다. 돌아가서 다시 시도해 주세요.",
    empty: "등록된 공개 프로필 정보가 없습니다.",
  },
  ja: {
    profile: "プロフィールを見る",
    close: "ユーザープロフィールを閉じる",
    back: "戻る",
    online: "SUBLEVEL 01に接続中",
    loading: "公開プロフィールを読み込み中…",
    error: "プロフィールを読み込めませんでした。戻って再試行してください。",
    empty: "公開プロフィール情報はありません。",
  },
} satisfies Record<"en" | "ja" | "ko", Record<keyof typeof en, string>>;
