import { defaultLocale } from "../../i18n/messages";
import { publicShowcaseMessages } from "../../i18n/public-showcase-messages";
import { showcaseScheduleMessages } from "../../i18n/showcase-schedule-messages";
import { ServiceLink, ServiceNotice } from "../service-ui";
import { RetryPublicSchedule } from "./live-schedule-view";
import styles from "./public-schedule.module.css";

const copy = publicShowcaseMessages[defaultLocale];
const scheduleCopy = showcaseScheduleMessages[defaultLocale];

export function SchedulePagination({
  path,
  page,
  hasNextPage,
}: {
  path: string;
  page: number;
  hasNextPage: boolean;
}) {
  if (page === 1 && !hasNextPage) return null;
  const href = (number: number) => (number === 1 ? path : `${path}?page=${number}`);
  return (
    <nav aria-label={copy.pagination} className={styles.pagination}>
      {page > 1 && <ServiceLink href={href(page - 1)}>{copy.previous}</ServiceLink>}
      <span aria-current="page">{copy.page(page)}</span>
      {hasNextPage && <ServiceLink href={href(page + 1)}>{copy.next}</ServiceLink>}
    </nav>
  );
}

export function PublicScheduleError() {
  return (
    <ServiceNotice tone="error" className={styles.pagination}>
      <p>{scheduleCopy.loadFailed}</p>
      <RetryPublicSchedule />
    </ServiceNotice>
  );
}

export function nextScheduleTransition(now: number, times: string[]) {
  const next = times.reduce((earliest, value) => {
    const time = Date.parse(value);
    return time > now ? Math.min(earliest, time) : earliest;
  }, Number.POSITIVE_INFINITY);
  return Number.isFinite(next) ? next : undefined;
}
