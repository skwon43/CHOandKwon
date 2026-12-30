import { headers } from "next/headers";
import { redirect } from "next/navigation";
import { Suspense } from "react";
import { getSession } from "../../auth/server";
import { BookingProgress, Guide, StudioProgress } from "./studio-guide";
import { defaultLocale } from "../../i18n/messages";
import { serviceMessages } from "../../i18n/service-messages";
import { trackMessages } from "../../i18n/track-messages";
import { listMyPerformances } from "../../showcase/artist-performances";
import {
  parseSchedulePage,
  type PerformanceKind,
} from "../../showcase/performance-pages";
import { signInFor } from "../discover/engagement";
import { ServiceNotice } from "../service-ui";
import SiteNavigation from "../site-navigation";
import { ArtistWeek } from "./artist-week";
import MyPerformances from "./my-performances";
import styles from "./tracks.module.css";
import TracksManager from "./tracks-manager";

const copy = trackMessages[defaultLocale];

async function StudioPerformances({
  userId,
  page,
  kind,
}: {
  userId: string;
  page?: number;
  kind?: PerformanceKind;
}) {
  const result = page
    ? await listMyPerformances(userId, { page, kind }).catch(() => null)
    : null;
  return (
    <>
      <BookingProgress
        booked={
          !!result &&
          result.counts.scheduled + result.counts.live + result.counts.completed > 0
        }
      />
      <MyPerformances kind={kind} result={result} />
    </>
  );
}

export default async function TracksPage({
  searchParams,
}: {
  searchParams: Promise<{
    guide?: string | string[];
    performancePage?: string | string[];
    performanceKind?: string | string[];
  }>;
}) {
  const search = await searchParams;
  const page = parseSchedulePage(search.performancePage);
  const kind =
    search.performanceKind === "open-stage" ||
    search.performanceKind === "scheduled-showcase"
      ? search.performanceKind
      : undefined;
  const query = new URLSearchParams();
  const firstSet = search.guide === "first";
  if (firstSet) query.set("guide", "first");
  if (kind) query.set("performanceKind", kind);
  if (page && page > 1) query.set("performancePage", String(page));
  const session = await getSession(await headers());
  if (!session) redirect(signInFor(`/tracks${query.size ? `?${query}` : ""}`));
  return (
    <div className="service-site">
      <SiteNavigation />
      <main
        className={`content-width ${styles.studio}`}
        id="main-content"
        tabIndex={-1}
      >
        <StudioProgress>
          <header className={styles.intro}>
            <div>
              <h1>{copy.studioTitle}</h1>
              <p>{copy.studioIntro}</p>
              <Guide expanded={firstSet} />
            </div>
            <div className={styles.actions}>
              <a className="service-button" data-tone="secondary" href="#studio-tracks">
                {copy.yourTracks}
              </a>
              <a className="service-button" data-tone="primary" href="#upload-audio">
                {copy.uploadTitle}
              </a>
            </div>
          </header>
          <Suspense fallback={null}>
            <ArtistWeek userId={session.user.id} />
          </Suspense>
          <Suspense
            fallback={
              <ServiceNotice tone="loading">
                {serviceMessages[defaultLocale].loading}
              </ServiceNotice>
            }
          >
            <StudioPerformances
              userId={session.user.id}
              page={search.performanceKind === undefined || kind ? page : undefined}
              kind={kind}
            />
          </Suspense>
          <TracksManager />
        </StudioProgress>
      </main>
    </div>
  );
}
