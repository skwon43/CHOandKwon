"use client";
import { createClient } from "@supabase/supabase-js";
import { useRouter } from "next/navigation";
import { type FormEvent, useCallback, useEffect, useRef, useState } from "react";
import { defaultLocale } from "../../i18n/messages";
import { showcaseControlMessages } from "../../i18n/showcase-control-messages";
import { trackMessages } from "../../i18n/track-messages";
import { useProgress } from "./studio-guide";
import MediaEditor, { ownerArtworkUrl } from "../media-editor";
import { OwnerPreview } from "../playback/owner-preview";
import { usePlaybackAccess } from "../playback/showcase-player";
import {
  ServiceArtwork,
  ServiceButton,
  ServiceCard,
  ServiceLink,
  ServiceNotice,
  ServiceStatus,
} from "../service-ui";
import styles from "./tracks.module.css";

type ContentType = "human" | "ai_assisted" | "ai_generated";
type Track = {
  publicId: string;
  title: string;
  description: string | null;
  filename: string;
  fileSize: number;
  contentType: ContentType;
  durationSeconds: number;
  rightsConfirmed: boolean;
  active: boolean;
  updatedAt: string;
  rightsWithdrawnAt: string | null;
  rightsBlockedAt: string | null;
};
type UploadMode = "server" | "direct" | "unavailable";
type SignedUpload = {
  intentId: string;
  bucket: string;
  path: string;
  token: string;
  supabaseUrl: string;
  publishableKey: string;
  contentType: "audio/mpeg" | "audio/wav";
};
const copy = trackMessages[defaultLocale];
const controlCopy = showcaseControlMessages[defaultLocale];
const duration = new Intl.NumberFormat(defaultLocale, {
  style: "unit",
  unit: "second",
  maximumFractionDigits: 1,
});
const fileSize = new Intl.NumberFormat(defaultLocale, {
  style: "unit",
  unit: "megabyte",
  maximumFractionDigits: 1,
});

type PendingAction =
  | { action: "upload" }
  | { action: "save" | "queue" | "delete" | "withdraw"; publicId: string };

