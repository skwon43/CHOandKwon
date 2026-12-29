"use client";

import { useRouter } from "next/navigation";
import { useEffect, useState } from "react";
import { label } from "../../i18n/launch";
import { defaultLocale } from "../../i18n/messages";
import { publicShowcaseMessages } from "../../i18n/public-showcase-messages";
import { showcaseReservationMessages } from "../../i18n/showcase-reservation-messages";
import { showcaseScheduleMessages } from "../../i18n/showcase-schedule-messages";
import type { PublicShowcaseEdition } from "../../showcase/editions";
import type { PublicPerformance } from "../../showcase/public-schedule";
import { ServiceButton, ServiceCard, ServiceLink, ServiceStatus } from "../service-ui";
import {
  PublicPerformanceList,
  useLocalScheduleTimeZone,
} from "./public-performance-view";
import styles from "./public-schedule.module.css";
import { localScheduleDay } from "./public-schedule-dates";
import { publicEditionHref } from "./public-schedule-links";
import sectionStyles from "./schedule.module.css";
import { EditionDetails } from "./schedule-view";

const copy = publicShowcaseMessages[defaultLocale];
const scheduleCopy = showcaseScheduleMessages[defaultLocale];
const reservationCopy = showcaseReservationMessages[defaultLocale];

export function PerformanceDates({
  performances,
  serverTimeMs,
  showLocalTime = true,
}: {
  performances: PublicPerformance[];
  serverTimeMs: number;
  showLocalTime?: boolean;
}) {
  const timeZone = useLocalScheduleTimeZone();
  const today = localScheduleDay(new Date(serverTimeMs), timeZone);
  const days = new Map<string, PublicPerformance[]>();
  const headingFormat = new Intl.DateTimeFormat(defaultLocale, {
    weekday: "long",
    month: "long",
    day: "numeric",
    year: "numeric",
    timeZone,
  });

  for (const performance of performances) {
    const day = localScheduleDay(new Date(performance.startsAt), timeZone);
    const existing = days.get(day);
    if (existing) existing.push(performance);
    else days.set(day, [performance]);
  }

  return (
    <>
      {showLocalTime && (
        <p className={styles.timeZone}>{`${copy.localTime} · ${timeZone}`}</p>
      )}
      {[...days].map(([day, items]) => (
        <section key={day} data-schedule-date={day} className={styles.day}>
          <h3>
            {day === today
              ? copy.today
              : headingFormat.format(new Date(items[0].startsAt))}
          </h3>
          <PublicPerformanceList performances={items} showDates={false} />
        </section>
      ))}
    </>
  );
}

export function ScheduleChanges({
  performances,
  serverTimeMs,
  showLocalTime,
}: {
  performances: PublicPerformance[];
  serverTimeMs: number;
  showLocalTime: boolean;
}) {
  if (!performances.length) return null;
  return (
    <section className={styles.stack} aria-labelledby="showcase-changes-heading">
      <h2 id="showcase-changes-heading" className={styles.sectionTitle}>
        {copy.changes}
      </h2>
      <PerformanceDates
        performances={performances}
        serverTimeMs={serverTimeMs}
        showLocalTime={showLocalTime}
      />
    </section>
  );
}

export function PublicEditionCard({
  edition,
  detail = false,
  continuingPerformance = false,
}: {
  edition: PublicShowcaseEdition;
  detail?: boolean;
  continuingPerformance?: boolean;
}) {
  const timeZone = useLocalScheduleTimeZone();
  return (
    <ServiceCard
      as="article"
      aria-label={edition.title}
      className={sectionStyles.edition}
      data-edition-id={edition.id}
    >
      {!detail && <h3 className={sectionStyles.editionTitle}>{edition.title}</h3>}
      <ServiceStatus tone={edition.cancelledAt ? "neutral" : "scheduled"}>
        {edition.cancelledAt
          ? reservationCopy.states.cancelled
          : scheduleCopy.published}
      </ServiceStatus>
      {detail && edition.cancelledAt && (
        <p>
          {continuingPerformance
            ? copy.notices.cancelledEditionLive
            : copy.notices.cancelledEdition}
        </p>
      )}
      <EditionDetails edition={edition} displayTimeZone={timeZone} />
      {!detail && (
        <div className={sectionStyles.controls}>
          <ServiceLink href={publicEditionHref(edition.id)} tone="quiet">
            {copy.viewEdition}
          </ServiceLink>
        </div>
      )}
    </ServiceCard>
  );
}

export function RefreshPublicSchedule({
  serverTimeMs,
  nextTransitionMs,
}: {
  serverTimeMs: number;
  nextTransitionMs?: number;
}) {
  const router = useRouter();
  useEffect(() => {
    const wait =
      nextTransitionMs === undefined
        ? 60_000
        : Math.min(60_000, Math.max(1_000, nextTransitionMs - serverTimeMs + 200));
    const refreshVisible = () => {
      if (!document.hidden) router.refresh();
    };
    const timeout = window.setTimeout(refreshVisible, wait);
    document.addEventListener("visibilitychange", refreshVisible);
    return () => {
      window.clearTimeout(timeout);
      document.removeEventListener("visibilitychange", refreshVisible);
    };
  }, [router, serverTimeMs, nextTransitionMs]);
  return null;
}

export function RetryPublicSchedule() {
  const router = useRouter();
  return <ServiceButton onClick={() => router.refresh()}>{copy.retry}</ServiceButton>;
}

export function CopyScheduleLink({ path }: { path: string }) {
  const [copied, setCopied] = useState(false);
  const [fallback, setFallback] = useState<string>();

  const [canShare, enableShare] = useState(false);
  useEffect(() => enableShare(typeof navigator.share === "function"), []);
  async function share() {
    const url = new URL(path, window.location.origin).href;
    try {
      await navigator.share({ url, title: document.title });
      setFallback(undefined);
    } catch (error) {
      if (error instanceof DOMException && error.name === "AbortError") return;
      setFallback(url);
      setCopied(false);
    }
  }
  async function copyLink() {
    const href = new URL(path, window.location.origin).href;
    try {
      await navigator.clipboard.writeText(href);
      setCopied(true);
      setFallback(undefined);
    } catch {
      setFallback(href);
      setCopied(false);
    }
  }

  return (
    <div className={styles.share}>
      <div className={sectionStyles.controls}>
        {canShare && (
          <ServiceButton onClick={share} data-testid="set-share">
            {label("Share", "공유하기", "共有")}
          </ServiceButton>
        )}
        <ServiceButton onClick={copyLink}>{copy.copyLink}</ServiceButton>
        <span aria-live="polite" className={styles.byline}>
          {copied ? copy.linkCopied : ""}
        </span>
      </div>
      {fallback && (
        <input
          className={`service-input ${styles.shareFallback}`}
          type="url"
          readOnly
          aria-label={copy.shareLink}
          value={fallback}
          onFocus={(event) => event.currentTarget.select()}
        />
      )}
    </div>
  );
}
