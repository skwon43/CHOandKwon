import type { Metadata } from "next";
import Link from "next/link";
import { authMessages } from "../../i18n/auth-messages";
import { defaultLocale, messages } from "../../i18n/messages";
import styles from "../auth/auth.module.css";
import ProfileManager from "./profile-manager";

const copy = authMessages[defaultLocale];
const brand = messages[defaultLocale];

export const metadata: Metadata = {
  title: `${copy.profile} · ${brand.productName}`,
};

export default function ProfilePage() {
  return (
    <>
      <header className="site-header">
        <div className="content-width flex items-center justify-between gap-4">
          <Link className="wordmark" href="/">
            <span className="wordmark-mark" aria-hidden="true" />
            {brand.productName}
          </Link>
          <Link className="account-link" href="/venue">
            {brand.steps.listen.title}
          </Link>
        </div>
      </header>
      <main className={styles.shell}>
        <h1>{copy.profile}</h1>
        <p className={styles.intro}>{copy.authDescription}</p>
        <ProfileManager />
      </main>
    </>
  );
}