export default function TracksManager() {
  const router = useRouter();
  const { resetForAuth } = usePlaybackAccess();
  const mark = useProgress();
  const [tracks, setTracks] = useState<Track[] | null>(null);
  const [loading, setLoading] = useState(true);
  const [uploadMode, setUploadMode] = useState<UploadMode | null>(null);
  const [pending, setPending] = useState<PendingAction | null>(null);
  const [notice, setNotice] = useState<{
    error: boolean;
    text: string;
    trackHref?: string;
  } | null>(null);
  const queueRequests = useRef(new Map<string, string>());
  const withdrawalRequests = useRef(new Map<string, string>());
  const loadTracks = useCallback(async () => {
    const response = await fetch("/api/tracks", { cache: "no-store" });
    if (response.status === 401) {
      resetForAuth();
      return window.location.assign("/auth?returnTo=/tracks");
    }
    if (!response.ok) throw new Error();
    const data = (await response.json()) as {
      tracks: Track[];
      uploadMode: UploadMode;
    };
    setTracks(data.tracks);
    mark(
      "track",
      data.tracks.some(
        (t) =>
          t.active && t.rightsConfirmed && !t.rightsBlockedAt && !t.rightsWithdrawnAt,
      ),
    );
    setUploadMode(data.uploadMode);
    if (data.uploadMode === "unavailable") {
      setNotice({ error: true, text: copy.storageUnavailable });
    }
    setLoading(false);
  }, [mark, resetForAuth]);
  useEffect(() => {
    loadTracks().catch(() => {
      setNotice({ error: true, text: copy.loadFailed });
      setLoading(false);
    });
  }, [loadTracks]);
  async function upload(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const formElement = event.currentTarget;
    setPending({ action: "upload" });
    setNotice(null);
    const form = new FormData(formElement);
    form.set("rightsConfirmed", String(form.get("rightsConfirmed") === "on"));
    try {
      let response: Response;
      if (uploadMode === "direct") {
        const file = form.get("file");
        if (!(file instanceof File)) throw new Error(copy.uploadFailed);
        const lowerName = file.name.toLowerCase();
        const mimeType =
          file.type || (lowerName.endsWith(".mp3") ? "audio/mpeg" : "audio/wav");
        const intentResponse = await fetch("/api/tracks/upload-intent", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            title: form.get("title"),
            description: form.get("description"),
            contentType: form.get("contentType"),
            rightsConfirmed: form.get("rightsConfirmed") === "true",
            filename: file.name,
            fileSize: file.size,
            mimeType,
          }),
        });
        const intentBody = (await intentResponse.json().catch(() => null)) as
          | (SignedUpload & { error?: string })
          | null;
        if (!intentResponse.ok || !intentBody) {
          throw new Error(intentBody?.error ?? copy.uploadFailed);
        }
        const supabase = createClient(
          intentBody.supabaseUrl,
          intentBody.publishableKey,
          { auth: { persistSession: false, autoRefreshToken: false } },
        );
        const uploaded = await supabase.storage
          .from(intentBody.bucket)
          .uploadToSignedUrl(intentBody.path, intentBody.token, file, {
            contentType: intentBody.contentType,
          });
        if (uploaded.error) throw new Error(uploaded.error.message);
        response = await fetch("/api/tracks/upload-finalize", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ intentId: intentBody.intentId }),
        });
      } else if (uploadMode === "server") {
        response = await fetch("/api/tracks", { method: "POST", body: form });
      } else {
        throw new Error(copy.storageUnavailable);
      }

      if (!response.ok) {
        const body = (await response.json().catch(() => null)) as {
          error?: string;
        } | null;
        throw new Error(body?.error ?? copy.uploadFailed);
      }
      const uploaded = (await response.json()) as { publicId: string };
      formElement.reset();
      await loadTracks();
      setNotice({
        error: false,
        text: copy.uploaded,
        trackHref: `#track-name-${encodeURIComponent(uploaded.publicId)}`,
      });
    } catch (error) {
      setNotice({
        error: true,
        text: error instanceof Error ? error.message : copy.uploadFailed,
      });
    } finally {
      setPending(null);
    }
  }
  async function update(event: FormEvent<HTMLFormElement>, track: Track) {
    event.preventDefault();
    setPending({ action: "save", publicId: track.publicId });
    setNotice(null);
    const form = new FormData(event.currentTarget);
    try {
      const response = await fetch(`/api/tracks/${track.publicId}`, {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          title: form.get("title"),
          description: form.get("description"),
          contentType: form.get("contentType"),
          rightsConfirmed: form.get("rightsConfirmed") === "on",
          active: form.get("active") === "on",
        }),
      });
      if (!response.ok) {
        setNotice({
          error: true,
          text: response.status === 409 ? copy.trackInShowcase : copy.saveFailed,
        });
        return;
      }
      await loadTracks();
      setNotice({ error: false, text: copy.saved });
    } catch {
      setNotice({ error: true, text: copy.saveFailed });
    } finally {
      setPending(null);
    }
  }
  async function queuePerformance(track: Track) {
    setPending({ action: "queue", publicId: track.publicId });
    setNotice(null);
    try {
      const storageKey = `kc:open-stage-request:${track.publicId}`;
      let requestId = queueRequests.current.get(track.publicId);
      try {
        requestId ??= sessionStorage.getItem(storageKey) ?? undefined;
      } catch {
        // The in-page request survives when tab storage is unavailable.
      }
      requestId ??= crypto.randomUUID();
      queueRequests.current.set(track.publicId, requestId);
      try {
        sessionStorage.setItem(storageKey, requestId);
      } catch {
        // The in-page request survives when tab storage is unavailable.
      }
      const response = await fetch("/api/showcase/queue", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ trackPublicId: track.publicId, requestId }),
      });
      if (response.status < 500 && response.status !== 408) {
        queueRequests.current.delete(track.publicId);
        try {
          sessionStorage.removeItem(storageKey);
        } catch {
          // A subsequent in-page request can still obtain a new key.
        }
      }
      if (!response.ok) {
        const body = (await response.json().catch(() => null)) as {
          code?: string;
          error?: string;
          protectedUntil?: string;
        } | null;
        if (response.status === 409) {
          if (body?.code === "protected-slot" && body.protectedUntil) {
            const until = new Date(body.protectedUntil);
            const date = Number.isFinite(until.getTime())
              ? new Intl.DateTimeFormat(defaultLocale, {
                  year: "numeric",
                  month: "short",
                  day: "numeric",
                  hour: "numeric",
                  minute: "2-digit",
                  timeZoneName: "short",
                }).format(until)
              : null;
            throw new Error(
              date
                ? `${copy.protectedSlot} ${copy.protectedUntil} ${date}.`
                : copy.protectedSlot,
            );
          }
          if (body?.code === "idempotency-conflict") throw new Error(copy.queueFailed);
          throw new Error(copy.alreadyQueued);
        }
        throw new Error(body?.error ?? copy.queueFailed);
      }
      setNotice({ error: false, text: copy.queued });
      router.push("/venue");
    } catch (error) {
      setNotice({
        error: true,
        text: error instanceof Error ? error.message : copy.queueFailed,
      });
    } finally {
      setPending(null);
    }
  }
  async function remove(track: Track) {
    if (!window.confirm(copy.deleteConfirm)) return;
    setPending({ action: "delete", publicId: track.publicId });
    setNotice(null);
    try {
      const response = await fetch(`/api/tracks/${track.publicId}`, {
        method: "DELETE",
      });
      if (!response.ok) {
        setNotice({
          error: true,
          text: response.status === 409 ? copy.trackInShowcase : copy.deleteFailed,
        });
        return;
      }
      setTracks(
        (current) =>
          current?.filter((item) => item.publicId !== track.publicId) ?? null,
      );
      setNotice({ error: false, text: copy.deleted });
    } catch {
      setNotice({ error: true, text: copy.deleteFailed });
    } finally {
      setPending(null);
    }
  }

  async function withdrawRights(track: Track) {
    if (pending !== null) return;
    setPending({ action: "withdraw", publicId: track.publicId });
    setNotice(null);
    const key = `kc:rights-withdrawal:${track.publicId}`;
    let requestId = withdrawalRequests.current.get(track.publicId);
    try {
      requestId ??= sessionStorage.getItem(key) ?? undefined;
    } catch {}
    requestId ??= crypto.randomUUID();
    withdrawalRequests.current.set(track.publicId, requestId);
    try {
      try {
        sessionStorage.setItem(key, requestId);
      } catch {}
      const response = await fetch(`/api/tracks/${track.publicId}/rights-withdrawal`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ requestId }),
        signal: AbortSignal.timeout(15_000),
      });
      if (!response.ok) throw new Error();
      await loadTracks();
      withdrawalRequests.current.delete(track.publicId);
      try {
        sessionStorage.removeItem(key);
      } catch {}
      setNotice({ error: false, text: controlCopy.withdrawalDone });
    } catch {
      setNotice({ error: true, text: controlCopy.failed });
    } finally {
      setPending(null);
    }
  }

  return (
    <div className={styles.workspace}>
      <section className={styles.music} aria-labelledby="studio-music">
        <h2 id="studio-music">{copy.yourTracks}</h2>
        {notice && !notice.trackHref && (
          <ServiceNotice tone={notice.error ? "error" : "success"}>
            {notice.text}
          </ServiceNotice>
        )}
        <ServiceCard
          className={styles.uploadCard}
          id="upload-audio"
          tabIndex={-1}
          aria-labelledby="upload-audio-heading"
        >
          <div className={styles.formHeading}>
            <h3 id="upload-audio-heading">{copy.uploadTitle}</h3>
            <p>{copy.uploadIntro}</p>
          </div>
          <form className={styles.uploadForm} onSubmit={upload}>
            <div className={styles.uploadFields}>
              <Field id="track-title" label={copy.title}>
                <input
                  id="track-title"
                  className="service-input"
                  name="title"
                  required
                  maxLength={120}
                />
              </Field>
              <Field id="track-content-type" label={copy.contentType}>
                <ContentSelect id="track-content-type" />
              </Field>
              <Field id="track-description" label={copy.description} wide>
                <textarea
                  id="track-description"
                  className="service-input"
                  name="description"
                  maxLength={500}
                />
              </Field>
              <Field id="track-file" label={copy.audioFile} wide>
                <input
                  id="track-file"
                  className={styles.fileInput}
                  name="file"
                  type="file"
                  accept=".mp3,.wav,audio/mpeg,audio/wav"
                  aria-describedby="track-file-hint"
                  required
                />
                <p className={styles.hint} id="track-file-hint">
                  {copy.fileHint}
                </p>
              </Field>
            </div>
            <Check name="rightsConfirmed" label={copy.rights} required />
            <ServiceButton
              className={styles.uploadButton}
              tone="primary"
              type="submit"
              disabled={
                pending !== null || uploadMode === null || uploadMode === "unavailable"
              }
            >
              {pending?.action === "upload" ? copy.validating : copy.upload}
            </ServiceButton>
            {notice?.trackHref && (
              <ServiceNotice tone="success" className={styles.uploadResult}>
                <span>{notice.text}</span>{" "}
                <a href={notice.trackHref}>{copy.goToUploadedTrack}</a>
              </ServiceNotice>
            )}
          </form>
        </ServiceCard>
        <div id="studio-tracks" tabIndex={-1} className={styles.trackTarget}>
          {loading ? (
            <ServiceNotice tone="loading">{copy.loading}</ServiceNotice>
          ) : tracks?.length ? (
            <ul className={styles.trackList}>
              {tracks.map((track) => (
                <li key={track.publicId}>
                  <TrackEditor
                    track={track}
                    pending={pending}
                    onSave={(event) => update(event, track)}
                    onQueue={() => queuePerformance(track)}
                    onDelete={() => remove(track)}
                    onWithdraw={() => withdrawRights(track)}
                  />
                </li>
              ))}
            </ul>
          ) : tracks ? (
            <ServiceNotice>{copy.empty}</ServiceNotice>
          ) : null}
        </div>
      </section>
      <aside className={styles.stage} aria-labelledby="studio-stage">
        <h2 id="studio-stage">{copy.stageTitle}</h2>
        <ServiceCard className={styles.stageCard} as="div">
          <p>{copy.stageIntro}</p>
          <ServiceLink href="/venue">{copy.openVenue}</ServiceLink>
        </ServiceCard>
      </aside>
    </div>
  );
}

