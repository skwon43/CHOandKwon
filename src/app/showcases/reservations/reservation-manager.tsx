"use client";

import { useRouter } from "next/navigation";
import {
  type FormEvent,
  useEffect,
  useRef,
  useState,
  useSyncExternalStore,
  useTransition,
} from "react";
import { isPublicId } from "../../../discovery/query";
import { defaultLocale } from "../../../i18n/messages";
import { showcaseReservationMessages } from "../../../i18n/showcase-reservation-messages";
import { showcaseScheduleMessages } from "../../../i18n/showcase-schedule-messages";
import type { PublicShowcaseEdition } from "../../../showcase/editions";
import type { listMyReservations, Reservation } from "../../../showcase/reservations";
import {
  ServiceButton,
  ServiceCard,
  ServiceLink,
  ServiceNotice,
  ServiceStatus,
} from "../../service-ui";
import scheduleStyles from "../schedule.module.css";
import {
  formatScheduleTime,
  ScheduleRange,
  ScheduleTime,
  stageDuration,
} from "../schedule-view";
import styles from "./reservation.module.css";

const copy = showcaseReservationMessages[defaultLocale];
const scheduleCopy = showcaseScheduleMessages[defaultLocale];
const actionUrl = "/api/showcase/reservations";

type Owner = Awaited<ReturnType<typeof listMyReservations>>;
type Booking = {
  slotId: string;
  trackPublicId: string;
  requestId: string;
} & ({ action: "reserve" } | { action: "move"; reservationId: string });
type Command = Booking | { action: "cancel"; reservationId: string };
type Feedback = { tone: "error" | "success"; message: string; signIn?: boolean };

function subscribeToTimeZone() {
  return () => {};
}

function readBooking(key: string): Booking | undefined {
  try {
    const booking = JSON.parse(sessionStorage.getItem(key) ?? "null");
    if (
      (booking?.action === "reserve" || booking?.action === "move") &&
      [booking.slotId, booking.trackPublicId, booking.requestId].every(
        (id) => typeof id === "string" && isPublicId(id),
      )
    ) {
      const { slotId, trackPublicId, requestId } = booking;
      if (booking.action === "move") {
        if (
          typeof booking.reservationId !== "string" ||
          !isPublicId(booking.reservationId)
        )
          return;
        return {
          action: "move",
          reservationId: booking.reservationId,
          slotId,
          trackPublicId,
          requestId,
        };
      }
      return { action: "reserve", slotId, trackPublicId, requestId };
    }
  } catch {
    // In-page retries work when tab storage is unavailable.
  }
}

function saveBooking(key: string, booking?: Booking) {
  try {
    if (booking) sessionStorage.setItem(key, JSON.stringify(booking));
    else sessionStorage.removeItem(key);
  } catch {
    // The component also retains the pending request in memory.
  }
}

function getFeedback(code: unknown, status: number): Feedback {
  return {
    tone: "error",
    message:
      typeof code === "string" && Object.hasOwn(copy.errors, code)
        ? copy.errors[code as keyof typeof copy.errors]
        : copy.actionFailed,
    signIn: status === 401,
  };
}

