"use client";

import Image from "next/image";
import { type FormEvent, useEffect, useId, useRef, useState } from "react";
import { mediaMessages } from "../i18n/media-messages";
import { defaultLocale } from "../i18n/messages";
import {
  type ArtworkCrop,
  type ArtworkKind,
  artworkSpecs,
  MAX_ARTWORK_BYTES,
  MAX_ARTWORK_PIXELS,
} from "../media/artwork";
import {
  cropForPreview,
  type PreviewContentType,
  readPreviewHeader,
} from "../media/editor-preview";
import styles from "./media-editor.module.css";
import {
  ServiceArtwork,
  ServiceButton,
  ServiceCard,
  ServiceNotice,
} from "./service-ui";

const copy = mediaMessages[defaultLocale];

type Preview = {
  file: File;
  contentType: PreviewContentType;
  url: string;
  width: number;
  height: number;
};
type DirectIntent = {
  mode: "direct";
  intentId: string;
  bucket: string;
  path: string;
  token: string;
  supabaseUrl: string;
  publishableKey: string;
  contentType: PreviewContentType;
};

const initialPosition = { zoom: 100, horizontal: 50, vertical: 50 };
const dimensions = (url: string) =>
  new Promise<{ width: number; height: number }>((resolve, reject) => {
    const probe = new window.Image();
    probe.decoding = "async";
    probe.onload = () =>
      resolve({ width: probe.naturalWidth, height: probe.naturalHeight });
    probe.onerror = () => reject(new Error(copy.invalidImage));
    probe.src = url;
  });

function mediaPath(kind: ArtworkKind, publicId: string) {
  return `/api/media/${kind}/${encodeURIComponent(publicId)}`;
}

export function ownerArtworkUrl(kind: ArtworkKind, publicId: string, revision = 0) {
  return `${mediaPath(kind, publicId)}/owner${revision ? `?v=${revision}` : ""}`;
}

function saveError(status: number) {
  if (status === 413) return copy.maximum;
  if (status === 400 || status === 415 || status === 422) return copy.invalidImage;
  return copy.unableToSave;
}

function postJSON(path: string, data: object) {
  return fetch(path, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(data),
  });
}

async function uploadArtwork(path: string, image: Preview, crop: ArtworkCrop) {
  const response = await postJSON(`${path}/upload-intent`, {
    contentType: image.contentType,
    byteSize: image.file.size,
    rightsConfirmed: true,
  });
  if (!response.ok) throw new Error(saveError(response.status));

  const intent = (await response.json()) as DirectIntent | { mode: "server" };
  if (intent.mode === "server") {
    const form = new FormData();
    form.append(
      "file",
      new Blob([image.file], { type: image.contentType }),
      image.file.name,
    );
    form.append("crop", JSON.stringify(crop));
    form.append("rightsConfirmed", "true");
    return fetch(path, { method: "PUT", body: form });
  }

  const { createClient } = await import("@supabase/supabase-js");
  const client = createClient(intent.supabaseUrl, intent.publishableKey, {
    auth: { persistSession: false, autoRefreshToken: false },
  });
  const { error } = await client.storage
    .from(intent.bucket)
    .uploadToSignedUrl(intent.path, intent.token, image.file, {
      contentType: intent.contentType,
    });
  if (error) throw new Error(copy.unableToSave);

  return postJSON(`${path}/upload-finalize`, {
    intentId: intent.intentId,
    crop,
    rightsConfirmed: true,
  });
}

