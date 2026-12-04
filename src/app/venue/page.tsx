import type { Metadata } from "next";
import { headers } from "next/headers";
import { notFound, redirect } from "next/navigation";
import { defaultLocale, messages } from "../../i18n/messages";
import { venueMessages } from "../../i18n/venue-messages";
import { worldMode } from "../../venue/world-environment";
import { worldMember } from "../../venue/world-server";
import { signInFor } from "../discover/engagement";
import { ServiceLink } from "../service-ui";
import SiteNavigation from "../site-navigation";
import VenueExperience from "./venue-experience";
import styles from "./venue.module.css";
import WorldVenueExperience from "./world-venue-experience";

const copy = venueMessages[defaultLocale];
const brand = messages[defaultLocale];

export const dynamic = "force-dynamic";

export const metadata: Metadata = {
  title: `${copy.title} · ${brand.productName}`,
  description: copy.description,
};

export default async function VenuePage() {
  const mode = worldMode();
  if (mode) {
    const member = await worldMember(await headers());
    if (member.error === 401) redirect(signInFor("/venue"));
    if (member.error) notFound();
  }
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
        {mode ? (
          <WorldVenueExperience diagnosticsAllowed={mode === "local"} />
        ) : (
          <VenueExperience />
        )}
      </main>
    </>
  );
}
