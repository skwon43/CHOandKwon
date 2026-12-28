import "server-only";

type ResetEmailConfig = { apiKey: string; from: string };

export function passwordResetEmailConfig(): ResetEmailConfig | null {
  const apiKey = process.env.RESEND_API_KEY?.trim();
  const from = process.env.KC_RESET_EMAIL_FROM?.trim();
  return apiKey && from ? { apiKey, from } : null;
}

export function canVerifyEmail() {
  return process.env.KC_VERIFY_EMAIL === "1" && !!passwordResetEmailConfig();
}
export async function sendAccountEmail(
  config: ResetEmailConfig,
  email: string,
  url: string,
  kind: "reset" | "verify",
) {
  const response = await fetch("https://api.resend.com/emails", {
    method: "POST",
    headers: {
      Authorization: `Bearer ${config.apiKey}`,
      "Content-Type": "application/json",
    },
    body: JSON.stringify({
      from: config.from,
      to: [email],
      subject:
        kind === "verify"
          ? "Verify your FIRST STAGE email"
          : "Reset your FIRST STAGE password",
      text:
        kind === "verify"
          ? `Confirm your email address within 30 minutes:\n\n${url}\n\nIf you did not request this, ignore this email.`
          : `Set a new password using this link within 30 minutes:\n\n${url}\n\nIf you did not request this, you can ignore this email.`,
    }),
    signal: AbortSignal.timeout(8000),
  });
  if (!response.ok) throw new Error("Account email delivery failed");
}
