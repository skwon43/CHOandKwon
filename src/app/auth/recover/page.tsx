import type { Metadata } from "next";
import { notFound } from "next/navigation";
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
  searchParams: Promise<{ token?: string | string[]; error?: string | string[] }>;
}) {
  if (!passwordResetEmailConfig()) notFound();
  const { token, error } = await searchParams;
  return (
    <main id="main-content" className={styles.shell}>
      <h1>{passwordRecoveryMessages[defaultLocale].title}</h1>
      <RecoveryForm
        token={typeof token === "string" && token ? token : undefined}
        invalidLink={Boolean(error)}
      />
    </main>
  );
}
