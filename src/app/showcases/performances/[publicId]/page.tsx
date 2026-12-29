import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { cache } from "react";
import { isPublicId } from "../../../../discovery/query";
import { defaultLocale, messages } from "../../../../i18n/messages";
import { publicShowcaseMessages } from "../../../../i18n/public-showcase-messages";
import {
  getPublicPerformance,
  type PublicPerformance,
} from "../../../../showcase/public-schedule";
import DiscoveryShell from "../../../discover/discovery-shell";
import { ServiceLink } from "../../../service-ui";
import { CopyScheduleLink, RefreshPublicSchedule } from "../../live-schedule-view";
import { PublicPerformanceFeature } from "../../public-performance-view";
import styles from "../../public-schedule.module.css";
import { publicEditionHref, publicPerformanceHref } from "../../public-schedule-links";
import {
  nextScheduleTransition,
  PublicScheduleError,
} from "../../public-schedule-navigation";
import sectionStyles from "../../schedule.module.css";

const copy = publicShowcaseMessages[defaultLocale];

export const dynamic = "force-dynamic";
const fallback: Metadata = {
  title: `${copy.performance} · ${messages[defaultLocale].productName}`,
};

const lookup = cache(async (publicId: string) => {
  const now = new Date();
  return { now, performance: await getPublicPerformance(publicId, now) };
});

export async function generateMetadata({
  params,
}: {
  params: Promise<{ publicId: string }>;
}): Promise<Metadata> {
  const { publicId } = await params;
  if (!isPublicId(publicId)) return fallback;
  try {
    const { performance: set } = await lookup(publicId);
    if (
      !set ||
      (set.status !== "scheduled" && set.status !== "live") ||
      !set.artistName ||
      !set.title
    )
      return fallback;
    const title = [set.artistName, set.title, messages[defaultLocale].productName].join(
      " · ",
    );
    const description = new Date(set.startsAt).toUTCString();
    return {
      title,
      description,
      openGraph: { title, description, type: "website" },
      twitter: { card: "summary", title, description },
    };
  } catch {
    return fallback;
  }
}

export default async function PublicPerformancePage({
  params,
}: {
  params: Promise<{ publicId: string }>;
}) {
  const { publicId } = await params;
  if (!isPublicId(publicId)) notFound();

  let now: Date;
  let performance: PublicPerformance | undefined;
  try {
    ({ performance, now } = await lookup(publicId));
  } catch {
    return (
      <DiscoveryShell>
        <div className={styles.stack}>
          <div className={sectionStyles.heading}>
            <h1>{copy.performance}</h1>
          </div>
          <PublicScheduleError />
          <div className={sectionStyles.controls}>
            <ServiceLink href="/showcases">{copy.backToSchedule}</ServiceLink>
          </div>
        </div>
      </DiscoveryShell>
    );
  }
  if (!performance) notFound();

  const serverTimeMs = now.getTime();
  return (
    <DiscoveryShell>
      <div className={styles.detailBody}>
        <div className={sectionStyles.controls}>
          <ServiceLink href="/showcases" tone="quiet">
            {copy.backToSchedule}
          </ServiceLink>
          {performance.editionId && (
            <ServiceLink href={publicEditionHref(performance.editionId)} tone="quiet">
              {copy.viewEdition}
            </ServiceLink>
          )}
        </div>
        <PublicPerformanceFeature
          performance={performance}
          detail
          serverTimeMs={serverTimeMs}
        />
        <CopyScheduleLink path={publicPerformanceHref(performance.id)} />
        <RefreshPublicSchedule
          serverTimeMs={serverTimeMs}
          nextTransitionMs={nextScheduleTransition(serverTimeMs, [
            performance.startsAt,
            performance.endsAt,
          ])}
        />
      </div>
    </DiscoveryShell>
  );
}
