"use client";

import { type FormEvent, useEffect, useState } from "react";
import { authClient } from "../../auth/client";
import { authMessages } from "../../i18n/auth-messages";
import { mediaMessages } from "../../i18n/media-messages";
import { defaultLocale } from "../../i18n/messages";
import styles from "../auth/auth.module.css";
import MediaEditor from "../media-editor";
import mediaStyles from "../media-editor.module.css";
import { usePlaybackAccess } from "../playback/showcase-player";
import { ServiceLink } from "../service-ui";

const copy = authMessages[defaultLocale];

type Profile = {
  email: string;
  publicId: string;
  displayName: string;
  artistName: string | null;
  bio: string | null;
  location: string | null;
  timeZone: string;
  preferredLocale: "en" | "ja" | "ko";
};

export default function ProfileManager() {
  const { resetForAuth } = usePlaybackAccess();
  const [profile, setProfile] = useState<Profile | null>(null);
  const [pending, setPending] = useState(false);
  const [message, setMessage] = useState("");
  const [error, setError] = useState(false);

  useEffect(() => {
    fetch("/api/profile", { cache: "no-store" })
      .then((response) => {
        if (!response.ok) throw new Error();
        return response.json() as Promise<Profile>;
      })
      .then(setProfile)
      .catch(() => {
        resetForAuth();
        window.location.assign("/auth");
      });
  }, [resetForAuth]);

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setPending(true);
    setMessage("");
    setError(false);
    const values = new FormData(event.currentTarget);
    const response = await fetch("/api/profile", {
      method: "PUT",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        displayName: String(values.get("displayName")),
        artistName: String(values.get("artistName") ?? ""),
        bio: String(values.get("bio") ?? ""),
        location: String(values.get("location") ?? ""),
        timeZone: String(values.get("timeZone")),
        preferredLocale: String(values.get("preferredLocale")),
      }),
    });
    if (response.ok) {
      setProfile((await response.json()) as Profile);
      setMessage(copy.saved);
    } else {
      setMessage(copy.profileFailed);
      setError(true);
    }
    setPending(false);
  }

  async function signOut() {
    resetForAuth();
    await authClient.signOut();
    window.location.assign("/");
  }

  if (!profile) return <p role="status">{copy.loading}</p>;

  return (
    <>
      <div className={styles.profileTop}>
        <div>
          <p>{profile.email}</p>
          <p className={styles.identity}>Public ID: {profile.publicId}</p>
        </div>
        <div className={styles.profileActions}>
          <ServiceLink href="/tracks#upload-audio" tone="primary">
            {copy.uploadTrack}
          </ServiceLink>
          <button className={styles.secondary} type="button" onClick={signOut}>
            {copy.signOut}
          </button>
        </div>
      </div>
      <form className={`${styles.card} ${styles.form}`} onSubmit={submit}>
        <div className={styles.fields}>
          <label className={styles.field}>
            <span>{copy.displayName}</span>
            <input
              name="displayName"
              minLength={2}
              maxLength={50}
              defaultValue={profile.displayName}
              required
            />
          </label>
          <label className={styles.field}>
            <span>{copy.artistName}</span>
            <input
              name="artistName"
              maxLength={80}
              defaultValue={profile.artistName ?? ""}
            />
          </label>
          <label className={styles.field}>
            <span>{copy.location}</span>
            <input
              name="location"
              maxLength={80}
              defaultValue={profile.location ?? ""}
            />
          </label>
          <label className={styles.field}>
            <span>{copy.timeZone}</span>
            <input
              name="timeZone"
              maxLength={64}
              defaultValue={profile.timeZone}
              required
            />
          </label>
          <label className={styles.field}>
            <span>{copy.language}</span>
            <select name="preferredLocale" defaultValue={profile.preferredLocale}>
              <option value="en">English</option>
              <option value="ja">日本語</option>
              <option value="ko">한국어</option>
            </select>
          </label>
          <label className={styles.wideField}>
            <span>{copy.bio}</span>
            <textarea name="bio" maxLength={280} defaultValue={profile.bio ?? ""} />
          </label>
        </div>
        <p className={styles.hint}>{copy.duplicatePolicy}</p>
        {message && (
          <p className={styles.message} data-error={error} role="status">
            {message}
          </p>
        )}
        <button className={styles.submit} type="submit" disabled={pending}>
          {pending ? copy.saving : copy.save}
        </button>
      </form>
      <section className={mediaStyles.profileImages} aria-labelledby="artist-images">
        <h2 id="artist-images">{mediaMessages[defaultLocale].artistImages}</h2>
        <MediaEditor
          kind="artist-avatar"
          publicId={profile.publicId}
          name={profile.artistName ?? profile.displayName}
        />
        <MediaEditor
          kind="artist-banner"
          publicId={profile.publicId}
          name={profile.artistName ?? profile.displayName}
        />
      </section>
    </>
  );
}
