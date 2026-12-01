import type { Metadata } from "next";
import Link from "next/link";
import { authMessages } from "../../i18n/auth-messages";
import { defaultLocale, messages } from "../../i18n/messages";
import styles from "./auth.module.css";
import AuthForm from "./auth-form";

const copy = authMessages[defaultLocale];
const brand = messages[defaultLocale];

export const metadata: Metadata = {
  title: `${copy.account} · ${brand.productName}`,
  description: copy.authDescription,
};

export default function AuthPage() {
  return (
    <>
      <header className="site-header">
        <div className="content-width flex items-center justify-between gap-4">
          <Link className="wordmark" href="/">
            <span className="wordmark-mark" aria-hidden="true" />
            {brand.productName}
          </Link>
          <span className="prototype-status">{brand.prototypeStatus}</span>
        </div>
      </header>
      <main className={styles.shell}>
        <h1>{copy.authTitle}</h1>
        <p className={styles.intro}>{copy.authDescription}</p>
        <AuthForm />
      </main>
    </>
  );
}
