"use client";
import Link from "next/link";
import { createClient } from "@supabase/supabase-js";
import { type FormEvent, useCallback, useEffect, useState } from "react";
import { defaultLocale } from "../../i18n/messages";
import { trackMessages } from "../../i18n/track-messages";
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

export default function TracksManager() {
  const [tracks, setTracks] = useState<Track[]>([]);
  const [loading, setLoading] = useState(true);
  const [uploadMode, setUploadMode] = useState<UploadMode | null>(null);
  const [pending, setPending] = useState<string | null>(null);
  const [notice, setNotice] = useState<{ error: boolean; text: string } | null>(null);
  const loadTracks = useCallback(async () => {
    const response = await fetch("/api/tracks", { cache: "no-store" });
    if (response.status === 401)
      return window.location.assign("/auth?returnTo=/tracks");
    if (!response.ok) throw new Error();
    const data = (await response.json()) as {
      tracks: Track[];
      uploadMode: UploadMode;
    };
    setTracks(data.tracks);
    setUploadMode(data.uploadMode);
    if (data.uploadMode === "unavailable") {
      setNotice({ error: true, text: copy.storageUnavailable });
    }
    setLoading(false);
  }, []);
  useEffect(() => {
    loadTracks().catch(() => {
      setNotice({ error: true, text: copy.loadFailed });
      setLoading(false);
    });
  }, [loadTracks]);
  async function upload(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const formElement = event.currentTarget;
    setPending("upload");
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
      formElement.reset();
      await loadTracks();
      setNotice({ error: false, text: copy.uploaded });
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
    setPending(track.publicId);
    setNotice(null);
    const form = new FormData(event.currentTarget);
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
    if (response.ok) {
      await loadTracks();
      setNotice({ error: false, text: copy.saved });
    } else
      setNotice({
        error: true,
        text: response.status === 409 ? copy.trackInShowcase : copy.saveFailed,
      });
    setPending(null);
  }
  async function queuePerformance(track: Track) {
    setPending(track.publicId);
    setNotice(null);
    try {
      const response = await fetch("/api/showcase/queue", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ trackPublicId: track.publicId }),
      });
      if (response.status === 409) throw new Error(copy.alreadyQueued);
      if (!response.ok) {
        const body = (await response.json().catch(() => null)) as {
          error?: string;
        } | null;
        throw new Error(body?.error ?? copy.queueFailed);
      }
      setNotice({ error: false, text: copy.queued });
      window.location.assign("/venue");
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
    setPending(track.publicId);
    setNotice(null);
    const response = await fetch(`/api/tracks/${track.publicId}`, { method: "DELETE" });
    if (response.ok) {
      setTracks((current) =>
        current.filter((item) => item.publicId !== track.publicId),
      );
      setNotice({ error: false, text: copy.deleted });
    } else
      setNotice({
        error: true,
        text: response.status === 409 ? copy.trackInShowcase : copy.deleteFailed,
      });
    setPending(null);
  }
  return (
    <section className={styles.workspace} aria-labelledby="track-manager-title">
      <form className={styles.uploadCard} onSubmit={upload}>
        <p className={styles.kicker}>{copy.newTrack}</p>
        <h2 id="track-manager-title">{copy.uploadTitle}</h2>
        <p className={styles.intro}>{copy.uploadIntro}</p>
        <Field id="track-title" label={copy.title}>
          <input id="track-title" name="title" required maxLength={120} />
        </Field>
        <Field id="track-description" label={copy.description}>
          <textarea id="track-description" name="description" maxLength={500} />
        </Field>
        <Field id="track-content-type" label={copy.contentType}>
          <ContentSelect id="track-content-type" />
        </Field>
        <Field id="track-file" label={copy.audioFile}>
          <input
            id="track-file"
            name="file"
            type="file"
            accept=".mp3,.wav,audio/mpeg,audio/wav"
            required
          />
          <p className={styles.hint}>{copy.fileHint}</p>
        </Field>
        <Check name="rightsConfirmed" label={copy.rights} required />
        <button
          className={styles.primary}
          type="submit"
          disabled={
            pending !== null || uploadMode === null || uploadMode === "unavailable"
          }
        >
          {pending === "upload" ? copy.validating : copy.upload}
        </button>
      </form>
      <div className={styles.library}>
        <div className={styles.libraryHeading}>
          <div>
            <p className={styles.kicker}>{copy.library}</p>
            <h2>{copy.yourTracks}</h2>
          </div>
          <span>{tracks.length}</span>
        </div>
        {notice && (
          <p
            className={styles.notice}
            data-error={notice.error}
            role={notice.error ? "alert" : "status"}
          >
            {notice.text}
          </p>
        )}
        {loading ? (
          <p className={styles.empty}>{copy.loading}</p>
        ) : tracks.length === 0 ? (
          <p className={styles.empty}>{copy.empty}</p>
        ) : (
          <div className={styles.trackList}>
            {tracks.map((track) => (
              <form
                className={styles.trackCard}
                key={track.publicId}
                onSubmit={(event) => update(event, track)}
              >
                <div className={styles.trackStatus}>
                  <span data-active={track.active}>
                    {track.active ? copy.active : copy.inactive}
                  </span>
                  <small>
                    {track.filename} · {Math.round(track.durationSeconds)}s ·{" "}
                    {(track.fileSize / 1024 / 1024).toFixed(1)}MB
                  </small>
                </div>
                <div className={styles.preview}>
                  <span>{copy.preview}</span>
                  <audio
                    controls
                    preload="metadata"
                    src={`/api/tracks/${track.publicId}/audio`}
                  >
                    <track kind="captions" />
                  </audio>
                </div>
                <Field id={`title-${track.publicId}`} label={copy.title}>
                  <input
                    id={`title-${track.publicId}`}
                    name="title"
                    defaultValue={track.title}
                    required
                    maxLength={120}
                  />
                </Field>
                <Field id={`description-${track.publicId}`} label={copy.description}>
                  <textarea
                    id={`description-${track.publicId}`}
                    name="description"
                    defaultValue={track.description ?? ""}
                    maxLength={500}
                  />
                </Field>
                <Field id={`type-${track.publicId}`} label={copy.contentType}>
                  <ContentSelect
                    id={`type-${track.publicId}`}
                    value={track.contentType}
                  />
                </Field>
                <div className={styles.toggles}>
                  <Check
                    name="rightsConfirmed"
                    label={copy.rightsShort}
                    checked={track.rightsConfirmed}
                  />
                  <Check name="active" label={copy.makeActive} checked={track.active} />
                </div>
                <div className={styles.actions}>
                  <button
                    className={styles.primary}
                    type="button"
                    disabled={
                      pending !== null || !track.active || !track.rightsConfirmed
                    }
                    onClick={() => queuePerformance(track)}
                  >
                    {pending === track.publicId ? copy.queueing : copy.queue}
                  </button>
                  <button
                    className={styles.secondary}
                    type="submit"
                    disabled={pending !== null}
                  >
                    {pending === track.publicId ? copy.saving : copy.save}
                  </button>
                  <button
                    className={styles.danger}
                    type="button"
                    disabled={pending !== null}
                    onClick={() => remove(track)}
                  >
                    {copy.delete}
                  </button>
                </div>
              </form>
            ))}
          </div>
        )}
        <p>
          <Link href="/venue">{copy.openVenue}</Link>
        </p>
      </div>
    </section>
  );
}
function Field({
  id,
  label,
  children,
}: {
  id: string;
  label: string;
  children: React.ReactNode;
}) {
  return (
    <div className={styles.field}>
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
    <select id={id} name="contentType" defaultValue={value}>
      <option value="human">Human-made</option>
      <option value="ai_assisted">AI-assisted</option>
      <option value="ai_generated">AI-generated</option>
    </select>
  );
}
