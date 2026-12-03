import Link from "next/link";
import type { ReactNode } from "react";
import { discoveryMessages } from "../../i18n/discovery-messages";
import { defaultLocale, messages } from "../../i18n/messages";
import AccountNav from "../account-nav";
import styles from "./discovery.module.css";

const copy = discoveryMessages[defaultLocale];
const brand = messages[defaultLocale];

export default function DiscoveryShell({ children }: { children: ReactNode }) {
  return (
    <>
      <header className="site-header">
        <div className="content-width flex flex-wrap items-center justify-between gap-4">
          <Link className="wordmark" href="/">
            <span className="wordmark-mark" aria-hidden="true" />
            {brand.productName}
          </Link>
          <nav className={styles.nav} aria-label={copy.navigation}>
            <Link className="account-link" href="/discover" prefetch={false}>
              {copy.discover}
            </Link>
            <Link className="account-link" href="/discover/artists" prefetch={false}>
              {copy.browseArtists}
            </Link>
          </nav>
          <AccountNav />
        </div>
      </header>
      <main className={`content-width ${styles.main}`}>{children}</main>
    </>
  );
}
