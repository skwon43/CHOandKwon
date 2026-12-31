import type { Metadata } from "next";
import { recoveryLinks } from "../../../auth/recovery-links";
import { supportContact } from "../../../auth/support-contact";
import { authMessages } from "../../../i18n/auth-messages";
import { ServiceLink } from "../../service-ui";
import { passwordResetEmailConfig } from "../../../auth/password-reset-email";
import { defaultLocale } from "../../../i18n/messages";
import { passwordRecoveryMessages } from "../../../i18n/password-recovery-messages";
import styles from "../auth.module.css";
import RecoveryForm from "./recovery-form";

export const dynamic = "force-dynamic";
export const metadata: Metadata = {
  referrer: "no-referrer",
  robots: { index: false, follow: false },
};

export default async function RecoveryPage({
  searchParams,
}: {
  searchParams: Promise<{
    token?: string | string[];
    error?: string | string[];
    next?: string | string[];
  }>;
}) {
  const { token, error, next } = await searchParams;
  const links = recoveryLinks(next);
  const copy = passwordRecoveryMessages[defaultLocale];
  if (!passwordResetEmailConfig()) {
    const hasContact = !!supportContact(process.env.KC_SUPPORT_EMAIL);
    return (
      <main id="main-content" className={styles.shell}>
        <h1>{copy.help}</h1>
        <div className={`${styles.card} ${styles.form}`}>
          <p role="status">{copy.unavailable}</p>
          <p className={styles.hint}>{copy.checkEmail}</p>
          <div className={styles.profileActions}>
            <ServiceLink href={links.signIn}>
              {authMessages[defaultLocale].signIn}
            </ServiceLink>
            <ServiceLink href="/listen" tone="quiet">
              {copy.listen}
            </ServiceLink>
            {hasContact && (
              <ServiceLink href="/support" tone="quiet">
                {copy.support}
              </ServiceLink>
            )}
          </div>
        </div>
      </main>
    );
  }
  return (
    <main id="main-content" className={styles.shell}>
      <h1>{copy.title}</h1>
      <RecoveryForm
        links={links}
        token={!error && typeof token === "string" && token ? token : undefined}
        invalidLink={Boolean(error) || Array.isArray(token)}
      />
    </main>
  );
}
