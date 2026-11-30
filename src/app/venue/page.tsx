import type { Metadata } from "next";
import Link from "next/link";
import { defaultLocale, messages } from "../../i18n/messages";
import { venueMessages } from "../../i18n/venue-messages";
import VenueExperience from "./venue-experience";
import styles from "./venue.module.css";

const copy = venueMessages[defaultLocale];
const brand = messages[defaultLocale];

export const metadata: Metadata = {
  title: `${copy.title} · ${brand.productName}`,
  description: copy.description,
};

export default function VenuePage() {
  return (
    <>
      <header className="site-header">
        <div className="content-width flex items-center justify-between gap-4">
          <span className="wordmark">
            <span className="wordmark-mark" aria-hidden="true" />
            {brand.productName}
          </span>
          <Link className={styles.secondaryButton} href="/">
            {copy.leave}
          </Link>
        </div>
      </header>

      <main className="content-width">
        <div className={styles.intro}>
          <h1>{copy.title}</h1>
          <p>{copy.description}</p>
        </div>
        <VenueExperience />
      </main>
    </>
  );
}
