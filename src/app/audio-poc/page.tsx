import type { Metadata } from "next";
import Link from "next/link";
import { audioPocMessages } from "../../i18n/audio-poc-messages";
import { defaultLocale, messages } from "../../i18n/messages";
import AudioRoom from "./audio-room";
import styles from "./audio-room.module.css";
import AccountNav from "../account-nav";

const copy = audioPocMessages[defaultLocale];
const brand = messages[defaultLocale];

export const metadata: Metadata = {
  title: `${copy.title} · ${brand.productName}`,
  description: copy.description,
};

export default function AudioPoc() {
  return (
    <>
      <header className="site-header">
        <div className="content-width flex items-center justify-between gap-4">
          <Link className="wordmark" href="/" aria-label={copy.home}>
            <span className="wordmark-mark" aria-hidden="true" />
            {brand.productName}
          </Link>
          <div className="header-actions">
            <span className="prototype-status">{brand.prototypeStatus}</span>
            <AccountNav />
          </div>
        </div>
      </header>

      <main className={styles.room}>
        <h1>{copy.title}</h1>
        <p className={styles.intro}>{copy.description}</p>
        <AudioRoom />
      </main>
    </>
  );
}
