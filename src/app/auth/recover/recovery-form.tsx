"use client";

import { type FormEvent, useState } from "react";
import { authClient } from "../../../auth/client";
import { authMessages } from "../../../i18n/auth-messages";
import { defaultLocale } from "../../../i18n/messages";
import { passwordRecoveryMessages } from "../../../i18n/password-recovery-messages";
import { ServiceLink } from "../../service-ui";
import styles from "../auth.module.css";

const copy = passwordRecoveryMessages[defaultLocale];

export default function RecoveryForm({
  token,
  invalidLink,
}: {
  token?: string;
  invalidLink: boolean;
}) {
  const [done, setDone] = useState(false);
  const [pending, setPending] = useState(false);
  const [error, setError] = useState("");

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const values = new FormData(event.currentTarget);
    setPending(true);
    setError("");
    try {
      const response = token
        ? await authClient.resetPassword({
            token,
            newPassword: String(values.get("password")),
          })
        : await authClient.requestPasswordReset({
            email: String(values.get("email")),
            redirectTo: new URL("/auth/recover", window.location.origin).href,
          });
      if (response.error) {
        setError(token ? copy.invalidLink : copy.failed);
        return;
      }
      setDone(true);
    } catch {
      setError(copy.failed);
    } finally {
      setPending(false);
    }
  }

  return (
    <div className={`${styles.card} ${styles.form}`}>
      {done ? (
        <p role="status">{token ? copy.changed : copy.sent}</p>
      ) : (
        <>
          {invalidLink && <p role="status">{copy.invalidLink}</p>}
          <form className={styles.recoveryFields} onSubmit={submit}>
            {token ? (
              <label className={styles.field}>
                {copy.newPassword}
                <input
                  name="password"
                  type="password"
                  autoComplete="new-password"
                  minLength={10}
                  maxLength={128}
                  required
                />
              </label>
            ) : (
              <label className={styles.field}>
                {authMessages[defaultLocale].email}
                <input name="email" type="email" autoComplete="email" required />
              </label>
            )}
            {error && <p role="alert">{error}</p>}
            <button className={styles.submit} type="submit" disabled={pending}>
              {token ? copy.setPassword : copy.send}
            </button>
          </form>
        </>
      )}
      <div className={styles.profileActions}>
        {token && !done && error && (
          <ServiceLink href="/auth/recover">{copy.send}</ServiceLink>
        )}
        <ServiceLink href="/auth?mode=signin" tone="quiet">
          {authMessages[defaultLocale].signIn}
        </ServiceLink>
      </div>
    </div>
  );
}
