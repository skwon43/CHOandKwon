"use client";

import { useRouter } from "next/navigation";
import { type FormEvent, useEffect, useRef, useState } from "react";
import { defaultLocale } from "../../../i18n/messages";
import { showcaseControlMessages } from "../../../i18n/showcase-control-messages";
import {
  contentOperationReasons,
  stageOperationReasons,
} from "../../../showcase/operation-contract";
import type { getShowcaseControlPanel } from "../../../showcase/operations";
import type { ShowcaseControlRequest } from "../../api/showcase/operations/route";
import {
  ServiceButton,
  ServiceCard,
  ServiceNotice,
  ServiceStatus,
} from "../../service-ui";
import styles from "../schedule.module.css";
import { ScheduleRange, ScheduleTime } from "../schedule-view";
import panelStyles from "./operations.module.css";

const copy = showcaseControlMessages[defaultLocale];
const apiUrl = "/api/showcase/operations";
const timeZone = "UTC";

type Panel = NonNullable<Awaited<ReturnType<typeof getShowcaseControlPanel>>>;
type Performance = Panel["performances"][number];
type Edition = Panel["editions"][number];
type Track = Panel["tracks"][number];
type Reason = ShowcaseControlRequest["reason"];
type Review =
  | { action: "cancel-performance" | "interrupt-performance"; performance: Performance }
  | { action: "cancel-edition"; edition: Edition }
  | { action: "block-content"; track: Track };
type Feedback = { tone: "success" | "error"; message: string };

function stateLabel(state: string) {
  return Object.hasOwn(copy.transitionStates, state)
    ? copy.transitionStates[state as keyof typeof copy.transitionStates]
    : state;
}

function targetOf(review: Review) {
  if ("performance" in review) return review.performance;
  return "edition" in review ? review.edition : review.track;
}

function PerformanceDetails({ performance }: { performance: Performance }) {
  return (
    <div className={panelStyles.itemDetails}>
      <strong>{performance.title ?? copy.untitled}</strong>
      <ScheduleRange {...performance} timeZone={timeZone} />
      <div className={styles.controls}>
        <ServiceStatus tone={performance.status === "live" ? "live" : "scheduled"}>
          {copy[performance.status]}
        </ServiceStatus>
        {!performance.editionId && <ServiceStatus>{copy.openStage}</ServiceStatus>}
      </div>
    </div>
  );
}

function PerformanceSection({
  performances,
  heading,
  empty,
  disabled,
  onReview,
}: {
  performances: Performance[];
  heading: string;
  empty: string;
  disabled: boolean;
  onReview: (review: Review) => void;
}) {
  return (
    <section className={styles.editions} aria-label={heading}>
      <h3>{heading}</h3>
      {performances.length ? (
        <ul className={panelStyles.list}>
          {performances.map((performance) => {
            const action =
              performance.status === "live"
                ? "interrupt-performance"
                : "cancel-performance";
            return (
              <li
                key={performance.id}
                data-operation-target={performance.id}
                className={styles.slotRow}
              >
                <PerformanceDetails performance={performance} />
                <ServiceButton
                  disabled={disabled}
                  onClick={() => onReview({ action, performance })}
                >
                  {copy.actions[action]}
                </ServiceButton>
              </li>
            );
          })}
        </ul>
      ) : (
        <ServiceNotice>{empty}</ServiceNotice>
      )}
    </section>
  );
}

function ImpactedPerformances({ performances }: { performances: Performance[] }) {
  return (
    <div className={panelStyles.itemDetails}>
      <h4>{copy.impactedPerformances}</h4>
      {performances.length ? (
        <ul className={panelStyles.list}>
          {performances.map((performance) => (
            <li key={performance.id} className={styles.slotRow}>
              <PerformanceDetails performance={performance} />
            </li>
          ))}
        </ul>
      ) : (
        <p className={styles.help}>{copy.noImpacts}</p>
      )}
    </div>
  );
}

