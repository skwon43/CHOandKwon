import type { Metadata } from "next";
import Link from "next/link";
import { supportContact } from "../../auth/support-contact";
import { authMessages } from "../../i18n/auth-messages";
import { label } from "../../i18n/launch";
import { defaultLocale, messages } from "../../i18n/messages";
import styles from "../auth/auth.module.css";
import SiteNavigation from "../site-navigation";
import ProfileManager from "./profile-manager";

const copy = authMessages[defaultLocale];
const brand = messages[defaultLocale];

export const metadata: Metadata = {
  title: `${copy.profile} · ${brand.productName}`,
};

export default async function ProfilePage({
  searchParams,
}: {
  searchParams: Promise<{ setup?: string }>;
}) {
  const contact = supportContact(process.env.KC_SUPPORT_EMAIL);
  const { setup } = await searchParams;
  return (
    <div className="service-site">
      <SiteNavigation showSignOut={false} />
      <main id="main-content" tabIndex={-1} className={styles.shell}>
        <h1>{copy.profile}</h1>
        <p className={styles.intro}>{copy.authDescription}</p>
        {setup === "incomplete" && <p role="alert">{copy.profileFailed}</p>}
        <ProfileManager />
        <details className={styles.intro} data-testid="account-help">
          <summary>
            {label(
              "Account, rights & support",
              "계정·음원 권리·문의",
              "アカウント・権利・サポート",
            )}
          </summary>
          <p>
            {label(
              "To report a venue message, use its Report button. To withdraw your track, open My tracks. Signing out does not delete an account.",
              "공연장 채팅은 해당 메시지에서 신고할 수 있습니다. 음원 철회는 내 트랙에서 진행하세요. 로그아웃 후에도 계정은 유지됩니다.",
              "チャットは各メッセージから通報し、楽曲の取り下げはマイトラックで行えます。ログアウト後もアカウントは残ります。",
            )}
          </p>
          <p>
            <Link href="/support" prefetch={false}>
              {label(
                "Read the community guide",
                "커뮤니티 이용 안내",
                "利用ガイドを読む",
              )}{" "}
              ↗
            </Link>
          </p>
          {contact && (
            <>
              <p>
                {label(
                  "Use your registered email to request account deletion. Never include a password or verification code.",
                  "가입 이메일로 계정 삭제를 요청하세요. 비밀번호와 인증번호는 보내지 마세요.",
                  "登録メールから退会を申請してください。パスワードや認証コードは送らないでください。",
                )}
              </p>
              {[
                label("Request account deletion", "계정 삭제 요청", "退会申請"),
                label("Report a rights issue", "권리 침해 신고", "権利侵害を報告"),
                label("Send feedback", "피드백 보내기", "フィードバック"),
              ].map((title) => (
                <p key={title}>
                  <a
                    href={
                      "mailto:" +
                      contact +
                      "?subject=" +
                      encodeURIComponent(`FIRST STAGE · ${title}`)
                    }
                  >
                    {title} ↗
                  </a>
                </p>
              ))}
            </>
          )}
        </details>
      </main>
    </div>
  );
}
