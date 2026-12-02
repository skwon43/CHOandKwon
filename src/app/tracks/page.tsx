import { headers } from "next/headers";
import Link from "next/link";
import { redirect } from "next/navigation";
import { getSession } from "../../auth/server";
import AccountNav from "../account-nav";
import TracksManager from "./tracks-manager";
import styles from "./tracks.module.css";

export default async function TracksPage() {
  const session = await getSession(await headers());
  if (!session) redirect("/auth?returnTo=/tracks");
  return (
    <main className={styles.page}>
      <header className={styles.header}>
        <Link className={styles.wordmark} href="/">
          FIRST STAGE
        </Link>
        <AccountNav />
      </header>
      <section className={styles.hero}>
        <p>ARTIST TOOLKIT · PHASE 04</p>
        <h1>
          Your original music,
          <br />
          ready for the first stage.
        </h1>
        <span>Upload a track and queue your performance for the shared showcase.</span>
      </section>
      <TracksManager />
    </main>
  );
}