export default function MediaEditor({
  kind,
  publicId,
  name,
  trackCover,
}: {
  kind: ArtworkKind;
  publicId: string;
  name: string;
  trackCover?: { stored: boolean | null; onChange: (stored: boolean) => void };
}) {
  const id = useId();
  const spec = artworkSpecs[kind];
  const title = copy.titles[kind];
  const path = mediaPath(kind, publicId);
  const [preview, setPreview] = useState<Preview | null>(null);
  const [position, setPosition] = useState(initialPosition);
  const [reading, setReading] = useState(false);
  const [rights, setRights] = useState(false);
  const [pending, setPending] = useState<"save" | "remove" | null>(null);
  const [notice, setNotice] = useState<{ message: string; error?: boolean } | null>(
    null,
  );
  const [revision, setRevision] = useState(0);
  const [stored, setStored] = useState<boolean | null>(null);
  const fileInput = useRef<HTMLInputElement>(null);
  const previewUrl = useRef<string | null>(null);
  const selection = useRef(0);
  const currentStored = trackCover ? trackCover.stored : stored;
  const crop = preview ? cropForPreview(preview, kind, position) : null;

  useEffect(
    () => () => {
      selection.current++;
      if (previewUrl.current) URL.revokeObjectURL(previewUrl.current);
    },
    [],
  );

  function clearPreview() {
    setPreview(null);
    setRights(false);
    if (previewUrl.current) URL.revokeObjectURL(previewUrl.current);
    previewUrl.current = null;
  }

  async function choose(file: File | undefined) {
    const version = ++selection.current;
    clearPreview();
    setNotice(null);
    setReading(Boolean(file));
    if (!file) return;

    let url: string | undefined;
    try {
      if (file.size > MAX_ARTWORK_BYTES) throw new Error(copy.maximum);
      const header = readPreviewHeader(await file.arrayBuffer());
      if (version !== selection.current) return;
      if (!header?.width || !header.height) throw new Error(copy.invalidImage);
      if (header.width * header.height > MAX_ARTWORK_PIXELS)
        throw new Error(copy.maximum);

      url = URL.createObjectURL(new Blob([file], { type: header.contentType }));
      const { width, height } = await dimensions(url);
      if (version !== selection.current) return;
      // The browser uses the displayed orientation, including JPEG EXIF rotation.
      if (
        width < spec.ratioWidth ||
        height < spec.ratioHeight ||
        width * height !== header.width * header.height
      ) {
        throw new Error(copy.invalidImage);
      }
      previewUrl.current = url;
      setPosition(initialPosition);
      setPreview({ file, contentType: header.contentType, url, width, height });
      url = undefined;
    } catch (error) {
      if (version !== selection.current) return;
      if (fileInput.current) fileInput.current.value = "";
      setNotice({
        message:
          error instanceof Error && error.message === copy.maximum
            ? copy.maximum
            : copy.invalidImage,
        error: true,
      });
    } finally {
      if (url) URL.revokeObjectURL(url);
      if (version === selection.current) setReading(false);
    }
  }

  function refresh(present: boolean, message: string) {
    clearPreview();
    if (fileInput.current) fileInput.current.value = "";
    setStored(present);
    setRevision((current) => current + 1);
    trackCover?.onChange(present);
    setNotice({ message });
  }

  async function save(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!preview || !crop || !rights || pending) return;
    setPending("save");
    setNotice(null);
    try {
      const response = await uploadArtwork(path, preview, crop);
      if (!response.ok) {
        setNotice({ message: saveError(response.status), error: true });
        return;
      }
      refresh(true, copy.saved);
    } catch (error) {
      const message =
        error instanceof Error &&
        [copy.maximum, copy.invalidImage].includes(error.message)
          ? error.message
          : copy.unableToSave;
      setNotice({ message, error: true });
    } finally {
      setPending(null);
    }
  }

  async function remove() {
    if (pending || reading || !currentStored) return;
    setPending("remove");
    setNotice(null);
    try {
      const response = await fetch(path, { method: "DELETE" });
      if (!response.ok) throw new Error();
      refresh(false, copy.removed);
    } catch {
      setNotice({ message: copy.unableToRemove, error: true });
    } finally {
      setPending(null);
    }
  }

  const form = (
    <form aria-label={title} className={styles.editor} onSubmit={save}>
      {!trackCover && <h3>{title}</h3>}
      <div
        className={styles.current}
        data-banner={kind === "artist-banner" || undefined}
      >
        {!trackCover && (
          <ServiceArtwork
            name={name}
            kind={kind === "artist-banner" ? "banner" : "artist"}
            src={ownerArtworkUrl(kind, publicId, revision)}
            loading="lazy"
            onImageStatus={setStored}
            className={styles.currentArtwork}
          />
        )}
        <div>
          {currentStored !== null && (
            <p>{currentStored ? copy.current : copy.fallback}</p>
          )}
          <p className={styles.hint}>{copy.dimensions(spec.width, spec.height)}</p>
        </div>
      </div>
      <div className="service-field">
        <label htmlFor={`${id}-file`}>{copy.select}</label>
        <input
          id={`${id}-file`}
          ref={fileInput}
          type="file"
          accept="image/jpeg,image/png,image/webp,.jpg,.jpeg,.png,.webp"
          aria-describedby={`${id}-formats`}
          className={styles.fileInput}
          onChange={(event) => void choose(event.currentTarget.files?.[0])}
          disabled={Boolean(pending)}
        />
        <p className={styles.hint} id={`${id}-formats`}>
          {copy.formats}
        </p>
      </div>
      {reading && <ServiceNotice tone="loading">{copy.reading}</ServiceNotice>}
      {preview && crop && (
        <>
          <figure className={styles.figure}>
            <figcaption>{copy.crop}</figcaption>
            <div
              className={styles.cropFrame}
              data-banner={kind === "artist-banner" || undefined}
              style={{ aspectRatio: `${spec.ratioWidth} / ${spec.ratioHeight}` }}
            >
              <Image
                src={preview.url}
                alt=""
                width={preview.width}
                height={preview.height}
                unoptimized
                className={styles.cropImage}
                style={{
                  width: `${(preview.width * 100) / crop.width}%`,
                  height: `${(preview.height * 100) / crop.height}%`,
                  left: `${(-crop.x * 100) / crop.width}%`,
                  top: `${(-crop.y * 100) / crop.height}%`,
                }}
              />
            </div>
          </figure>
          <div className={styles.cropControls}>
            <label>
              {copy.zoom}
              <input
                type="range"
                min="100"
                max="300"
                value={position.zoom}
                onChange={(event) =>
                  setPosition({ ...position, zoom: event.currentTarget.valueAsNumber })
                }
                disabled={Boolean(pending)}
              />
            </label>
            <label>
              {copy.horizontal}
              <input
                type="range"
                min="0"
                max="100"
                value={position.horizontal}
                onChange={(event) =>
                  setPosition({
                    ...position,
                    horizontal: event.currentTarget.valueAsNumber,
                  })
                }
                disabled={Boolean(pending) || preview.width === crop.width}
              />
            </label>
            <label>
              {copy.vertical}
              <input
                type="range"
                min="0"
                max="100"
                value={position.vertical}
                onChange={(event) =>
                  setPosition({
                    ...position,
                    vertical: event.currentTarget.valueAsNumber,
                  })
                }
                disabled={Boolean(pending) || preview.height === crop.height}
              />
            </label>
          </div>
          <label className={styles.rights}>
            <input
              type="checkbox"
              required
              checked={rights}
              onChange={(event) => setRights(event.currentTarget.checked)}
              disabled={Boolean(pending)}
            />
            {copy.rights}
          </label>
        </>
      )}
      {notice && (
        <ServiceNotice tone={notice.error ? "error" : "success"}>
          {notice.message}
        </ServiceNotice>
      )}
      <div className={styles.actions}>
        <ServiceButton
          tone="primary"
          type="submit"
          disabled={!preview || !rights || Boolean(pending)}
        >
          {pending === "save" ? copy.saving : copy.save}
        </ServiceButton>
        {currentStored && (
          <ServiceButton
            tone="quiet"
            onClick={() => void remove()}
            disabled={reading || Boolean(pending)}
          >
            {pending === "remove" ? copy.removing : copy.remove}
          </ServiceButton>
        )}
      </div>
    </form>
  );

  return trackCover ? (
    <details className={styles.details}>
      <summary>{title}</summary>
      {form}
    </details>
  ) : (
    <ServiceCard as="div">{form}</ServiceCard>
  );
}
