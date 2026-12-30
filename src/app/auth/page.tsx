import type { Metadata } from "next";
import Link from "next/link";
import { label } from "../../i18n/launch";
import { passwordResetEmailConfig } from "../../auth/password-reset-email";
import { getAuthReturnTo } from "../../auth/return-to";
import { authMessages } from "../../i18n/auth-messages";
import { defaultLocale, messages } from "../../i18n/messages";
import SiteNavigation from "../site-navigation";
import styles from "./auth.module.css";
import AuthForm from "./auth-form";

const copy = authMessages[defaultLocale];
const brand = messages[defaultLocale];

export const metadata: Metadata = {
  title: `${copy.account} · ${brand.productName}`,
  description: copy.authDescription,
};

export default async function AuthPage({
  searchParams,
}: {
  searchParams: Promise<{ returnTo?: string | string[]; mode?: string | string[] }>;
}) {
  const search = await searchParams;
  const returnTo = getAuthReturnTo(search.returnTo);
  return (
    <div className="service-site">
      <SiteNavigation />
      <main id="main-content" tabIndex={-1} className={styles.shell}>
        <h1>{copy.authTitle}</h1>
        <p className={styles.intro}>{copy.authDescription}</p>
        <p className={styles.intro}>
          <Link href="/support" prefetch={false}>
            {label(
              "Privacy, music rights & support",
              "개인정보·음원 권리·문의",
              "プライバシー・楽曲の権利・サポート",
            )}{" "}
            ↗
          </Link>
        </p>
        <AuthForm
          key={search.mode === "signin" ? "signin" : "default"}
          returnTo={returnTo}
          preferSignIn={search.mode === "signin"}
          passwordRecoveryEnabled={Boolean(passwordResetEmailConfig())}
        />
      </main>
    </div>
  );
}
