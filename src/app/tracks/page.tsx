import { headers } from "next/headers";
import { redirect } from "next/navigation";
import { getSession } from "../../auth/server";
import { defaultLocale } from "../../i18n/messages";
import { trackMessages } from "../../i18n/track-messages";
import SiteNavigation from "../site-navigation";
import styles from "./tracks.module.css";
import TracksManager from "./tracks-manager";

const copy = trackMessages[defaultLocale];

export default async function TracksPage() {
  const session = await getSession(await headers());
  if (!session) redirect("/auth?returnTo=/tracks");
  return (
    <div className="service-site">
      <SiteNavigation />
      <main
        className={`content-width ${styles.studio}`}
        id="main-content"
        tabIndex={-1}
      >
        <header className={styles.intro}>
          <div>
            <h1>{copy.studioTitle}</h1>
            <p>{copy.studioIntro}</p>
          </div>
          <a className="service-button" data-tone="primary" href="#upload-audio">
            {copy.uploadTitle}
          </a>
        </header>
        <TracksManager />
      </main>
    </div>
  );
}
