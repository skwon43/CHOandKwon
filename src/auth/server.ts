import "server-only";

import { betterAuth } from "better-auth";
import { after } from "next/server";
import { database } from "../db/database";
import { getOwnProfile } from "../profile/repository";
import { getAuthOrigins } from "./origins";
import {
  canVerifyEmail,
  passwordResetEmailConfig,
  sendAccountEmail,
} from "./password-reset-email";

const resetEmail = passwordResetEmailConfig();

const isProductionBuild = process.env.npm_lifecycle_event === "build";
const { baseURL: runtimeOrigin, trustedOrigins } = getAuthOrigins({
  BETTER_AUTH_URL: process.env.BETTER_AUTH_URL,
  VERCEL_ENV: process.env.VERCEL_ENV,
  VERCEL_PROJECT_PRODUCTION_URL: process.env.VERCEL_PROJECT_PRODUCTION_URL,
  VERCEL_URL: process.env.VERCEL_URL,
});
const deploymentSecret = process.env.BETTER_AUTH_SECRET;
if (process.env.VERCEL && !deploymentSecret) {
  throw new Error("BETTER_AUTH_SECRET is required when deployed");
}
const configuredSessionDuration = Number.parseInt(
  process.env.KC_SESSION_EXPIRES_IN ?? "604800",
  10,
);
const sessionDuration =
  Number.isFinite(configuredSessionDuration) && configuredSessionDuration > 0
    ? configuredSessionDuration
    : 604800;

export const auth = betterAuth({
  appName: "FIRST STAGE",
  baseURL: runtimeOrigin,
  secret:
    deploymentSecret ??
    (isProductionBuild
      ? "kc-build-only-secret-never-used-at-runtime"
      : "kc-local-development-secret-not-for-production"),
  database: {
    db: database,
    type: "postgres",
    transaction: true,
  },
  ...(canVerifyEmail() &&
    resetEmail && {
      emailVerification: {
        expiresIn: 30 * 60,
        sendOnSignUp: false,
        sendOnSignIn: false,
        autoSignInAfterVerification: false,
        sendVerificationEmail: async ({ user, url }) => {
          await sendAccountEmail(resetEmail, user.email, url, "verify");
        },
      },
    }),
  emailAndPassword: {
    enabled: true,
    minPasswordLength: 10,
    maxPasswordLength: 128,
    resetPasswordTokenExpiresIn: 30 * 60,
    revokeSessionsOnPasswordReset: true,
    ...(resetEmail && {
      sendResetPassword: async ({ user, url }) => {
        after(async () => {
          try {
            await sendAccountEmail(resetEmail, user.email, url, "reset");
          } catch {
            console.error("Password reset email delivery failed");
          }
        });
      },
    }),
  },
  session: {
    expiresIn: sessionDuration,
    updateAge: Math.min(60 * 60 * 24, Math.max(1, Math.floor(sessionDuration / 2))),
  },
  rateLimit: {
    enabled: true,
    window: 60,
    max: 100,
  },
  databaseHooks: {
    user: {
      create: {
        after: async (user) => {
          await getOwnProfile({ id: user.id, name: user.name, email: user.email });
        },
      },
    },
  },
  trustedOrigins,
});

export async function getSession(requestHeaders: Headers) {
  return auth.api.getSession({ headers: requestHeaders });
}
