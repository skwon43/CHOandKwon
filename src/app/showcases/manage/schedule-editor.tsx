"use client";

import { type FormEvent, type ReactNode, useId, useRef, useState } from "react";
import { defaultLocale } from "../../../i18n/messages";
import { showcaseScheduleMessages } from "../../../i18n/showcase-schedule-messages";
import type { ManagedShowcaseEdition } from "../../../showcase/editions";
import type { ShowcaseScheduleCommand } from "../../../showcase/schedule-input";
import {
  ServiceButton,
  ServiceCard,
  ServiceNotice,
  ServiceStatus,
} from "../../service-ui";
import styles from "../schedule.module.css";
import { EditionDetails } from "../schedule-view";

const copy = showcaseScheduleMessages[defaultLocale];
const actionUrl = "/api/showcase/operator";
const receiptKeyPrefix = "first-stage:showcase-command:";
type CommandBody<T = ShowcaseScheduleCommand> = T extends ShowcaseScheduleCommand
  ? Omit<T, "requestId">
  : never;
type SubmitCommand = (input: CommandBody) => Promise<boolean>;
type ScheduleFeedback = { scope: string; tone: "error" | "success"; message: string };

function requestError(code: unknown) {
  return typeof code === "string" && Object.hasOwn(copy.errors, code)
    ? copy.errors[code as keyof typeof copy.errors]
    : copy.actionFailed;
}

function fieldValue(data: FormData, name: string) {
  return String(data.get(name) ?? "").trim();
}

function hex(bytes: Uint8Array) {
  return Array.from(bytes, (byte) => byte.toString(16).padStart(2, "0")).join("");
}

function newRequestId() {
  if (typeof crypto.randomUUID === "function") return crypto.randomUUID();
  const bytes = crypto.getRandomValues(new Uint8Array(16));
  bytes[6] = (bytes[6] & 0x0f) | 0x40;
  bytes[8] = (bytes[8] & 0x3f) | 0x80;
  const id = hex(bytes);
  return [
    id.slice(0, 8),
    id.slice(8, 12),
    id.slice(12, 16),
    id.slice(16, 20),
    id.slice(20),
  ].join("-");
}

async function commandReceiptKey(signature: string) {
  try {
    const hash = await crypto.subtle.digest(
      "SHA-256",
      new TextEncoder().encode(signature),
    );
    return `${receiptKeyPrefix}${hex(new Uint8Array(hash))}`;
  } catch {
    return undefined;
  }
}

function readReceipt(key: string | undefined) {
  if (!key) return undefined;
  try {
    const value = sessionStorage.getItem(key);
    return value && /^[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12}$/i.test(value)
      ? value
      : undefined;
  } catch {
    return undefined;
  }
}

function saveReceipt(key: string | undefined, requestId?: string) {
  if (!key) return;
  try {
    if (requestId) sessionStorage.setItem(key, requestId);
    else sessionStorage.removeItem(key);
  } catch {
    // The in-memory attempt still covers retries within this page.
  }
}

function TimeField({
  name,
  label,
  required = true,
}: {
  name: string;
  label: string;
  required?: boolean;
}) {
  return (
    <label className={styles.field}>
      <span>{label}</span>
      <input
        autoComplete="off"
        className="service-input"
        maxLength={35}
        name={name}
        placeholder="2027-01-08T19:00:00Z"
        required={required}
      />
    </label>
  );
}

function CreateEditionForm({
  busy,
  send,
  feedback,
}: {
  busy: boolean;
  send: SubmitCommand;
  feedback: ReactNode;
}) {
  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = event.currentTarget;
    const data = new FormData(form);
    const description = fieldValue(data, "description");
    if (
      await send({
        action: "create-edition",
        title: fieldValue(data, "title"),
        ...(description && { description }),
        timeZone: fieldValue(data, "timeZone"),
        startsAt: fieldValue(data, "startsAt"),
        endsAt: fieldValue(data, "endsAt"),
      })
    )
      form.reset();
  }

  return (
    <ServiceCard>
      <form aria-labelledby="create-showcase-edition" onSubmit={submit}>
        <fieldset className={styles.form} disabled={busy}>
          <h2 id="create-showcase-edition">{copy.createEdition}</h2>
          <label className={styles.field}>
            <span>{copy.editionTitle}</span>
            <input className="service-input" name="title" maxLength={120} required />
          </label>
          <label className={styles.field}>
            <span>{copy.description}</span>
            <textarea
              className="service-input"
              name="description"
              rows={3}
              maxLength={2000}
            />
          </label>
          <label className={styles.field}>
            <span>{copy.timeZone}</span>
            <input
              className="service-input"
              name="timeZone"
              maxLength={80}
              defaultValue="UTC"
              placeholder="America/New_York"
              required
            />
          </label>
          <p className={styles.help}>{copy.timeHelp}</p>
          <TimeField name="startsAt" label={copy.startsAt} />
          <TimeField name="endsAt" label={copy.endsAt} />
          <ServiceButton type="submit" tone="primary">
            {copy.createDraft}
          </ServiceButton>
          {feedback}
        </fieldset>
      </form>
    </ServiceCard>
  );
}