function ReservationForm({
  editions,
  eligibleTracks,
  initialSlot,
  timeZone,
  disabled,
  canSubmit,
  reserve,
  replacing,
  keep,
}: {
  editions: PublicShowcaseEdition[];
  eligibleTracks: Owner["eligibleTracks"];
  initialSlot?: string;
  timeZone: string;
  disabled: boolean;
  canSubmit: boolean;
  reserve: (slotId: string, trackPublicId: string) => void;
  replacing?: Reservation;
  keep: () => void;
}) {
  const changeHeading = useRef<HTMLHeadingElement>(null);
  const defaultTrack = replacing?.trackPublicId ?? "";
  const [editionId, setEditionId] = useState(
    () =>
      editions.find((edition) => edition.slots.some(({ id }) => id === initialSlot))
        ?.id ?? "",
  );
  const [slotId, setSlotId] = useState(initialSlot ?? "");
  const [trackId, setTrackId] = useState(defaultTrack);
  const activeTitle = replacing ? copy.change : copy.title;
  const edition = editions.find(({ id }) => id === editionId);
  const slot = edition?.slots.find(({ id }) => id === slotId);
  const track = eligibleTracks.find(({ publicId }) => publicId === trackId);
  const usableStageMs = slot
    ? Date.parse(slot.endsAt) - Date.parse(slot.startsAt) - slot.turnoverSeconds * 1_000
    : 0;
  const fits = (duration: number) => Math.ceil(duration * 1_000) <= usableStageMs;
  const valid =
    slot &&
    slot.reservationAvailability === "open" &&
    track &&
    fits(track.durationSeconds);

  useEffect(() => changeHeading.current?.focus(), []);

  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (canSubmit && valid) reserve(slot.id, track.publicId);
  }

  if (!editions.length && !replacing)
    return <ServiceNotice>{scheduleCopy.noPublishedEditions}</ServiceNotice>;

  return (
    <ServiceCard>
      <form aria-label={activeTitle} onSubmit={submit}>
        <fieldset className={scheduleStyles.form} disabled={disabled}>
          <legend className="sr-only">{activeTitle}</legend>
          {replacing && (
            <>
              <h2 ref={changeHeading} tabIndex={-1}>
                {copy.change}
              </h2>
              <p>{copy.changeHelp}</p>
              <dl className={styles.details}>
                <div>
                  <dt>{copy.originalTime}</dt>
                  <dd>
                    <ScheduleRange {...replacing} timeZone={timeZone} />
                  </dd>
                </div>
              </dl>
              {!editions.length && (
                <ServiceNotice>{scheduleCopy.noPublishedEditions}</ServiceNotice>
              )}
            </>
          )}
          <p className={scheduleStyles.help}>{copy.localTime}</p>
          <label className={`${scheduleStyles.field} ${styles.field}`}>
            <span>{copy.selectEdition}</span>
            <select
              className="service-input"
              name="edition"
              required
              value={edition?.id ?? ""}
              onChange={(event) => {
                setEditionId(event.target.value);
                setSlotId("");
                setTrackId(defaultTrack);
              }}
            >
              <option value="">{copy.chooseEdition}</option>
              {editions.map((entry) => (
                <option key={entry.id} value={entry.id}>
                  {entry.title} · {formatScheduleTime(entry.startsAt, timeZone)}
                </option>
              ))}
            </select>
          </label>
          <label className={`${scheduleStyles.field} ${styles.field}`}>
            <span>{copy.selectSlot}</span>
            <select
              className="service-input"
              name="slot"
              required
              disabled={!edition?.slots.length}
              value={slot?.id ?? ""}
              onChange={(event) => {
                setSlotId(event.target.value);
                setTrackId(defaultTrack);
              }}
            >
              <option value="">{copy.chooseSlot}</option>
              {edition?.slots.map((entry) => (
                <option
                  key={entry.id}
                  value={entry.id}
                  disabled={entry.id === replacing?.slotId}
                >
                  {formatScheduleTime(entry.startsAt, timeZone)} ·{" "}
                  {copy.availability[entry.reservationAvailability]}
                </option>
              ))}
            </select>
          </label>
          {edition && !edition.slots.length && (
            <p className={scheduleStyles.help}>{copy.noSlots}</p>
          )}
          {slot && (
            <>
              <div className={scheduleStyles.controls}>
                <ServiceStatus tone={slot.occupied ? "scheduled" : "neutral"}>
                  {copy.availability[slot.reservationAvailability]}
                </ServiceStatus>
                <ServiceStatus>{copy.free}</ServiceStatus>
              </div>
              <dl className={styles.details}>
                <div>
                  <dt>{copy.slotTime}</dt>
                  <dd>
                    <ScheduleRange {...slot} timeZone={timeZone} />
                  </dd>
                </div>
                <div>
                  <dt>{copy.usableStageTime}</dt>
                  <dd>{stageDuration(usableStageMs / 1_000)}</dd>
                </div>
                {slot.reservationAvailability === "open" && (
                  <div>
                    <dt>{copy.closesAt}</dt>
                    <dd>
                      <ScheduleTime
                        value={slot.reservationClosesAt}
                        timeZone={timeZone}
                      />
                    </dd>
                  </div>
                )}
              </dl>
            </>
          )}
          <label className={`${scheduleStyles.field} ${styles.field}`}>
            <span>{copy.selectTrack}</span>
            <select
              className="service-input"
              name="track"
              required
              disabled={
                slot?.reservationAvailability !== "open" || !eligibleTracks.length
              }
              value={track?.publicId ?? ""}
              onChange={(event) => setTrackId(event.target.value)}
            >
              <option value="">{copy.chooseTrack}</option>
              {eligibleTracks.map((entry) => (
                <option
                  key={entry.publicId}
                  value={entry.publicId}
                  disabled={Boolean(slot && !fits(entry.durationSeconds))}
                >
                  {entry.title} · {stageDuration(entry.durationSeconds)}
                  {slot && !fits(entry.durationSeconds)
                    ? ` · ${copy.trackTooLong}`
                    : ""}
                </option>
              ))}
            </select>
          </label>
          {!eligibleTracks.length && (
            <div className={scheduleStyles.controls}>
              <p className={scheduleStyles.help}>{copy.noTracks}</p>
              <ServiceLink href="/tracks" tone="quiet">
                {copy.studio}
              </ServiceLink>
            </div>
          )}
          {slot?.reservationAvailability === "open" &&
            eligibleTracks.length > 0 &&
            !eligibleTracks.some(({ durationSeconds }) => fits(durationSeconds)) && (
              <p className={scheduleStyles.help}>{copy.noFittingTracks}</p>
            )}
          <div className={scheduleStyles.controls}>
            <ServiceButton type="submit" tone="primary" disabled={!valid || !canSubmit}>
              {replacing ? copy.confirmChange : copy.reserve}
            </ServiceButton>
            {replacing && (
              <ServiceButton tone="quiet" onClick={keep}>
                {copy.keep}
              </ServiceButton>
            )}
          </div>
        </fieldset>
      </form>
    </ServiceCard>
  );
}

