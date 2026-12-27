import { defaultLocale } from "../../i18n/messages";
import { showcaseReservationMessages } from "../../i18n/showcase-reservation-messages";
import { studioPerformanceMessages } from "../../i18n/studio-performances-messages";
import type {
  ArtistPerformance,
  listMyPerformances,
} from "../../showcase/artist-performances";
import type { PerformanceKind } from "../../showcase/performance-pages";
import { ResultsPagination } from "../discover/components";
import {
  ServiceArtwork,
  ServiceLink,
  ServiceNotice,
  ServiceStatus,
} from "../service-ui";
import { RefreshPublicSchedule } from "../showcases/live-schedule-view";
import { LocalPerformanceTime } from "../showcases/public-performance-view";
import { publicPerformanceHref } from "../showcases/public-schedule-links";
import { nextScheduleTransition } from "../showcases/public-schedule-navigation";
import styles from "./my-performances.module.css";
import { Recap } from "./recap";

const copy = studioPerformanceMessages[defaultLocale];
const booking = showcaseReservationMessages[defaultLocale];
const kinds = ["open-stage", "scheduled-showcase"] as const;

function studioHref(kind?: PerformanceKind, page = 1) {
  const query = new URLSearchParams();
  if (kind) query.set("performanceKind", kind);
  if (page > 1) query.set("performancePage", String(page));
  return `/tracks${query.size ? `?${query}` : ""}#my-performances`;
}

function reservationHref(reservationId: string, action?: "change" | "cancel") {
  const search = new URLSearchParams({ reservation: reservationId });
  if (action) search.set("action", action);
  return `/showcases/reservations?${search}${action === "change" ? "" : `#reservation-${reservationId}`}`;
}

function PerformanceRecord({ performance }: { performance: ArtistPerformance }) {
  const { status, reservationId, replacementReservationId } = performance;
  const current = status === "scheduled" || status === "live";
  return (
    <li
      className={styles.record}
      data-performance-id={performance.id}
      data-performance-status={status}
    >
      <ServiceArtwork
        name={performance.title ?? copy.performance}
        src={performance.coverUrl}
        kind="track"
        className={styles.cover}
      />
      <div className={styles.metadata}>
        <h3>{performance.title ?? copy.performance}</h3>
        <p>
          {copy.kinds[performance.kind]}
          {performance.editionTitle && ` · ${performance.editionTitle}`}
        </p>
        <p className={styles.times}>
          <span>
            {copy.assigned}{" "}
            <LocalPerformanceTime value={performance.startsAt} showSeconds /> –{" "}
            <LocalPerformanceTime value={performance.endsAt} showSeconds />
          </span>
          {performance.interruptedAt && (
            <span>
              {copy.stopped}{" "}
              <LocalPerformanceTime value={performance.interruptedAt} showSeconds />
            </span>
          )}
          {performance.cancelledAt && (
            <span>
              {copy.cancelledAt}{" "}
              <LocalPerformanceTime value={performance.cancelledAt} showSeconds />
            </span>
          )}
        </p>
      </div>
      <div className={styles.controls}>
        <ServiceStatus
          tone={
            status === "live"
              ? "live"
              : status === "scheduled"
                ? "scheduled"
                : "neutral"
          }
        >
          {copy.states[status]}
        </ServiceStatus>
        {status === "scheduled" && reservationId && (
          <>
            <ServiceLink tone="quiet" href={reservationHref(reservationId, "change")}>
              {booking.change}
            </ServiceLink>
            <ServiceLink tone="quiet" href={reservationHref(reservationId, "cancel")}>
              {booking.cancel}
            </ServiceLink>
          </>
        )}
        {replacementReservationId && (
          <ServiceLink tone="quiet" href={reservationHref(replacementReservationId)}>
            {copy.replacement}
          </ServiceLink>
        )}
        {status === "completed" && <Recap show={performance} />}
        {current && performance.trackPublicId && (
          <ServiceLink tone="quiet" href={publicPerformanceHref(performance.id)}>
            {copy.performance}
          </ServiceLink>
        )}
      </div>
    </li>
  );
}

export default function MyPerformances({
  kind,
  result,
}: {
  kind?: PerformanceKind;
  result: Awaited<ReturnType<typeof listMyPerformances>> | null;
}) {
  return (
    <section
      id="my-performances"
      aria-labelledby="my-performances-heading"
      className={styles.section}
    >
      <header className={styles.heading}>
        <h2 id="my-performances-heading">{copy.title}</h2>
        <ServiceLink href="/showcases/reservations" tone="primary">
          {copy.reserve}
        </ServiceLink>
      </header>
      <nav aria-label={copy.all} className={styles.filters}>
        <ServiceLink
          href={studioHref()}
          tone="quiet"
          aria-current={!kind ? "page" : undefined}
        >
          {copy.all}
        </ServiceLink>
        {kinds.map((value) => (
          <ServiceLink
            key={value}
            href={studioHref(value)}
            tone="quiet"
            aria-current={value === kind ? "page" : undefined}
          >
            {copy.kinds[value]}
          </ServiceLink>
        ))}
      </nav>
      {result ? (
        <>
          <dl aria-label={copy.counts} className={styles.totals}>
            {Object.entries(copy.states).map(([state, title]) => (
              <div key={state} data-performance-count={state}>
                <dt>{title}</dt>
                <dd>{result.counts[state as ArtistPerformance["status"]]}</dd>
              </div>
            ))}
          </dl>
          <p className={styles.policy}>{copy.period}</p>
          {result.items.length ? (
            <ul className={styles.list}>
              {result.items.map((performance) => (
                <PerformanceRecord key={performance.id} performance={performance} />
              ))}
            </ul>
          ) : (
            <ServiceNotice>{copy.empty}</ServiceNotice>
          )}
          <ResultsPagination
            page={result.page}
            hasNextPage={result.hasNextPage}
            pageHref={(page) => studioHref(kind, page)}
          />
          <RefreshPublicSchedule
            serverTimeMs={result.serverTimeMs}
            nextTransitionMs={nextScheduleTransition(
              result.serverTimeMs,
              result.items.flatMap(({ status, startsAt, endsAt }) =>
                status === "scheduled" ? [startsAt] : status === "live" ? [endsAt] : [],
              ),
            )}
          />
        </>
      ) : (
        <ServiceNotice tone="error">{copy.error}</ServiceNotice>
      )}
    </section>
  );
}
