import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { isPublicId } from "../../../../discovery/query";
import { defaultLocale, messages } from "../../../../i18n/messages";
import { publicShowcaseMessages } from "../../../../i18n/public-showcase-messages";
import { parseSchedulePage } from "../../../../showcase/performance-pages";
import { getPublicEdition } from "../../../../showcase/public-schedule";
import DiscoveryShell from "../../../discover/discovery-shell";
import { ServiceLink, ServiceNotice } from "../../../service-ui";
import {
  CopyScheduleLink,
  PerformanceDates,
  PublicEditionCard,
  RefreshPublicSchedule,
  ScheduleChanges,
} from "../../live-schedule-view";
import { PublicPerformanceFeature } from "../../public-performance-view";
import { publicEditionHref } from "../../public-schedule-links";
import {
  nextScheduleTransition,
  PublicScheduleError,
  SchedulePagination,
} from "../../public-schedule-navigation";
import styles from "../../public-schedule.module.css";
import sectionStyles from "../../schedule.module.css";

const copy = publicShowcaseMessages[defaultLocale];

export const dynamic = "force-dynamic";
export const metadata: Metadata = {
  title: `${copy.scheduledShowcase} · ${messages[defaultLocale].productName}`,
};

export default async function PublicEditionPage({
  params,
  searchParams,
}: {
  params: Promise<{ publicId: string }>;
  searchParams: Promise<{ page?: string | string[] }>;
}) {
  const { publicId } = await params;
  if (!isPublicId(publicId)) notFound();
  const page = parseSchedulePage((await searchParams).page);
  const now = new Date();
  let detail: Awaited<ReturnType<typeof getPublicEdition>>;
  try {
    detail = await getPublicEdition(publicId, now, page ?? 1);
  } catch {
    return (
      <DiscoveryShell>
        <div className={styles.stack}>
          <div className={sectionStyles.heading}>
            <h1>{copy.scheduledShowcase}</h1>
          </div>
          <PublicScheduleError />
          <div className={sectionStyles.controls}>
            <ServiceLink href="/showcases">{copy.backToSchedule}</ServiceLink>
          </div>
        </div>
      </DiscoveryShell>
    );
  }
  if (!detail) notFound();

  const { edition, performances, serverTimeMs } = detail;
  const live = performances.live;
  const upcoming = performances.items.filter(({ status }) => status === "scheduled");
  const changes = performances.items.filter(
    ({ status }) => status !== "scheduled" && status !== "live",
  );
  const path = publicEditionHref(edition.id);
  const nextTransitionMs = nextScheduleTransition(serverTimeMs, [
    edition.endsAt,
    ...(live ? [live.endsAt] : []),
    ...upcoming.map(({ startsAt }) => startsAt),
    ...edition.slots.map(({ reservationClosesAt }) => reservationClosesAt),
  ]);

  return (
    <DiscoveryShell>
      <div className={styles.page}>
        <header className={sectionStyles.heading}>
          <div className={styles.intro}>
            <h1>{edition.title}</h1>
            <p>{copy.scheduledShowcase}</p>
          </div>
          <ServiceLink href="/showcases" tone="quiet">
            {copy.backToSchedule}
          </ServiceLink>
        </header>
        {live && (
          <section className={styles.stack} aria-labelledby="edition-live-heading">
            <h2 id="edition-live-heading" className={styles.sectionTitle}>
              {copy.nowLive}
            </h2>
            <PublicPerformanceFeature performance={live} />
          </section>
        )}
        <div className={styles.columns}>
          <div className={styles.stack}>
            <section
              className={styles.stack}
              aria-labelledby="edition-performances-heading"
            >
              <h2 id="edition-performances-heading" className={styles.sectionTitle}>
                {copy.upcoming}
              </h2>
              {!page && <ServiceNotice tone="error">{copy.invalidPage}</ServiceNotice>}
              {upcoming.length ? (
                <PerformanceDates performances={upcoming} serverTimeMs={serverTimeMs} />
              ) : (
                <ServiceNotice>
                  {performances.hasNextPage || performances.page > 1
                    ? copy.noUpcomingPage
                    : live || changes.length
                      ? copy.noUpcoming
                      : copy.noEditionPerformances}
                </ServiceNotice>
              )}
            </section>
            <ScheduleChanges
              performances={changes}
              serverTimeMs={serverTimeMs}
              showLocalTime={!upcoming.length}
            />
            <SchedulePagination
              path={path}
              page={performances.page}
              hasNextPage={performances.hasNextPage}
            />
          </div>
          <div className={styles.stack}>
            <PublicEditionCard
              edition={edition}
              detail
              continuingPerformance={Boolean(live)}
            />
            <CopyScheduleLink path={path} />
          </div>
        </div>
        <RefreshPublicSchedule
          serverTimeMs={serverTimeMs}
          nextTransitionMs={nextTransitionMs}
        />
      </div>
    </DiscoveryShell>
  );
}
