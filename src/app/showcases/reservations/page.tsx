import type { Metadata } from "next";
import { headers } from "next/headers";
import { redirect } from "next/navigation";
import { getSession } from "../../../auth/server";
import { isPublicId } from "../../../discovery/query";
import { defaultLocale, messages } from "../../../i18n/messages";
import { showcaseReservationMessages } from "../../../i18n/showcase-reservation-messages";
import { showcaseScheduleMessages } from "../../../i18n/showcase-schedule-messages";
import { getOwnProfile } from "../../../profile/repository";
import { listPublicShowcaseEditions } from "../../../showcase/editions";
import { listMyReservations } from "../../../showcase/reservations";
import DiscoveryShell from "../../discover/discovery-shell";
import { signInFor } from "../../discover/engagement";
import { ServiceLink, ServiceNotice } from "../../service-ui";
import styles from "../schedule.module.css";
import ReservationManager from "./reservation-manager";

const copy = showcaseReservationMessages[defaultLocale];
const scheduleCopy = showcaseScheduleMessages[defaultLocale];

export const dynamic = "force-dynamic";
export const metadata: Metadata = {
  title: `${copy.title} · ${messages[defaultLocale].productName}`,
  robots: { index: false },
};

export default async function ReservationsPage({
  searchParams,
}: {
  searchParams: Promise<{ slot?: string | string[] }>;
}) {
  const { slot } = await searchParams;
  const initialSlot =
    typeof slot === "string" && isPublicId(slot) ? slot.toLowerCase() : undefined;
  const returnTo = initialSlot
    ? `/showcases/reservations?slot=${initialSlot}`
    : "/showcases/reservations";
  const signInHref = signInFor(returnTo);
  const session = await getSession(await headers());
  if (!session) redirect(signInHref);

  const [schedule, owner, profile] = await Promise.allSettled([
    listPublicShowcaseEditions(),
    listMyReservations(session.user.id),
    getOwnProfile(session.user),
  ]);

  return (
    <DiscoveryShell>
      <div className={styles.schedule}>
        <header className={styles.heading}>
          <div>
            <h1>{copy.title}</h1>
            <p>{copy.intro}</p>
          </div>
          <ServiceLink href="/showcases">{scheduleCopy.viewSchedule}</ServiceLink>
        </header>
        {schedule.status === "fulfilled" &&
        owner.status === "fulfilled" &&
        profile.status === "fulfilled" ? (
          <ReservationManager
            key={profile.value.publicId}
            profilePublicId={profile.value.publicId}
            initialSlot={initialSlot}
            editions={schedule.value}
            owner={owner.value}
            signInHref={signInHref}
          />
        ) : (
          <ServiceNotice tone="error">
            <p>{copy.loadFailed}</p>
            <ServiceLink href={returnTo}>{copy.refresh}</ServiceLink>
          </ServiceNotice>
        )}
      </div>
    </DiscoveryShell>
  );
}
