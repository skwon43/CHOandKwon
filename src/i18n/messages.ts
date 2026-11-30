export const defaultLocale = "en";
export const communitySteps = ["listen", "earn", "perform", "connect"] as const;

type Step = (typeof communitySteps)[number];

type Messages = {
  productName: string;
  description: string;
  prototypeStatus: string;
  headline: string;
  loopLink: string;
  loopHeading: string;
  steps: Record<Step, { title: string; description: string }>;
};

export const messages = {
  en: {
    productName: "First Stage",
    description: "A shared listening room for independent artists and music lovers.",
    prototypeStatus: "Local prototype",
    headline: "Find your first audience.",
    loopLink: "How it works",
    loopHeading: "The community loop",
    steps: {
      listen: {
        title: "Listen",
        description: "Discover independent artists in a shared venue.",
      },
      earn: {
        title: "Earn",
        description: "Earn Stage Credits through eligible listening.",
      },
      perform: {
        title: "Perform",
        description: "Use credits to book a slot and share your original music.",
      },
      connect: {
        title: "Connect",
        description: "Find artists to follow and people who want to hear you again.",
      },
    },
  },
  ja: {
    productName: "First Stage",
    description: "インディペンデントなアーティストと音楽好きが一緒に聴く場所。",
    prototypeStatus: "ローカルプロトタイプ",
    headline: "最初のオーディエンスに出会おう。",
    loopLink: "仕組みを見る",
    loopHeading: "コミュニティのしくみ",
    steps: {
      listen: {
        title: "聴く",
        description: "同じ会場でインディペンデントなアーティストに出会う。",
      },
      earn: {
        title: "貯める",
        description: "対象となる試聴でステージクレジットを貯める。",
      },
      perform: {
        title: "出演する",
        description: "クレジットで出演枠を予約し、オリジナル曲を届ける。",
      },
      connect: {
        title: "つながる",
        description:
          "フォローしたいアーティストや、また聴きたいと思ってくれる人に出会う。",
      },
    },
  },
  ko: {
    productName: "First Stage",
    description: "독립 아티스트와 음악을 좋아하는 사람들이 함께 듣는 공간.",
    prototypeStatus: "로컬 프로토타입",
    headline: "첫 관객을 만나세요.",
    loopLink: "이용 방식 보기",
    loopHeading: "커뮤니티의 순환",
    steps: {
      listen: {
        title: "듣기",
        description: "공동 공연장에서 독립 아티스트의 음악을 발견하세요.",
      },
      earn: {
        title: "적립하기",
        description: "적립 조건을 충족한 관람으로 스테이지 크레딧을 모으세요.",
      },
      perform: {
        title: "공연하기",
        description: "크레딧으로 공연 슬롯을 예약하고 직접 만든 음악을 들려주세요.",
      },
      connect: {
        title: "연결되기",
        description:
          "팔로우할 아티스트와 내 음악을 다시 듣고 싶어 하는 사람을 만나세요.",
      },
    },
  },
} satisfies Record<"en" | "ja" | "ko", Messages>;
