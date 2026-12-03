import type { Metadata } from "next";
import { headers } from "next/headers";
import { getSession } from "../../auth/server";
import { defaultLocale, messages } from "../../i18n/messages";
import { showcaseReservationMessages } from "../../i18n/showcase-reservation-messages";
import { showcaseScheduleMessages } from "../../i18n/showcase-schedule-messages";
import { listPublicShowcaseEditions } from "../../showcase/editions";
import { hasShowcaseControlAccess } from "../../showcase/operations";
import DiscoveryShell from "../discover/discovery-shell";
import { ServiceCard, ServiceLink, ServiceNotice, ServiceStatus } from "../service-ui";
import styles from "./schedule.module.css";
import { EditionDetails } from "./schedule-view";

const copy = showcaseScheduleMessages[defaultLocale];
const reservationCopy = showcaseReservationMessages[defaultLocale];

export const dynamic = "force-dynamic";
export const metadata: Metadata = {
  title: `${copy.publicTitle} · ${messages[defaultLocale].productName}`,
};

async function canManageShowcases() {
  const session = await getSession(await headers());
  return session ? hasShowcaseControlAccess(session.user.id) : false;
}

export default async function ShowcasesPage() {
  const [publicSchedule, access] = await Promise.allSettled([
    listPublicShowcaseEditions(),
    canManageShowcases(),
  ]);
  const editions = publicSchedule.status === "fulfilled" ? publicSchedule.value : null;

  return (
    <DiscoveryShell>
      <div className={styles.schedule}>
        <header className={styles.heading}>
          <div>
            <h1>{copy.publicTitle}</h1>
            <p>{copy.publicIntro}</p>
          </div>
          <div className={styles.controls}>
            <ServiceLink href="/showcases/reservations">
              {reservationCopy.link}
            </ServiceLink>
            {access.status === "fulfilled" && access.value && (
              <ServiceLink href="/showcases/manage" tone="quiet">
                {copy.manageLink}
              </ServiceLink>
            )}
            <ServiceLink href="/venue">{copy.enterVenue}</ServiceLink>
          </div>
        </header>
        {editions ? (
          editions.length ? (
            <div className={styles.editions}>
              {editions.map((edition) => (
                <ServiceCard
                  as="article"
                  aria-label={edition.title}
                  className={styles.edition}
                  key={edition.id}
                >
                  <h2>{edition.title}</h2>
                  {edition.cancelledAt && (
                    <ServiceStatus>{reservationCopy.states.cancelled}</ServiceStatus>
                  )}
                  <EditionDetails edition={edition} />
                </ServiceCard>
              ))}
            </div>
          ) : (
            <ServiceNotice>{copy.noPublishedEditions}</ServiceNotice>
          )
        ) : (
          <ServiceNotice tone="error">{copy.loadFailed}</ServiceNotice>
        )}
      </div>
    </DiscoveryShell>
  );
}
