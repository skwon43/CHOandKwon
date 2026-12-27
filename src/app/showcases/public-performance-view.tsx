"use client";

import Link from "next/link";
import { useSyncExternalStore } from "react";
import { listenLabel } from "../../i18n/launch";
import { defaultLocale } from "../../i18n/messages";
import { publicShowcaseMessages } from "../../i18n/public-showcase-messages";
import type { PublicPerformance } from "../../showcase/public-schedule";
import { ServiceArtwork, ServiceCard, ServiceLink, ServiceStatus } from "../service-ui";
import styles from "./public-schedule.module.css";
import { localScheduleDay } from "./public-schedule-dates";
import { publicPerformanceHref } from "./public-schedule-links";
import sectionStyles from "./schedule.module.css";
import { stageDuration } from "./schedule-view";
import { SetTools } from "./set-tools";

const copy = publicShowcaseMessages[defaultLocale];

function subscribeToTimeZone() {
  return () => undefined;
}

export function useLocalScheduleTimeZone() {
  return useSyncExternalStore(
    subscribeToTimeZone,
    () => Intl.DateTimeFormat().resolvedOptions().timeZone,
    () => "UTC",
  );
}

function formatPerformanceTime(
  value: string,
  timeZone: string,
  showDate: boolean,
  showSeconds = false,
) {
  return new Intl.DateTimeFormat(defaultLocale, {
    ...(showDate ? { month: "short", day: "numeric" } : {}),
    hour: "2-digit",
    minute: "2-digit",
    ...(showSeconds ? { second: "2-digit" } : {}),
    hourCycle: "h23",
    timeZone,
  }).format(new Date(value));
}

export function LocalPerformanceTime({
  value,
  showSeconds,
}: {
  value: string;
  showSeconds?: boolean;
}) {
  const timeZone = useLocalScheduleTimeZone();
  return (
    <time dateTime={value}>
      {formatPerformanceTime(value, timeZone, true, showSeconds)}
    </time>
  );
}

function PerformanceArtist({ performance }: { performance: PublicPerformance }) {
  if (!performance.artistName) return null;
  return (
    <p className={styles.byline}>
      {performance.artistPublicId ? (
        <Link
          href={`/discover/artists/${encodeURIComponent(performance.artistPublicId)}`}
          prefetch={false}
          className={styles.textLink}
        >
          {performance.artistName}
        </Link>
      ) : (
        performance.artistName
      )}
    </p>
  );
}

function PerformanceStatus({ status }: { status: PublicPerformance["status"] }) {
  const tone =
    status === "live" ? "live" : status === "scheduled" ? "scheduled" : "neutral";
  return <ServiceStatus tone={tone}>{copy.status[status]}</ServiceStatus>;
}

function PublicPerformanceArtwork({
  performance,
  className,
  feature = false,
}: {
  performance: PublicPerformance;
  className: string;
  feature?: boolean;
}) {
  return (
    <ServiceArtwork
      name={
        (performance.coverUrl ? performance.title : performance.artistName) ??
        performance.title ??
        copy.performance
      }
      kind={performance.coverUrl || !performance.artistName ? "track" : "artist"}
      src={performance.coverUrl ?? performance.artistAvatarUrl}
      loading={feature ? "eager" : "lazy"}
      className={className}
    />
  );
}

export function PublicPerformanceList({
  performances,
  showArtists = true,
  showDates = true,
  className,
}: {
  performances: PublicPerformance[];
  showArtists?: boolean;
  showDates?: boolean;
  className?: string;
}) {
  const timeZone = useLocalScheduleTimeZone();
  return (
    <ul className={className ? `${styles.list} ${className}` : styles.list}>
      {performances.map((performance) => (
        <li
          key={performance.id}
          className={styles.row}
          data-performance-id={performance.id}
          data-performance-status={performance.status}
        >
          <time
            id={`performance-time-${performance.id}`}
            dateTime={performance.startsAt}
            className={`${styles.clock} ${styles.rowClock}`}
          >
            {formatPerformanceTime(performance.startsAt, timeZone, showDates)}
          </time>
          <div className={styles.rowInfo}>
            <PublicPerformanceArtwork
              performance={performance}
              className={styles.rowArtwork}
            />
            <div className={styles.rowTrack}>
              <p className={styles.rowTitle} id={`performance-title-${performance.id}`}>
                {performance.title ?? copy.performance}
              </p>
              {showArtists && <PerformanceArtist performance={performance} />}
            </div>
          </div>
          <div className={styles.rowActions}>
            <PerformanceStatus status={performance.status} />
            <Link
              href={publicPerformanceHref(performance.id)}
              prefetch={false}
              className={`${styles.viewLink} ${styles.textLink}`}
              aria-describedby={`performance-title-${performance.id} performance-time-${performance.id}`}
            >
              {copy.viewPerformance}
            </Link>
          </div>
        </li>
      ))}
    </ul>
  );
}

export function PublicPerformanceFeature({
  performance,
  detail = false,
  serverTimeMs,
}: {
  performance: PublicPerformance;
  detail?: boolean;
  serverTimeMs?: number;
}) {
  const Title = detail ? "h1" : "h3";
  const timeZone = useLocalScheduleTimeZone();
  const status = performance.status;
  const crossesDate =
    localScheduleDay(new Date(performance.startsAt), timeZone) !==
    localScheduleDay(new Date(performance.endsAt), timeZone);
  const notice =
    status === "scheduled"
      ? copy.scheduledNotice
      : status === "live"
        ? null
        : copy.notices[status];
  return (
    <ServiceCard
      as="article"
      className={styles.hero}
      aria-label={performance.title ?? copy.performance}
      data-performance-id={performance.id}
      data-performance-status={status}
    >
      <PublicPerformanceArtwork
        performance={performance}
        className={styles.featureArtwork}
        feature
      />
      <div className={styles.featureBody}>
        <p className={styles.category}>
          {performance.kind === "open-stage" ? copy.openStage : copy.scheduledShowcase}
        </p>
        <PerformanceStatus status={status} />
        <Title className={styles.featureTitle}>
          {performance.title ?? copy.performance}
        </Title>
        <PerformanceArtist performance={performance} />
        <p className={styles.clock}>
          <time dateTime={performance.startsAt}>
            {formatPerformanceTime(performance.startsAt, timeZone, true, detail)}
          </time>
          {" – "}
          <time dateTime={performance.endsAt}>
            {formatPerformanceTime(performance.endsAt, timeZone, crossesDate, detail)}
          </time>
          {` · ${timeZone}`}
        </p>
        {detail && performance.durationSeconds !== null && (
          <dl className={styles.trackLength}>
            <dt>{copy.trackLength}</dt>
            <dd>{stageDuration(performance.durationSeconds)}</dd>
          </dl>
        )}
        {detail && (
          <SetTools
            key={performance.id}
            show={performance}
            serverTimeMs={serverTimeMs}
          />
        )}
        {detail && notice && <p className={styles.byline}>{notice}</p>}
        {(!detail || performance.canEnter) && (
          <div className={sectionStyles.controls}>
            {performance.canEnter && (
              <ServiceLink href="/venue" tone="primary">
                {copy.venueEntry}
              </ServiceLink>
            )}
            {performance.canEnter && (
              <ServiceLink href="/listen">{listenLabel}</ServiceLink>
            )}
            {!detail && (
              <ServiceLink href={publicPerformanceHref(performance.id)}>
                {copy.viewPerformance}
              </ServiceLink>
            )}
          </div>
        )}
      </div>
    </ServiceCard>
  );
}
