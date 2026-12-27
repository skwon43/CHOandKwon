import type { Metadata } from "next";
import { headers } from "next/headers";
import { redirect } from "next/navigation";
import { getSession } from "../../../auth/server";
import { defaultLocale, messages } from "../../../i18n/messages";
import { showcaseScheduleMessages } from "../../../i18n/showcase-schedule-messages";
import { listManagedShowcaseEditions } from "../../../showcase/editions";
import { getShowcaseControlPanel } from "../../../showcase/operations";
import { listWorldReports } from "../../../venue/world-moderation";
import DiscoveryShell from "../../discover/discovery-shell";
import { signInFor } from "../../discover/engagement";
import { ServiceLink, ServiceNotice } from "../../service-ui";
import styles from "../schedule.module.css";
import OperationsPanel from "./operations-panel";
import ScheduleEditor from "./schedule-editor";
import { VenuePulse } from "./venue-pulse";
import VenueReportsPanel from "./venue-reports-panel";

const copy = showcaseScheduleMessages[defaultLocale];

export const dynamic = "force-dynamic";
export const metadata: Metadata = {
  title: `${copy.manageTitle} · ${messages[defaultLocale].productName}`,
  robots: { index: false },
};

export default async function ShowcaseManagementPage() {
  const session = await getSession(await headers());
  if (!session) redirect(signInFor("/showcases/manage"));
  const [list, operations, reports] = await Promise.allSettled([
    listManagedShowcaseEditions(session.user.id),
    getShowcaseControlPanel(session.user.id),
    listWorldReports(session.user.id),
  ]);

  return (
    <DiscoveryShell>
      <div className={styles.schedule}>
        <header className={styles.heading}>
          <div>
            <h1>{copy.manageTitle}</h1>
            {list.status === "fulfilled" && list.value && <p>{copy.manageIntro}</p>}
          </div>
          <ServiceLink href="/showcases">{copy.viewSchedule}</ServiceLink>
        </header>
        {operations.status === "fulfilled" && operations.value && (
          <VenuePulse userId={session.user.id} />
        )}
        {reports.status === "fulfilled" && reports.value && (
          <VenueReportsPanel initial={reports.value} />
        )}
        {operations.status === "fulfilled" && operations.value && (
          <OperationsPanel initial={operations.value} />
        )}
        {list.status === "fulfilled" && list.value && (
          <ScheduleEditor
            key={list.value
              .filter(({ status }) => status === "cancelled")
              .map(({ id }) => id)
              .join(",")}
            initialEditions={list.value}
            observedAt={Date.now()}
          />
        )}
        {(list.status === "rejected" ||
          operations.status === "rejected" ||
          reports.status === "rejected") && (
          <ServiceNotice tone="error">{copy.loadFailed}</ServiceNotice>
        )}
        {list.status === "fulfilled" &&
          operations.status === "fulfilled" &&
          reports.status === "fulfilled" &&
          !list.value &&
          !operations.value &&
          !reports.value && (
            <ServiceNotice tone="error">{copy.permissionRequired}</ServiceNotice>
          )}
      </div>
    </DiscoveryShell>
  );
}
