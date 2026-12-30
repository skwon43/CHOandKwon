import Link from "next/link";
import { supportContact } from "../../auth/support-contact";
import { label } from "../../i18n/launch";
import SiteNavigation from "../site-navigation";
import styles from "../auth/auth.module.css";

export const dynamic = "force-dynamic";
export const metadata = {
  title: `${label("Community guide", "커뮤니티 이용 안내", "利用ガイド")} · FIRST STAGE`,
};

const guide = [
  [
    label("Your account", "계정과 공개 범위", "アカウント"),
    label(
      "Listen as a guest or sign in to perform. Your email is for your account. Your display name, artist profile and public shows can be seen by others. Keep private details out of them.",
      "가입 없이 들을 수 있고 공연하려면 로그인해야 합니다. 이메일은 계정에 사용됩니다. 표시 이름, 아티스트 프로필과 공개 공연은 다른 사람에게 보이므로 개인정보를 적지 마세요.",
      "ゲストで聴けます。出演にはログインが必要です。メールはアカウントに使います。表示名・プロフィール・公開公演には個人情報を書かないでください。",
    ),
  ],
  [
    label("Before you go live", "공연 전 확인", "出演前に"),
    label(
      "Use music and artwork you have permission to share. Check your mic in private rehearsal. On stage, a live mic can broadcast nearby sounds. Turn it off when finished. Manage your tracks in the studio.",
      "공유할 권리가 있는 음원과 이미지만 사용하세요. 비공개 리허설에서 마이크를 확인하세요. 공개 무대에서 마이크를 켜면 주변 소리까지 송출될 수 있습니다. 끝나면 끄세요. 트랙은 스튜디오에서 관리합니다.",
      "共有権のある音源・画像を使ってください。非公開リハーサルでマイクを確認し、公開中は周囲の音にも注意して終了後はオフにしてください。楽曲はスタジオで管理できます。",
    ),
  ],
  [
    label("Room safety", "공연장 안전", "会場の安全"),
    label(
      "No harassment or impersonation. Report abusive messages from the venue and block unwanted contact. Public room chat expires after 24 hours. Reports and private messages follow separate rules.",
      "괴롭힘과 사칭은 금지합니다. 공연장 메시지에서 신고하고 원하지 않는 연락은 차단하세요. 공개 채팅은 24시간 후 만료됩니다. 신고 기록과 개인 메시지에는 이 기준이 적용되지 않습니다.",
      "嫌がらせやなりすましは禁止です。会場で通報し、不要な連絡をブロックしてください。公開チャットは24時間で期限切れになります。通報と個別メッセージは別扱いです。",
    ),
  ],
  [
    label("Support & removal", "문의와 삭제 요청", "お問い合わせ・削除依頼"),
    label(
      "For a rights concern, include the public link and your relationship to the work. For account deletion, write from your registered email. Never send passwords or login codes.",
      "권리 침해 문의에는 공개 링크와 작품과의 관계를 적어 주세요. 계정 삭제는 가입 이메일로 요청하세요. 비밀번호나 인증 코드는 보내지 마세요.",
      "権利に関する連絡には公開リンクと作品との関係を記載し、退会は登録メールから申請してください。パスワードや認証コードは送らないでください。",
    ),
  ],
];
export default function SupportPage() {
  const contact = supportContact(process.env.KC_SUPPORT_EMAIL);
  return (
    <div className="service-site">
      <SiteNavigation />
      <main id="main-content" tabIndex={-1} className={styles.shell}>
        <h1>{label("Community guide", "커뮤니티 이용 안내", "利用ガイド")}</h1>
        {guide.map(([title, body]) => (
          <section key={title}>
            <h2>{title}</h2>
            <p className={styles.intro}>{body}</p>
          </section>
        ))}
        {contact ? (
          <a className="service-button" href={`mailto:${contact}`}>
            {contact}
          </a>
        ) : (
          <p role="status">
            {label(
              "Support email is not configured yet.",
              "아직 문의 이메일이 등록되지 않았습니다.",
              "お問い合わせメールは未設定です。",
            )}
          </p>
        )}
        <Link className="service-button" href="/listen" prefetch={false}>
          {label("Listen now", "들으러 가기", "聴きに行く")}
        </Link>
      </main>
    </div>
  );
}
