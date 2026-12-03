import { defaultLocale } from "../../i18n/messages";
import { showcaseReservationMessages } from "../../i18n/showcase-reservation-messages";
import { showcaseScheduleMessages } from "../../i18n/showcase-schedule-messages";
import type { PublicShowcaseEdition } from "../../showcase/editions";
import { ServiceLink, ServiceStatus } from "../service-ui";
import styles from "./schedule.module.css";

const copy = showcaseScheduleMessages[defaultLocale];
const reservationCopy = showcaseReservationMessages[defaultLocale];

export function formatScheduleTime(value: string, timeZone: string) {
  const date = new Date(value);
  return new Intl.DateTimeFormat(defaultLocale, {
    year: "numeric",
    month: "short",
    day: "numeric",
    hour: "2-digit",
    minute: "2-digit",
    ...(date.getUTCSeconds() ? { second: "2-digit" } : {}),
    hourCycle: "h23",
    timeZone,
    timeZoneName: "shortOffset",
  }).format(date);
}

export function ScheduleTime({ value, timeZone }: { value: string; timeZone: string }) {
  return <time dateTime={value}>{formatScheduleTime(value, timeZone)}</time>;
}

export function ScheduleRange({
  startsAt,
  endsAt,
  timeZone,
}: Pick<PublicShowcaseEdition, "startsAt" | "endsAt" | "timeZone">) {
  return (
    <span className={styles.range}>
      <ScheduleTime value={startsAt} timeZone={timeZone} />
      {" – "}
      <ScheduleTime value={endsAt} timeZone={timeZone} />
    </span>
  );
}

export function stageDuration(seconds: number) {
  const remainder = seconds % 60;
  const minutes = Math.floor(seconds / 60);
  const format = (value: number, unit: "minute" | "second") =>
    new Intl.NumberFormat(defaultLocale, {
      style: "unit",
      unit,
      unitDisplay: "short",
    }).format(value);
  return [
    minutes > 0 ? format(minutes, "minute") : "",
    remainder || !minutes ? format(remainder, "second") : "",
  ]
    .filter(Boolean)
    .join(" ");
}

export function EditionDetails({
  edition,
  showBookability = false,
  displayTimeZone = edition.timeZone,
}: {
  edition: Omit<PublicShowcaseEdition, "publishedAt">;
  showBookability?: boolean;
  displayTimeZone?: string;
}) {
  const SlotHeading = showBookability ? "h4" : "h3";
  return (
    <>
      <div>
        <ScheduleRange {...edition} timeZone={displayTimeZone} />
        <p className={styles.zone}>{displayTimeZone}</p>
      </div>
      {edition.description && (
        <p className={styles.description}>{edition.description}</p>
      )}
      <div className={styles.edition}>
        <SlotHeading className={styles.slotsHeading}>{copy.slots}</SlotHeading>
        {edition.slots.length ? (
          <ul className={styles.slotList} aria-label={copy.slots}>
            {edition.slots.map((slot) => (
              <li className={styles.slotRow} key={slot.id}>
                <ScheduleRange {...slot} timeZone={displayTimeZone} />
                <dl>
                  <dt>{copy.stageTime}</dt>
                  <dd>{stageDuration(slot.stageSeconds)}</dd>
                </dl>
                {showBookability ? (
                  <ServiceStatus>
                    {slot.bookable ? copy.bookable : copy.closed}
                  </ServiceStatus>
                ) : (
                  <div className={styles.controls}>
                    <ServiceStatus tone={slot.occupied ? "scheduled" : "neutral"}>
                      {reservationCopy.availability[slot.reservationAvailability]}
                    </ServiceStatus>
                    {slot.reservationAvailability === "open" && (
                      <ServiceLink
                        href={`/showcases/reservations?slot=${slot.id}`}
                        tone="quiet"
                      >
                        {reservationCopy.reserveSlot}
                      </ServiceLink>
                    )}
                  </div>
                )}
              </li>
            ))}
          </ul>
        ) : (
          <p className={styles.help}>{copy.noSlots}</p>
        )}
      </div>
    </>
  );
}