function ReservationList({
  reservations,
  timeZone,
  busy,
  cancel,
  change,
  initialConfirmId,
}: {
  reservations: Reservation[];
  timeZone: string;
  busy: boolean;
  cancel: (id: string) => void;
  change: (id: string) => void;
  initialConfirmId?: string;
}) {
  const [confirmId, setConfirmId] = useState(initialConfirmId);
  return (
    <section
      aria-labelledby="your-reservations"
      className={`${styles.reservations} ${scheduleStyles.editions}`}
    >
      <h2 id="your-reservations">{copy.yourReservations}</h2>
      {!reservations.length && <ServiceNotice>{copy.noReservations}</ServiceNotice>}
      {reservations.map((reservation) => (
        <ServiceCard
          key={reservation.id}
          as="article"
          className={scheduleStyles.edition}
          id={`reservation-${reservation.id}`}
          data-reservation-id={reservation.id}
          data-booking-status={reservation.status}
        >
          <header className={scheduleStyles.editionHeader}>
            <h3 className={scheduleStyles.editionTitle}>{reservation.editionTitle}</h3>
            <ServiceStatus
              tone={
                reservation.status === "live"
                  ? "live"
                  : reservation.status === "confirmed"
                    ? "scheduled"
                    : "neutral"
              }
            >
              {copy.states[reservation.status]}
            </ServiceStatus>
          </header>
          <p>{reservation.trackTitle ?? copy.noTrackTitle}</p>
          <dl className={styles.details}>
            <div>
              <dt>{copy.slotTime}</dt>
              <dd>
                <ScheduleRange
                  startsAt={reservation.startsAt}
                  endsAt={reservation.slotEndsAt}
                  timeZone={timeZone}
                />
              </dd>
            </div>
            <div>
              <dt>{copy.playback}</dt>
              <dd>
                <ScheduleRange
                  startsAt={reservation.startsAt}
                  endsAt={reservation.endsAt}
                  timeZone={timeZone}
                />
              </dd>
            </div>
            {reservation.interruptedAt && (
              <div>
                <dt>{copy.interruptedAt}</dt>
                <dd>
                  <ScheduleTime value={reservation.interruptedAt} timeZone={timeZone} />
                </dd>
              </div>
            )}
          </dl>
          {reservation.replacementReservationId && (
            <a
              href={`#reservation-${reservation.replacementReservationId}`}
              className="service-button"
              data-tone="quiet"
            >
              {copy.replacement}
            </a>
          )}
          {reservation.status === "confirmed" && (
            <div className={`${scheduleStyles.controls} ${styles.actions}`}>
              <ServiceButton
                tone="quiet"
                disabled={busy}
                onClick={() => change(reservation.id)}
              >
                {copy.change}
              </ServiceButton>
              <ServiceButton
                aria-expanded={confirmId === reservation.id}
                aria-controls={`cancel-${reservation.id}`}
                tone="quiet"
                disabled={busy}
                onClick={() =>
                  setConfirmId(
                    confirmId === reservation.id ? undefined : reservation.id,
                  )
                }
              >
                {copy.cancel}
              </ServiceButton>
              <div
                id={`cancel-${reservation.id}`}
                className={styles.cancelPrompt}
                hidden={confirmId !== reservation.id}
              >
                <div className={scheduleStyles.controls}>
                  <p className={scheduleStyles.help}>{copy.cancelHelp}</p>
                  <ServiceButton disabled={busy} onClick={() => cancel(reservation.id)}>
                    {copy.confirmCancellation}
                  </ServiceButton>
                  <ServiceButton
                    tone="quiet"
                    disabled={busy}
                    onClick={() => setConfirmId(undefined)}
                  >
                    {copy.keep}
                  </ServiceButton>
                </div>
              </div>
            </div>
          )}
        </ServiceCard>
      ))}
    </section>
  );
}

