"use client";

import { type FormEvent, useId, useRef, useState } from "react";
import { defaultLocale } from "../../../i18n/messages";
import { worldModerationMessages } from "../../../i18n/world-moderation-messages";
import {
  type WorldOperatorReport,
  type WorldReportQueue,
  type WorldReportStatus,
  worldReportStatuses,
} from "../../../venue/world-moderation-contract";
import {
  ServiceButton,
  ServiceCard,
  ServiceNotice,
  ServiceStatus,
} from "../../service-ui";
import styles from "../schedule.module.css";
import reportStyles from "./venue-reports.module.css";

const copy = worldModerationMessages[defaultLocale];
const api = "/api/showcase/venue-reports";
const date = new Intl.DateTimeFormat(defaultLocale, {
  year: "numeric",
  month: "short",
  day: "numeric",
  hour: "numeric",
  minute: "numeric",
  timeZone: "UTC",
  timeZoneName: "short",
});

function ReportTime({ value }: { value: number }) {
  return <time dateTime={new Date(value).toISOString()}>{date.format(value)}</time>;
}

function ReportCard({
  report,
  busy,
  onTransition,
}: {
  report: WorldOperatorReport;
  busy: boolean;
  onTransition: (report: WorldOperatorReport, note: string) => void;
}) {
  function confirm(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const note = new FormData(event.currentTarget).get("review-note");
    if (!busy && typeof note === "string") onTransition(report, note.trim());
  }

  return (
    <ServiceCard as="article" className={styles.edition} data-testid="venue-report">
      <header className={styles.editionHeader}>
        <div>
          <h3>{report.displayName ?? copy.unavailableProfile}</h3>
          <code className={reportStyles.target}>{report.targetId}</code>
        </div>
        <ServiceStatus>{copy.reasons[report.reason]}</ServiceStatus>
      </header>
      <p className={styles.help}>
        {copy.submitted} <ReportTime value={report.createdAt} />
      </p>
      {report.details && <p className={reportStyles.text}>{report.details}</p>}
      {report.evidence && (
        <figure className={reportStyles.evidence}>
          <figcaption>
            {copy.evidence[report.evidence.kind]}{" "}
            <ReportTime value={report.evidence.sentAt} />
          </figcaption>
          <blockquote className={reportStyles.text}>{report.evidence.text}</blockquote>
        </figure>
      )}
      <details className={reportStyles.history}>
        <summary>{copy.timeline}</summary>
        <ol>
          {report.events.map((event) => (
            <li key={event.status}>
              <span>{copy.statuses[event.status]} </span>
              <ReportTime value={event.createdAt} />
              {event.note && <p className={reportStyles.text}>{event.note}</p>}
            </li>
          ))}
        </ol>
      </details>
      {report.status !== "resolved" && (
        <form className={styles.form} onSubmit={confirm}>
          <label className={styles.field}>
            <span>{copy.note}</span>
            <textarea name="review-note" maxLength={500} rows={2} disabled={busy} />
          </label>
          <ServiceButton type="submit" disabled={busy}>
            {report.status === "received" ? copy.review : copy.resolve}
          </ServiceButton>
        </form>
      )}
    </ServiceCard>
  );
}

export default function VenueReportsPanel({ initial }: { initial: WorldReportQueue }) {
  const heading = useId();
  const [selected, setSelected] = useState<WorldReportStatus>("received");
  const [queue, setQueue] = useState(initial);
  const [busy, setBusy] = useState(false);
  const [feedback, setFeedback] = useState<{ error: boolean; text: string }>();
  const pending = useRef(false);

  async function run(action: () => Promise<void>) {
    if (pending.current) return;
    pending.current = true;
    setBusy(true);
    setFeedback(undefined);
    try {
      await action();
    } catch {
      setFeedback({ error: true, text: copy.unavailable });
    } finally {
      pending.current = false;
      setBusy(false);
    }
  }

  function load(status: WorldReportStatus, before?: number) {
    void run(async () => {
      const params = new URLSearchParams({ status });
      if (before !== undefined) params.set("before", String(before));
      const response = await fetch(`${api}?${params}`, { cache: "no-store" });
      if (!response.ok) throw new Error("Could not load reports");
      const next = (await response.json()) as WorldReportQueue;
      setQueue((current) =>
        before === undefined
          ? next
          : {
              reports: [...current.reports, ...next.reports],
              nextCursor: next.nextCursor,
            },
      );
      setSelected(status);
    });
  }

  function transition(report: WorldOperatorReport, note: string) {
    void run(async () => {
      const response = await fetch(api, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          reportId: report.id,
          action: report.status === "received" ? "review" : "resolve",
          note,
        }),
      });
      if (response.status === 409) {
        setFeedback({ error: true, text: copy.conflict });
        return;
      }
      if (!response.ok) throw new Error("Could not review report");
      setQueue((current) => ({
        ...current,
        reports: current.reports.filter(({ id }) => id !== report.id),
      }));
      setFeedback({ error: false, text: copy.updated });
    });
  }

  return (
    <section
      aria-labelledby={heading}
      aria-busy={busy}
      className={styles.editions}
      data-testid="venue-report-queue"
    >
      <div className={styles.editionHeader}>
        <h2 id={heading}>{copy.title}</h2>
        <ServiceButton onClick={() => load(selected)} disabled={busy}>
          {copy.refresh}
        </ServiceButton>
      </div>
      <fieldset className={styles.controls}>
        <legend className="sr-only">{copy.queueLabel}</legend>
        {worldReportStatuses.map((status) => (
          <ServiceButton
            key={status}
            tone={status === selected ? "primary" : "quiet"}
            aria-pressed={status === selected}
            disabled={busy || status === selected}
            onClick={() => load(status)}
          >
            {copy.statuses[status]}
          </ServiceButton>
        ))}
      </fieldset>
      {feedback && (
        <ServiceNotice tone={feedback.error ? "error" : "success"}>
          {feedback.text}
        </ServiceNotice>
      )}
      {queue.reports.length > 0 ? (
        <ul className={styles.editions}>
          {queue.reports.map((report) => (
            <li key={report.id}>
              <ReportCard report={report} busy={busy} onTransition={transition} />
            </li>
          ))}
        </ul>
      ) : (
        <ServiceNotice>{copy.empty}</ServiceNotice>
      )}
      {queue.nextCursor !== null && (
        <div>
          <ServiceButton
            disabled={busy}
            onClick={() => load(selected, queue.nextCursor ?? undefined)}
          >
            {copy.loadMore}
          </ServiceButton>
        </div>
      )}
    </section>
  );
}
