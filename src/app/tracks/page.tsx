import { headers } from "next/headers";
import { redirect } from "next/navigation";
import { getSession } from "../../auth/server";
import SiteNavigation from "../site-navigation";
import styles from "./tracks.module.css";
import TracksManager from "./tracks-manager";

export default async function TracksPage() {
  const session = await getSession(await headers());
  if (!session) redirect("/auth?returnTo=/tracks");
  return (
    <div className={`service-site ${styles.page}`}>
      <SiteNavigation />
      <main id="main-content" tabIndex={-1}>
        <section className={styles.hero}>
          <p>ARTIST TOOLKIT · PHASE 04</p>
          <h1>
            Your original music,
            <br />
            ready for the first stage.
          </h1>
          <span>
            Upload a track and queue your performance for the shared showcase.
          </span>
        </section>
        <TracksManager />
      </main>
    </div>
  );
}
