"use client";

import { type FormEvent, useState } from "react";
import { authClient } from "../../auth/client";
import { DEFAULT_AUTH_RETURN_TO } from "../../auth/return-to";
import { recoveryHref } from "../../auth/recovery-links";
import { signInFailure } from "../../auth/sign-in-failure";
import { authMessages } from "../../i18n/auth-messages";
import { defaultLocale } from "../../i18n/messages";
import { passwordRecoveryMessages } from "../../i18n/password-recovery-messages";
import { usePlaybackAccess } from "../playback/showcase-player";
import { ServiceLink } from "../service-ui";
import styles from "./auth.module.css";

const copy = authMessages[defaultLocale];

function localTimeZone() {
  return Intl.DateTimeFormat().resolvedOptions().timeZone || "UTC";
}

export default function AuthForm({
  returnTo,
  preferSignIn,
  passwordRecoveryEnabled,
}: {
  returnTo: string;
  preferSignIn: boolean;
  passwordRecoveryEnabled: boolean;
}) {
  const { resetForAuth } = usePlaybackAccess();
  const [mode, setMode] = useState<"signin" | "signup">(
    preferSignIn || returnTo !== DEFAULT_AUTH_RETURN_TO ? "signin" : "signup",
  );
  const [pending, setPending] = useState(false);
  const [message, setMessage] = useState("");

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setPending(true);
    setMessage("");
    const values = new FormData(event.currentTarget);
    const email = String(values.get("email")).trim();
    const password = String(values.get("password"));

    if (mode === "signin") {
      try {
        const result = await authClient.signIn.email({ email, password });
        if (result.error) {
          setMessage(copy[signInFailure(result.error.status)]);
          setPending(false);
          return;
        }
      } catch {
        setMessage(copy.signInUnavailable);
        setPending(false);
        return;
      }
      resetForAuth();
      window.location.assign(returnTo);
      return;
    }

    const displayName = String(values.get("displayName"));
    let created = false;
    try {
      const result = await authClient.signUp.email({
        email,
        password,
        name: displayName,
      });
      if (result.error) {
        setMessage(copy.accountFailed);
        setPending(false);
        return;
      }

      created = true;
      resetForAuth();
      const profile = await fetch("/api/profile", {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          displayName,
          artistName: String(values.get("artistName") ?? ""),
          bio: String(values.get("bio") ?? ""),
          location: String(values.get("location") ?? ""),
          timeZone: String(values.get("timeZone") ?? "UTC"),
          preferredLocale: String(values.get("preferredLocale") ?? "en"),
        }),
      });
      if (!profile.ok) throw new Error("Profile setup failed");
      window.location.assign(returnTo);
    } catch {
      if (created) {
        window.location.assign("/profile?setup=incomplete");
        return;
      }
      setMessage(copy.unavailable);
    } finally {
      setPending(false);
    }
  }

  return (
    <div className={styles.card}>
      <div className={styles.tabs} role="tablist" aria-label={copy.account}>
        <button
          type="button"
          role="tab"
          aria-selected={mode === "signup"}
          onClick={() => {
            setMode("signup");
            setMessage("");
          }}
        >
          {copy.signUp}
        </button>
        <button
          type="button"
          role="tab"
          aria-selected={mode === "signin"}
          onClick={() => {
            setMode("signin");
            setMessage("");
          }}
        >
          {copy.signIn}
        </button>
      </div>
      <form className={styles.form} onSubmit={submit}>
        <div className={styles.fields}>
          {mode === "signup" && (
            <label className={styles.field}>
              <span>{copy.displayName}</span>
              <input name="displayName" minLength={2} maxLength={50} required />
            </label>
          )}
          <label className={mode === "signin" ? styles.wideField : styles.field}>
            <span>{mode === "signin" ? copy.signInEmail : copy.email}</span>
            <input name="email" type="email" autoComplete="email" required />
          </label>
          <label className={mode === "signin" ? styles.wideField : styles.field}>
            <span>{copy.password}</span>
            <input
              name="password"
              type="password"
              autoComplete={mode === "signup" ? "new-password" : "current-password"}
              minLength={10}
              maxLength={128}
              required
            />
            <span className={styles.hint}>{copy.passwordHint}</span>
          </label>
          {mode === "signup" && (
            <>
              <label className={styles.field}>
                <span>{copy.artistName}</span>
                <input name="artistName" maxLength={80} />
              </label>
              <label className={styles.field}>
                <span>{copy.location}</span>
                <input name="location" maxLength={80} />
              </label>
              <label className={styles.field}>
                <span>{copy.timeZone}</span>
                <input
                  name="timeZone"
                  maxLength={64}
                  defaultValue={localTimeZone()}
                  required
                />
              </label>
              <label className={styles.field}>
                <span>{copy.language}</span>
                <select name="preferredLocale" defaultValue="en">
                  <option value="en">English</option>
                  <option value="ja">日本語</option>
                  <option value="ko">한국어</option>
                </select>
              </label>
              <label className={styles.wideField}>
                <span>{copy.bio}</span>
                <textarea name="bio" maxLength={280} />
              </label>
            </>
          )}
        </div>
        {mode === "signup" && <p className={styles.hint}>{copy.duplicatePolicy}</p>}
        {message && (
          <p className={styles.message} data-error="true" role="alert">
            {message}
          </p>
        )}
        <button className={styles.submit} type="submit" disabled={pending}>
          {mode === "signup" ? copy.signUp : copy.signIn}
        </button>
        {mode === "signin" && (
          <ServiceLink href={recoveryHref(returnTo)} tone="quiet">
            {passwordRecoveryEnabled
              ? passwordRecoveryMessages[defaultLocale].link
              : passwordRecoveryMessages[defaultLocale].help}
          </ServiceLink>
        )}
      </form>
    </div>
  );
}
