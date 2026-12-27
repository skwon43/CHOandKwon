import type { Metadata } from "next";
import { headers } from "next/headers";
import { Suspense } from "react";
import { getSession } from "../../auth/server";
import { defaultLocale, messages } from "../../i18n/messages";
import { publicShowcaseMessages } from "../../i18n/public-showcase-messages";
import { showcaseReservationMessages } from "../../i18n/showcase-reservation-messages";
import { showcaseScheduleMessages } from "../../i18n/showcase-schedule-messages";
import { listPublicShowcaseEditions } from "../../showcase/editions";
import { hasShowcaseControlAccess } from "../../showcase/operations";
import { parseSchedulePage } from "../../showcase/performance-pages";
import { listPublicPerformances } from "../../showcase/public-schedule";
import DiscoveryShell from "../discover/discovery-shell";
import { ServiceLink, ServiceNotice } from "../service-ui";
import {
  PerformanceDates,
  PublicEditionCard,
  RefreshPublicSchedule,
  ScheduleChanges,
} from "./live-schedule-view";
import { PublicPerformanceFeature } from "./public-performance-view";
import styles from "./public-schedule.module.css";
import PublicScheduleLoading from "./public-schedule-loading";
import {
  nextScheduleTransition,
  PublicScheduleError,
  SchedulePagination,
} from "./public-schedule-navigation";
import sectionStyles from "./schedule.module.css";
import { SetTools } from "./set-tools";

const copy = showcaseScheduleMessages[defaultLocale];
const reservationCopy = showcaseReservationMessages[defaultLocale];
const publicCopy = publicShowcaseMessages[defaultLocale];

export const dynamic = "force-dynamic";
export const metadata: Metadata = {
  title: `${publicCopy.title} · ${messages[defaultLocale].productName}`,
};

async function canManageShowcases() {
  const session = await getSession(await headers());
  return session ? hasShowcaseControlAccess(session.user.id) : false;
}

export default function ShowcasesPage({
  searchParams,
}: {
  searchParams: Promise<{ page?: string | string[] }>;
}) {
  return (
    <Suspense fallback={<PublicScheduleLoading />}>
      <PublicShowcaseContent searchParams={searchParams} />
    </Suspense>
  );
}

async function PublicShowcaseContent({
  searchParams,
}: {
  searchParams: Promise<{ page?: string | string[] }>;
}) {
  const page = parseSchedulePage((await searchParams).page);
  const now = new Date();
  const [performances, editionSchedule, access] = await Promise.allSettled([
    listPublicPerformances({ page: page ?? 1 }, now),
    listPublicShowcaseEditions(now),
    canManageShowcases(),
  ]);
  const schedule = performances.status === "fulfilled" ? performances.value : null;
  const live = schedule?.live;
  const upcoming = schedule?.items.filter(({ status }) => status === "scheduled") ?? [];
  const changes =
    schedule?.items.filter(
      ({ status }) => status !== "scheduled" && status !== "live",
    ) ?? [];
  const editions =
    editionSchedule.status === "fulfilled" ? editionSchedule.value : null;
  const serverTimeMs = now.getTime();
  const nextTransitionMs = nextScheduleTransition(serverTimeMs, [
    ...(live ? [live.endsAt] : []),
    ...upcoming.map(({ startsAt }) => startsAt),
    ...(editions ?? []).flatMap(({ slots }) =>
      slots.map(({ reservationClosesAt }) => reservationClosesAt),
    ),
  ]);

  return (
    <DiscoveryShell>
      <div className={styles.page}>
        <header className={sectionStyles.heading}>
          <div className={styles.intro}>
            <h1>{publicCopy.title}</h1>
            <p>{publicCopy.intro}</p>
          </div>
          <div className={sectionStyles.controls}>
            <ServiceLink href="/showcases/reservations">
              {reservationCopy.link}
            </ServiceLink>
            {access.status === "fulfilled" && access.value && (
              <ServiceLink href="/showcases/manage" tone="quiet">
                {copy.manageLink}
              </ServiceLink>
            )}
            {!live && <ServiceLink href="/venue">{copy.enterVenue}</ServiceLink>}
          </div>
        </header>
        <section className={styles.stack} aria-labelledby="showcase-live-heading">
          <h2 id="showcase-live-heading" className={styles.sectionTitle}>
            {publicCopy.nowLive}
          </h2>
          {live ? (
            <PublicPerformanceFeature performance={live} />
          ) : schedule ? (
            <ServiceNotice>{publicCopy.noLive}</ServiceNotice>
          ) : (
            <PublicScheduleError />
          )}
        </section>
        {page === 1 && upcoming[0] && (
          <SetTools
            key={upcoming[0].id}
            show={upcoming[0]}
            link
            serverTimeMs={serverTimeMs}
          />
        )}
        <div className={styles.columns}>
          <div className={styles.stack}>
            <section
              className={styles.stack}
              aria-labelledby="showcase-upcoming-heading"
            >
              <h2 id="showcase-upcoming-heading" className={styles.sectionTitle}>
                {publicCopy.upcoming}
              </h2>
              {!page && (
                <ServiceNotice tone="error">{publicCopy.invalidPage}</ServiceNotice>
              )}
              {schedule ? (
                upcoming.length ? (
                  <PerformanceDates
                    performances={upcoming}
                    serverTimeMs={serverTimeMs}
                  />
                ) : (
                  <ServiceNotice>
                    {schedule.hasNextPage || schedule.page > 1
                      ? publicCopy.noUpcomingPage
                      : publicCopy.noUpcoming}
                  </ServiceNotice>
                )
              ) : (
                <PublicScheduleError />
              )}
            </section>
            <ScheduleChanges
              performances={changes}
              serverTimeMs={serverTimeMs}
              showLocalTime={!upcoming.length}
            />
            {schedule && (
              <SchedulePagination
                path="/showcases"
                page={schedule.page}
                hasNextPage={schedule.hasNextPage}
              />
            )}
          </div>
          <section className={styles.stack} aria-labelledby="showcase-editions-heading">
            <h2 id="showcase-editions-heading" className={styles.sectionTitle}>
              {copy.publicTitle}
            </h2>
            {editions ? (
              editions.length ? (
                editions.map((edition) => (
                  <PublicEditionCard edition={edition} key={edition.id} />
                ))
              ) : (
                <ServiceNotice>{copy.noPublishedEditions}</ServiceNotice>
              )
            ) : (
              <PublicScheduleError />
            )}
          </section>
        </div>
        <RefreshPublicSchedule
          serverTimeMs={serverTimeMs}
          nextTransitionMs={nextTransitionMs}
        />
      </div>
    </DiscoveryShell>
  );
}
