"use client";

import { type FormEvent, useEffect, useState } from "react";
import type { recoveryLinks } from "../../../auth/recovery-links";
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
  links,
}: {
  links: ReturnType<typeof recoveryLinks>;
  token?: string;
  invalidLink: boolean;
}) {
  const [done, setDone] = useState<"changed" | "sent" | null>(null);
  const [pending, setPending] = useState(false);
  const [error, setError] = useState("");

  useEffect(() => {
    if (done === "changed") window.history.replaceState(null, "", links.recovery);
  }, [done, links.recovery]);

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (pending || done) return;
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
            redirectTo: new URL(links.recovery, window.location.origin).href,
          });
      if (response.error) {
        setError(
          response.error.status === 429
            ? copy.limited
            : token && response.error.status === 400
              ? copy.invalidLink
              : copy.failed,
        );
        return;
      }
      setDone(token ? "changed" : "sent");
    } catch {
      setError(copy.failed);
    } finally {
      setPending(false);
    }
  }

  return (
    <div className={`${styles.card} ${styles.form}`}>
      {done ? (
        <p role="status">{copy[done]}</p>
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
                  aria-describedby="reset-password-hint"
                  minLength={10}
                  maxLength={128}
                  required
                />
                <span id="reset-password-hint" className={styles.hint}>
                  {authMessages[defaultLocale].passwordHint}
                </span>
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
          <ServiceLink href={links.recovery}>{copy.send}</ServiceLink>
        )}
        <ServiceLink href={links.signIn} tone="quiet">
          {authMessages[defaultLocale].signIn}
        </ServiceLink>
      </div>
    </div>
  );
}