function Confirmation({
  review,
  disabled,
  onConfirm,
  onBack,
}: {
  review: Review;
  disabled: boolean;
  onConfirm: (command: ShowcaseControlRequest) => void;
  onBack: () => void;
}) {
  const heading = useRef<HTMLHeadingElement>(null);
  const [selected, setSelected] = useState<Reason | "">("");
  const [interrupt, setInterrupt] = useState(false);
  const target = targetOf(review);
  const reasons =
    review.action === "block-content" ? contentOperationReasons : stageOperationReasons;
  const live =
    "edition" in review
      ? review.edition.performances.find(({ status }) => status === "live")
      : undefined;

  useEffect(() => heading.current?.focus(), []);

  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (disabled || !selected) return;
    const requestId = crypto.randomUUID();
    if ("track" in review) {
      const reason = contentOperationReasons.find((reason) => reason === selected);
      if (reason)
        onConfirm({
          reason,
          requestId,
          action: review.action,
          trackPublicId: review.track.id,
        });
      return;
    }
    const reason = stageOperationReasons.find((reason) => reason === selected);
    if (!reason) return;
    if ("performance" in review) {
      onConfirm({
        reason,
        requestId,
        action: review.action,
        performanceId: review.performance.id,
      });
      return;
    }
    onConfirm({
      reason,
      requestId,
      action: review.action,
      editionId: review.edition.id,
      liveAction: live && interrupt ? "interrupt-live" : "leave-live",
      livePerformanceId: live?.id ?? null,
    });
  }

  return (
    <ServiceCard
      className={panelStyles.confirmation}
      aria-labelledby="showcase-review-title"
    >
      <h3 id="showcase-review-title" ref={heading} tabIndex={-1}>
        {copy.review}
      </h3>
      <strong>
        {copy.actions[review.action]} · {target.title ?? copy.untitled}
      </strong>
      <form aria-label={copy.confirm} className={styles.form} onSubmit={submit}>
        {"performance" in review ? (
          <>
            <PerformanceDetails performance={review.performance} />
            <p className={styles.help}>
              {review.action === "interrupt-performance"
                ? copy.stopNow
                : copy.stagedCancel}
            </p>
          </>
        ) : (
          <>
            <p className={styles.help}>
              {"track" in review ? copy.blockHelp : copy.editionCancel}
            </p>
            {"edition" in review && (
              <div className={panelStyles.itemDetails}>
                <h4>
                  {copy.impactedSlots} ({review.edition.slots.length})
                </h4>
                <ul className={panelStyles.list}>
                  {review.edition.slots.map((slot) => (
                    <li key={slot.id}>
                      <ScheduleRange {...slot} timeZone={timeZone} />
                    </li>
                  ))}
                </ul>
              </div>
            )}
            <ImpactedPerformances
              performances={
                "track" in review
                  ? review.track.performances
                  : review.edition.performances
              }
            />
            {live && (
              <div className={panelStyles.itemDetails}>
                <label className={styles.checkField}>
                  <input
                    type="checkbox"
                    checked={interrupt}
                    disabled={disabled}
                    onChange={(event) => setInterrupt(event.target.checked)}
                  />
                  {copy.alsoInterrupt}
                </label>
                <p className={styles.help}>{copy.keepLive}</p>
              </div>
            )}
          </>
        )}
        <label className={styles.field}>
          <span>{copy.reason}</span>
          <select
            name="reason"
            className="service-input"
            required
            value={selected}
            disabled={disabled}
            onChange={(event) => setSelected(event.target.value as Reason | "")}
          >
            <option value="">{copy.chooseReason}</option>
            {reasons.map((reason) => (
              <option key={reason} value={reason}>
                {copy.reasons[reason]}
              </option>
            ))}
          </select>
        </label>
        <div className={styles.controls}>
          <ServiceButton type="submit" tone="primary" disabled={!selected || disabled}>
            {copy.confirm}
          </ServiceButton>
          <ServiceButton tone="quiet" disabled={disabled} onClick={onBack}>
            {copy.back}
          </ServiceButton>
        </div>
      </form>
    </ServiceCard>
  );
}