function AddSlotForm({
  editionId,
  busy,
  send,
}: {
  editionId: string;
  busy: boolean;
  send: SubmitCommand;
}) {
  const titleId = useId();

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = event.currentTarget;
    const data = new FormData(form);
    const endsAt = fieldValue(data, "endsAt");
    if (
      await send({
        action: "add-slot",
        editionId,
        startsAt: fieldValue(data, "startsAt"),
        ...(endsAt && { endsAt }),
        turnoverSeconds: Number(fieldValue(data, "turnoverSeconds")),
        bookable: data.has("bookable"),
      })
    )
      form.reset();
  }

  return (
    <form aria-labelledby={titleId} className={styles.slotForm} onSubmit={submit}>
      <fieldset className={styles.form} disabled={busy}>
        <h3 id={titleId}>{copy.addSlot}</h3>
        <p className={styles.help}>{copy.slotTimeHelp}</p>
        <TimeField name="startsAt" label={copy.slotStartsAt} />
        <TimeField name="endsAt" label={copy.slotEndsAt} required={false} />
        <label className={styles.field}>
          <span>{copy.turnoverSeconds}</span>
          <input
            className="service-input"
            name="turnoverSeconds"
            type="number"
            min={0}
            max={300}
            defaultValue={0}
          />
        </label>
        <label className={styles.checkField}>
          <input name="bookable" type="checkbox" defaultChecked />
          {copy.bookable}
        </label>
        <ServiceButton type="submit">{copy.addSlotButton}</ServiceButton>
      </fieldset>
    </form>
  );
}

export default function ScheduleEditor({
  initialEditions,
  observedAt,
}: {
  initialEditions: ManagedShowcaseEdition[];
  observedAt: number;
}) {
  const [editions, setEditions] = useState(initialEditions);
  const [readAt, setReadAt] = useState(observedAt);
  const [busy, setBusy] = useState(false);
  const [feedback, setFeedback] = useState<ScheduleFeedback>();
  const active = useRef(false);
  const attempts = useRef(new Map<string, string>());

  async function send(input: CommandBody) {
    if (active.current) return false;
    active.current = true;
    const signature = JSON.stringify(input);
    const scope = input.action === "create-edition" ? "create" : input.editionId;
    try {
      setBusy(true);
      setFeedback(undefined);
      const receiptKey = await commandReceiptKey(signature);
      const requestId =
        attempts.current.get(signature) ?? readReceipt(receiptKey) ?? newRequestId();
      attempts.current.set(signature, requestId);
      saveReceipt(receiptKey, requestId);
      const response = await fetch(actionUrl, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ ...input, requestId }),
      });
      if (!response.ok) {
        const result = await response.json().catch(() => null);
        if (response.status < 500 && ![401, 403, 429].includes(response.status)) {
          attempts.current.delete(signature);
          saveReceipt(receiptKey);
        }
        setFeedback({ scope, tone: "error", message: requestError(result?.code) });
        return false;
      }
      const updated = await fetch(actionUrl, { cache: "no-store" });
      if (!updated.ok) {
        const result = await updated.json().catch(() => null);
        setFeedback({ scope, tone: "error", message: requestError(result?.code) });
        return false;
      }
      const { editions: nextEditions }: { editions: ManagedShowcaseEdition[] } =
        await updated.json();
      setEditions(nextEditions);
      setReadAt(Date.now());
      setFeedback({ scope, tone: "success", message: copy.operationSaved });
      attempts.current.delete(signature);
      saveReceipt(receiptKey);
      return true;
    } catch {
      // A retry with the same fields reuses the receipt key if the response was lost.
      setFeedback({ scope, tone: "error", message: copy.actionFailed });
      return false;
    } finally {
      active.current = false;
      setBusy(false);
    }
  }

  function feedbackFor(scope: string) {
    return feedback?.scope === scope ? (
      <ServiceNotice tone={feedback.tone}>{feedback.message}</ServiceNotice>
    ) : null;
  }

  return (
    <div className={styles.manageLayout} aria-busy={busy}>
      <CreateEditionForm busy={busy} send={send} feedback={feedbackFor("create")} />
      <section aria-labelledby="managed-showcase-editions" className={styles.editions}>
        <h2 id="managed-showcase-editions">{copy.editions}</h2>
        {editions.length === 0 && <ServiceNotice>{copy.noEditions}</ServiceNotice>}
        {editions.map((edition) => (
          <ServiceCard
            as="article"
            aria-label={edition.title}
            className={styles.edition}
            key={edition.id}
          >
            <header className={styles.editionHeader}>
              <h3 className={styles.editionTitle}>{edition.title}</h3>
              <ServiceStatus
                tone={edition.status === "published" ? "scheduled" : "neutral"}
              >
                {copy[edition.status]}
              </ServiceStatus>
            </header>
            <EditionDetails edition={edition} showBookability />
            {edition.status === "draft" ? (
              <>
                <AddSlotForm editionId={edition.id} busy={busy} send={send} />
                <div className={styles.controls}>
                  <ServiceButton
                    tone="primary"
                    disabled={busy}
                    onClick={() =>
                      void send({ action: "publish-edition", editionId: edition.id })
                    }
                  >
                    {copy.publish}
                  </ServiceButton>
                </div>
              </>
            ) : edition.status === "published" &&
              Date.parse(edition.startsAt) > readAt ? (
              <div className={styles.controls}>
                <ServiceButton
                  tone="quiet"
                  disabled={busy}
                  onClick={() =>
                    void send({ action: "withdraw-edition", editionId: edition.id })
                  }
                >
                  {copy.withdraw}
                </ServiceButton>
              </div>
            ) : null}
            {feedbackFor(edition.id)}
          </ServiceCard>
        ))}
      </section>
    </div>
  );
}