export default function ReservationManager({
  profilePublicId,
  initialSlot,
  editions,
  owner,
  signInHref,
  initialReservationId,
  initialAction,
}: {
  profilePublicId: string;
  initialSlot?: string;
  editions: PublicShowcaseEdition[];
  owner: Owner;
  signInHref: string;
  initialReservationId?: string;
  initialAction?: "change" | "cancel";
}) {
  const router = useRouter();
  const timeZone = useSyncExternalStore(
    subscribeToTimeZone,
    () => Intl.DateTimeFormat().resolvedOptions().timeZone,
    () => "UTC",
  );
  const storageKey = `first-stage:pending-reservation:${profilePublicId}`;
  const [pending, setPending] = useState<Booking>();
  const [busy, setBusy] = useState(false);
  const [refreshing, startRefresh] = useTransition();
  const [feedback, setFeedback] = useState<Feedback>();
  const [replacementId, setReplacementId] = useState(
    initialAction === "change" ? initialReservationId : undefined,
  );
  const inFlight = useRef(false);
  const replacing = owner.reservations.find(
    ({ id, status }) => id === replacementId && status === "confirmed",
  );

  useEffect(() => {
    setPending(readBooking(storageKey));
  }, [storageKey]);

  function refresh() {
    startRefresh(() => router.refresh());
  }

  function setBooking(booking?: Booking) {
    setPending(booking);
    saveBooking(storageKey, booking);
  }

  async function send(command: Command) {
    if (inFlight.current) return;
    inFlight.current = true;
    setBusy(true);
    setFeedback(undefined);
    if (command.action !== "cancel") setBooking(command);

    try {
      const response = await fetch(actionUrl, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(command),
        signal: AbortSignal.timeout(15_000),
      });
      const result = await response.json();
      if (!response.ok) {
        if (response.status < 500 && ![401, 403, 429].includes(response.status)) {
          if (command.action !== "cancel") setBooking();
          refresh();
        }
        setFeedback(getFeedback(result.code, response.status));
        return;
      }
      if (command.action !== "cancel") setBooking();
      if (command.action === "move") setReplacementId(undefined);
      setFeedback({
        tone: "success",
        message:
          command.action === "cancel"
            ? copy.cancelled
            : result.replayed
              ? copy.restored
              : command.action === "move"
                ? copy.changed
                : copy.confirmed,
      });
      refresh();
    } catch {
      setFeedback({ tone: "error", message: copy.actionFailed });
    } finally {
      inFlight.current = false;
      setBusy(false);
    }
  }

  function reserve(slotId: string, trackPublicId: string) {
    const booking = { slotId, trackPublicId, requestId: crypto.randomUUID() };
    void send(
      replacing
        ? { ...booking, action: "move", reservationId: replacing.id }
        : { ...booking, action: "reserve" },
    );
  }

  const waiting = busy || refreshing;

  return (
    <div className={scheduleStyles.editions} aria-busy={waiting}>
      <div className={`${scheduleStyles.controls} ${styles.actions}`}>
        <ServiceButton tone="quiet" disabled={waiting} onClick={refresh}>
          {copy.refresh}
        </ServiceButton>
      </div>
      {feedback && (
        <ServiceNotice tone={feedback.tone}>
          <p>{feedback.message}</p>
          {feedback.signIn && (
            <ServiceLink href={signInHref}>{copy.signIn}</ServiceLink>
          )}
        </ServiceNotice>
      )}
      {pending && !busy && (
        <ServiceNotice>
          <p>{copy.retryHelp}</p>
          <ServiceButton disabled={waiting} onClick={() => void send(pending)}>
            {copy.retry}
          </ServiceButton>
        </ServiceNotice>
      )}
      <div className={scheduleStyles.manageLayout}>
        <ReservationForm
          key={replacing?.id ?? initialSlot}
          editions={editions}
          eligibleTracks={owner.eligibleTracks}
          initialSlot={replacing ? undefined : initialSlot}
          timeZone={timeZone}
          disabled={waiting}
          canSubmit={!pending}
          reserve={reserve}
          replacing={replacing}
          keep={() => setReplacementId(undefined)}
        />
        <ReservationList
          reservations={owner.reservations}
          timeZone={timeZone}
          busy={waiting || Boolean(pending)}
          cancel={(reservationId) => void send({ action: "cancel", reservationId })}
          change={setReplacementId}
          initialConfirmId={
            initialAction === "cancel" ? initialReservationId : undefined
          }
        />
      </div>
    </div>
  );
}
