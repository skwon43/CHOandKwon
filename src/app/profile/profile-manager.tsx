"use client";

import { type FormEvent, useCallback, useEffect, useState } from "react";
import { authClient } from "../../auth/client";
import { authMessages } from "../../i18n/auth-messages";
import { label } from "../../i18n/launch";
import { mediaMessages } from "../../i18n/media-messages";
import { defaultLocale } from "../../i18n/messages";
import styles from "../auth/auth.module.css";
import MediaEditor from "../media-editor";
import mediaStyles from "../media-editor.module.css";
import { usePlaybackAccess } from "../playback/showcase-player";
import { ServiceLink } from "../service-ui";

const copy = authMessages[defaultLocale];

type Profile = {
  spotlight?: {
    genre?: string | null;
    featuredTrackId: string | null;
    instagram?: string | null;
    youtube?: string | null;
    soundcloud?: string | null;
    tracks: { id: string; title: string }[];
  };
  email: string;
  emailVerified?: boolean;
  publicId: string;
  displayName: string;
  artistName: string | null;
  bio: string | null;
  location: string | null;
  timeZone: string;
  preferredLocale: "en" | "ja" | "ko";
};

function ConfirmEmail({ email }: { email: string }) {
  const [status, setStatus] = useState<"ready" | "sending" | "sent" | "failed">(
    "ready",
  );
  async function verify() {
    setStatus("sending");
    try {
      const result = await authClient.sendVerificationEmail({
        email,
        callbackURL: new URL("/profile", window.location.origin).href,
      });
      setStatus(result.error ? "failed" : "sent");
    } catch {
      setStatus("failed");
    }
  }
  return (
    <>
      {status !== "sent" && (
        <button
          type="button"
          data-testid="verify-email"
          className={styles.secondary}
          disabled={status === "sending"}
          onClick={() => void verify()}
        >
          {label("Verify my email", "이메일 인증", "メール認証")}
        </button>
      )}
      {status === "sent" && (
        <p role="status">
          {label(
            "Check your inbox. Your link expires in 30 minutes.",
            "메일함을 확인해 주세요. 링크는 30분간 유효합니다.",
            "メールをご確認ください。リンクは30分間有効です。",
          )}
        </p>
      )}
      {status === "failed" && (
        <p role="alert">
          {label(
            "Email could not be sent. Try again later.",
            "메일을 보내지 못했습니다. 잠시 후 다시 시도해 주세요.",
            "メールを送信できませんでした。しばらくしてから再度お試しください。",
          )}
        </p>
      )}
    </>
  );
}
export default function ProfileManager() {
  const { resetForAuth } = usePlaybackAccess();
  const [profile, setProfile] = useState<Profile | null>(null);
  const [pending, setPending] = useState(false);
  const [message, setMessage] = useState("");
  const [error, setError] = useState(false);

  const [attempt, setAttempt] = useState(0);
  const expired = useCallback(() => {
    resetForAuth();
    window.location.replace("/auth?mode=signin&returnTo=%2Fprofile");
  }, [resetForAuth]);
  useEffect(() => {
    const controller = new AbortController();
    const timeout = window.setTimeout(
      () => controller.abort(),
      attempt ? 20_000 : 15_000,
    );
    let live = true;
    setMessage("");
    fetch("/api/profile", { cache: "no-store", signal: controller.signal })
      .then(async (response) => {
        if (!live) return;
        if (response.status === 401) return expired();
        if (!response.ok) throw new Error();
        const result = (await response.json()) as Profile;
        if (live) setProfile(result);
      })
      .catch(() => {
        if (live) setMessage(copy.unavailable);
      })
      .finally(() => window.clearTimeout(timeout));
    return () => {
      live = false;
      window.clearTimeout(timeout);
      controller.abort();
    };
  }, [expired, attempt]);

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setPending(true);
    setMessage("");
    setError(false);
    const values = new FormData(event.currentTarget);
    try {
      const response = await fetch("/api/profile", {
        signal: AbortSignal.timeout(15_000),
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          displayName: String(values.get("displayName")),
          artistName: String(values.get("artistName") ?? ""),
          bio: String(values.get("bio") ?? ""),
          location: String(values.get("location") ?? ""),
          spotlight:
            profile?.spotlight &&
            Object.fromEntries(
              ["genre", "featuredTrackId", "instagram", "youtube", "soundcloud"].map(
                (name) => [name, String(values.get(name) ?? "")],
              ),
            ),
          timeZone: String(values.get("timeZone")),
          preferredLocale: String(values.get("preferredLocale")),
        }),
      });
      if (response.status === 401) return expired();
      if (response.ok) {
        setProfile((await response.json()) as Profile);
        setMessage(copy.saved);
      } else {
        setMessage(copy.profileFailed);
        setError(true);
      }
    } catch {
      setMessage(copy.unavailable);
      setError(true);
    } finally {
      setPending(false);
    }
  }

  async function signOut(all: boolean) {
    if (pending || (all && !window.confirm(copy.confirmAll))) return;
    setPending(true);
    setMessage("");
    try {
      if (all) {
        const revoked = await authClient.revokeSessions();
        if (revoked.error) throw new Error();
      }
      const result = await authClient.signOut();
      if (result.error && !all) throw new Error();
      resetForAuth();
      window.location.assign("/");
    } catch {
      setError(true);
      setMessage(copy.unavailable);
      setPending(false);
    }
  }

  if (!profile)
    return message ? (
      <div>
        <p role="alert">{message}</p>
        <button
          type="button"
          className={styles.secondary}
          onClick={() => setAttempt(attempt + 1)}
        >
          {copy.retry}
        </button>
      </div>
    ) : (
      <p role="status">{copy.loading}</p>
    );

  return (
    <>
      <div className={styles.profileTop}>
        <div>
          <p>{profile.email}</p>
          {profile.emailVerified === false && <ConfirmEmail email={profile.email} />}
          {profile.emailVerified === true && (
            <p data-testid="email-verified">
              {label("Email verified", "이메일 인증 완료", "メール認証済み")}
            </p>
          )}
          <p className={styles.identity}>Public ID: {profile.publicId}</p>
        </div>
        <div className={styles.profileActions}>
          <ServiceLink href="/tracks#upload-audio" tone="primary">
            {copy.uploadTrack}
          </ServiceLink>
          <button
            className={styles.secondary}
            type="button"
            disabled={pending}
            onClick={() => void signOut(false)}
          >
            {copy.signOut}
          </button>
          <button
            type="button"
            data-testid="end-sessions"
            disabled={pending}
            className={styles.secondary}
            onClick={() => void signOut(true)}
          >
            {copy.signOutAll}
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
        {profile.spotlight && (
          <fieldset
            className={styles.fields}
            style={{
              border: "1px solid #ffffff27",
              borderRadius: 12,
              padding: "1rem",
              minWidth: 0,
            }}
          >
            <legend>
              {label(
                "Public artist card",
                "공개 아티스트 카드",
                "公開アーティストカード",
              )}
            </legend>
            <label className={styles.field}>
              <span>{label("Genre", "장르", "ジャンル")}</span>
              <input
                name="genre"
                maxLength={40}
                defaultValue={profile.spotlight.genre ?? ""}
                placeholder="UK garage"
              />
            </label>
            <label className={styles.field}>
              <span>{label("Featured track", "대표곡", "代表曲")}</span>
              <select
                name="featuredTrackId"
                defaultValue={profile.spotlight.featuredTrackId ?? ""}
              >
                <option value="">
                  {label("No pinned track", "선택 안 함", "指定なし")}
                </option>
                {profile.spotlight.tracks.map((t) => (
                  <option key={t.id} value={t.id}>
                    {t.title}
                  </option>
                ))}
              </select>
            </label>
            <small className={styles.wideField}>
              {label(
                "Optional public handles only. Leave blank to remove. No URLs.",
                "공개할 계정 이름만 입력하세요. 주소는 제외하고 비우면 삭제됩니다.",
                "公開するユーザー名のみ。URLは不要です。空欄で削除できます。",
              )}
            </small>
            {(["instagram", "youtube", "soundcloud"] as const).map((key, i) => (
              <label key={key} className={styles.field}>
                <span>{["Instagram", "YouTube", "SoundCloud"][i]}</span>
                <input
                  name={key}
                  maxLength={key === "soundcloud" ? 51 : 31}
                  placeholder="@artist"
                  defaultValue={profile.spotlight?.[key] ?? ""}
                />
              </label>
            ))}
          </fieldset>
        )}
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
