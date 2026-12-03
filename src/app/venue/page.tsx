import type { Metadata } from "next";
import { defaultLocale, messages } from "../../i18n/messages";
import { venueMessages } from "../../i18n/venue-messages";
import { ServiceLink } from "../service-ui";
import SiteNavigation from "../site-navigation";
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
      <SiteNavigation>
        <ServiceLink href="/" tone="quiet">
          {copy.leave}
        </ServiceLink>
      </SiteNavigation>

      <main className="content-width" id="main-content" tabIndex={-1}>
        <div className={styles.intro}>
          <h1>{copy.title}</h1>
          <p>{copy.description}</p>
        </div>
        <VenueExperience />
      </main>
    </>
  );
}
