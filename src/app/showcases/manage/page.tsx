import type { Metadata } from "next";
import { headers } from "next/headers";
import { redirect } from "next/navigation";
import { getSession } from "../../../auth/server";
import { defaultLocale, messages } from "../../../i18n/messages";
import { showcaseScheduleMessages } from "../../../i18n/showcase-schedule-messages";
import { listManagedShowcaseEditions } from "../../../showcase/editions";
import DiscoveryShell from "../../discover/discovery-shell";
import { signInFor } from "../../discover/engagement";
import { ServiceLink, ServiceNotice } from "../../service-ui";
import styles from "../schedule.module.css";
import ScheduleEditor from "./schedule-editor";

const copy = showcaseScheduleMessages[defaultLocale];

export const dynamic = "force-dynamic";
export const metadata: Metadata = {
  title: `${copy.manageTitle} · ${messages[defaultLocale].productName}`,
  robots: { index: false },
};

export default async function ShowcaseManagementPage() {
  const session = await getSession(await headers());
  if (!session) redirect(signInFor("/showcases/manage"));
  const [list] = await Promise.allSettled([
    listManagedShowcaseEditions(session.user.id),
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
        {list.status === "rejected" ? (
          <ServiceNotice tone="error">{copy.loadFailed}</ServiceNotice>
        ) : list.value ? (
          <ScheduleEditor initialEditions={list.value} observedAt={Date.now()} />
        ) : (
          <ServiceNotice tone="error">{copy.permissionRequired}</ServiceNotice>
        )}
      </div>
    </DiscoveryShell>
  );
}