function TrackEditor({
  track,
  pending,
  onSave,
  onQueue,
  onDelete,
  onWithdraw,
}: {
  track: Track;
  pending: PendingAction | null;
  onSave: (event: FormEvent<HTMLFormElement>) => void;
  onQueue: () => void;
  onDelete: () => void;
  onWithdraw: () => void;
}) {
  const [coverStored, setCoverStored] = useState<boolean | null>(null);
  const [coverRevision, setCoverRevision] = useState(0);
  const [confirmWithdrawal, setConfirmWithdrawal] = useState(false);
  const rightsState = track.rightsBlockedAt
    ? "blocked"
    : track.rightsWithdrawnAt
      ? "withdrawn"
      : undefined;
  const trackPending =
    pending && "publicId" in pending && pending.publicId === track.publicId
      ? pending.action
      : null;
  const headingId = `track-name-${track.publicId}`;
  return (
    <ServiceCard as="article" className={styles.trackCard} aria-labelledby={headingId}>
      <div className={styles.trackHeading}>
        <ServiceArtwork
          name={track.title}
          kind="track"
          className={styles.artwork}
          src={ownerArtworkUrl("track-cover", track.publicId, coverRevision)}
          loading="lazy"
          onImageStatus={setCoverStored}
        />
        <div className={styles.trackIdentity}>
          <h3 id={headingId} tabIndex={-1}>
            {track.title}
          </h3>
          <p>
            {track.filename} · {duration.format(track.durationSeconds)} ·{" "}
            {fileSize.format(track.fileSize / 1_000_000)}
          </p>
        </div>
        <ServiceStatus tone={track.active && !rightsState ? "scheduled" : "neutral"}>
          {rightsState
            ? controlCopy.trackStates[rightsState]
            : track.active
              ? copy.active
              : copy.inactive}
        </ServiceStatus>
      </div>
      <form className={styles.editForm} onSubmit={onSave}>
        {!rightsState && (
          <div className={styles.preview}>
            <OwnerPreview publicId={track.publicId} />
          </div>
        )}
        <div className={styles.editFields}>
          <Field id={`title-${track.publicId}`} label={copy.title}>
            <input
              id={`title-${track.publicId}`}
              className="service-input"
              name="title"
              defaultValue={track.title}
              required
              maxLength={120}
            />
          </Field>
          <Field id={`type-${track.publicId}`} label={copy.contentType}>
            <ContentSelect id={`type-${track.publicId}`} value={track.contentType} />
          </Field>
          <Field id={`description-${track.publicId}`} label={copy.description} wide>
            <textarea
              id={`description-${track.publicId}`}
              className="service-input"
              name="description"
              defaultValue={track.description ?? ""}
              maxLength={500}
            />
          </Field>
        </div>
        {!rightsState && (
          <div className={styles.toggles}>
            <Check
              name="rightsConfirmed"
              label={copy.rightsShort}
              checked={track.rightsConfirmed}
            />
            <Check name="active" label={copy.makeActive} checked={track.active} />
          </div>
        )}
        <div className={styles.actions}>
          <ServiceButton tone="primary" type="submit" disabled={pending !== null}>
            {trackPending === "save" ? copy.saving : copy.save}
          </ServiceButton>
          {!rightsState && (
            <ServiceButton
              disabled={pending !== null || !track.active || !track.rightsConfirmed}
              onClick={onQueue}
            >
              {trackPending === "queue" ? copy.queueing : copy.queue}
            </ServiceButton>
          )}
          <ServiceButton
            className={styles.deleteButton}
            tone="quiet"
            disabled={pending !== null}
            onClick={onDelete}
          >
            {copy.delete}
          </ServiceButton>
        </div>
      </form>
      {!rightsState && (
        <div className={styles.actions}>
          <ServiceButton
            disabled={pending !== null}
            tone="quiet"
            aria-expanded={confirmWithdrawal}
            aria-controls={`withdraw-${track.publicId}`}
            onClick={() => setConfirmWithdrawal(!confirmWithdrawal)}
          >
            {controlCopy.withdraw}
          </ServiceButton>
          <div id={`withdraw-${track.publicId}`} hidden={!confirmWithdrawal}>
            <p className={styles.hint}>{controlCopy.withdrawalImpact}</p>
            <div className={styles.actions}>
              <ServiceButton disabled={pending !== null} onClick={onWithdraw}>
                {controlCopy.confirmWithdrawal}
              </ServiceButton>
              <ServiceButton
                disabled={pending !== null}
                tone="quiet"
                onClick={() => setConfirmWithdrawal(false)}
              >
                {controlCopy.back}
              </ServiceButton>
            </div>
          </div>
        </div>
      )}
      <MediaEditor
        kind="track-cover"
        publicId={track.publicId}
        name={track.title}
        trackCover={{
          stored: coverStored,
          onChange: (present) => {
            setCoverStored(present);
            setCoverRevision((revision) => revision + 1);
          },
        }}
      />
    </ServiceCard>
  );
}

function Field({
  id,
  label,
  children,
  wide = false,
}: {
  id: string;
  label: string;
  children: React.ReactNode;
  wide?: boolean;
}) {
  return (
    <div className={wide ? `service-field ${styles.wideField}` : "service-field"}>
      <label htmlFor={id}>{label}</label>
      {children}
    </div>
  );
}
function Check({
  name,
  label,
  required = false,
  checked,
}: {
  name: string;
  label: string;
  required?: boolean;
  checked?: boolean;
}) {
  return (
    <label className={styles.check}>
      <input name={name} type="checkbox" required={required} defaultChecked={checked} />
      <span>{label}</span>
    </label>
  );
}
function ContentSelect({ id, value = "human" }: { id: string; value?: ContentType }) {
  return (
    <select id={id} className="service-input" name="contentType" defaultValue={value}>
      <option value="human">{copy.humanMade}</option>
      <option value="ai_assisted">{copy.aiAssisted}</option>
      <option value="ai_generated">{copy.aiGenerated}</option>
    </select>
  );
}