export default function OperationsPanel({ initial }: { initial: Panel }) {
  const router = useRouter();
  const [panel, setPanel] = useState(initial);
  const [review, setReview] = useState<Review>();
  const [feedback, setFeedback] = useState<Feedback>();
  const [pending, setPending] = useState<ShowcaseControlRequest>();
  const [trackInput, setTrackInput] = useState("");
  const [selectedTrackId, setSelectedTrackId] = useState("");
  const [busy, setBusy] = useState(false);
  const inFlight = useRef(false);

  async function reload(trackId: string) {
    const query = trackId ? `?${new URLSearchParams({ trackId })}` : "";
    const response = await fetch(`${apiUrl}${query}`, {
      cache: "no-store",
      signal: AbortSignal.timeout(15_000),
    });
    if (response.status === 401 || response.status === 403) router.refresh();
    if (!response.ok)
      throw new Error(response.status === 403 ? copy.forbidden : copy.failed);
    setPanel((await response.json()) as Panel);
    setSelectedTrackId(trackId);
  }

  async function refresh(trackId = selectedTrackId) {
    if (inFlight.current || pending) return;
    inFlight.current = true;
    setBusy(true);
    setReview(undefined);
    setFeedback(undefined);
    try {
      await reload(trackId);
    } catch (error) {
      setFeedback({
        tone: "error",
        message: error instanceof Error ? error.message : copy.failed,
      });
    } finally {
      inFlight.current = false;
      setBusy(false);
    }
  }

  async function execute(command: ShowcaseControlRequest) {
    if (inFlight.current) return;
    inFlight.current = true;
    setBusy(true);
    setFeedback(undefined);
    setPending(command);
    try {
      const response = await fetch(apiUrl, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(command),
        signal: AbortSignal.timeout(15_000),
      });
      const result = (await response.json()) as { replayed?: boolean };
      if (response.status >= 500) throw new Error(copy.failed);
      setPending(undefined);
      setReview(undefined);
      if (response.ok) {
        setFeedback({
          tone: "success",
          message: result.replayed ? copy.replayed : copy.done,
        });
      } else {
        setFeedback({
          tone: "error",
          message:
            response.status === 403 || response.status === 401
              ? copy.forbidden
              : copy.stale,
        });
      }
      router.refresh();
      await reload(selectedTrackId).catch(() => undefined);
    } catch {
      setReview(undefined);
      setFeedback({ tone: "error", message: copy.failed });
    } finally {
      inFlight.current = false;
      setBusy(false);
    }
  }

  function findTrack(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    void refresh(trackInput.trim());
  }

  const disabled = busy || Boolean(pending);
  const editions = panel.editions.filter(({ status }) => status !== "cancelled");
  return (
    <section
      className={styles.editions}
      aria-labelledby="showcase-operations"
      aria-busy={busy}
    >
      <header className={styles.editionHeader}>
        <h2 id="showcase-operations">{copy.title}</h2>
        <ServiceButton tone="quiet" disabled={disabled} onClick={() => void refresh()}>
          {copy.refresh}
        </ServiceButton>
      </header>
      {feedback && (
        <ServiceNotice tone={feedback.tone}>{feedback.message}</ServiceNotice>
      )}
      {pending && !busy && (
        <ServiceNotice>
          <p>{copy.retryHelp}</p>
          <ServiceButton onClick={() => void execute(pending)}>
            {copy.retry}
          </ServiceButton>
        </ServiceNotice>
      )}
      {review && (
        <Confirmation
          key={`${review.action}:${targetOf(review).id}`}
          review={review}
          disabled={disabled}
          onConfirm={(command) => void execute(command)}
          onBack={() => setReview(undefined)}
        />
      )}
      {panel.permissions.stage && (
        <>
          <div className={styles.manageLayout}>
            <PerformanceSection
              heading={copy.current}
              empty={copy.emptyCurrent}
              performances={panel.performances.filter(
                ({ status }) => status === "live",
              )}
              disabled={disabled}
              onReview={setReview}
            />
            <PerformanceSection
              heading={copy.upcoming}
              empty={copy.emptyUpcoming}
              performances={panel.performances.filter(
                ({ status }) => status === "scheduled",
              )}
              disabled={disabled}
              onReview={setReview}
            />
          </div>
          <section aria-label={copy.editions} className={styles.editions}>
            <h3>{copy.editions}</h3>
            {editions.length ? (
              <ul className={panelStyles.list}>
                {editions.map((edition) => (
                  <li
                    key={edition.id}
                    data-operation-target={edition.id}
                    className={styles.slotRow}
                  >
                    <div className={panelStyles.itemDetails}>
                      <strong>{edition.title}</strong>
                      <ScheduleRange {...edition} timeZone={timeZone} />
                      <ServiceStatus>{stateLabel(edition.status)}</ServiceStatus>
                    </div>
                    <ServiceButton
                      disabled={disabled}
                      onClick={() => setReview({ action: "cancel-edition", edition })}
                    >
                      {copy.actions["cancel-edition"]}
                    </ServiceButton>
                  </li>
                ))}
              </ul>
            ) : (
              <ServiceNotice>{copy.emptyEditions}</ServiceNotice>
            )}
          </section>
        </>
      )}
      {panel.permissions.content && (
        <section aria-label={copy.content} className={styles.editions}>
          <h3>{copy.content}</h3>
          <form className={panelStyles.trackSearch} onSubmit={findTrack}>
            <label className={styles.field}>
              <span>{copy.trackId}</span>
              <input
                className="service-input"
                name="trackId"
                value={trackInput}
                onChange={(event) => setTrackInput(event.target.value)}
                maxLength={36}
                pattern="[0-9a-fA-F]{8}(-[0-9a-fA-F]{4}){3}-[0-9a-fA-F]{12}"
                required
                disabled={disabled}
              />
            </label>
            <div className={styles.controls}>
              <ServiceButton type="submit" disabled={disabled}>
                {copy.find}
              </ServiceButton>
              {selectedTrackId && (
                <ServiceButton
                  tone="quiet"
                  disabled={disabled}
                  onClick={() => {
                    setTrackInput("");
                    void refresh("");
                  }}
                >
                  {copy.clear}
                </ServiceButton>
              )}
            </div>
          </form>
          {panel.tracks.length ? (
            <ul className={panelStyles.list}>
              {panel.tracks.map((track) => (
                <li
                  key={track.id}
                  data-operation-target={track.id}
                  className={styles.slotRow}
                >
                  <div className={panelStyles.itemDetails}>
                    <strong>{track.title}</strong>
                    <ServiceStatus>{copy.trackStates[track.state]}</ServiceStatus>
                    <code>{track.id}</code>
                  </div>
                  <ServiceButton
                    disabled={disabled || track.state === "blocked"}
                    onClick={() => setReview({ action: "block-content", track })}
                  >
                    {copy.actions["block-content"]}
                  </ServiceButton>
                </li>
              ))}
            </ul>
          ) : (
            <ServiceNotice>{copy.emptyTracks}</ServiceNotice>
          )}
        </section>
      )}
      <section aria-label={copy.audit} className={styles.editions}>
        <h3>{copy.audit}</h3>
        {panel.audit.length ? (
          <ul className={panelStyles.list}>
            {panel.audit.map((entry) => (
              <li
                key={entry.id}
                data-operation-audit={entry.id}
                className={panelStyles.auditEntry}
              >
                <details>
                  <summary>
                    {copy.actions[entry.action]} · {copy.reasons[entry.reason]} ·{" "}
                    <ScheduleTime value={entry.at} timeZone={timeZone} />
                  </summary>
                  <code>{entry.targetId}</code>
                  <ul>
                    {entry.transitions.map((transition) => (
                      <li key={`${transition.entity}:${transition.id}`}>
                        {copy.entities[transition.entity]} ·{" "}
                        {stateLabel(transition.from)} → {stateLabel(transition.to)} ·{" "}
                        <code>{transition.id}</code>
                      </li>
                    ))}
                  </ul>
                </details>
              </li>
            ))}
          </ul>
        ) : (
          <ServiceNotice>{copy.emptyAudit}</ServiceNotice>
        )}
      </section>
    </section>
  );
}
