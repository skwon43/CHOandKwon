import "server-only";

import { betterAuth } from "better-auth";
import { database } from "../db/database";
import { getOwnProfile } from "../profile/repository";

const configuredOrigin = process.env.BETTER_AUTH_URL;
const isProductionBuild = process.env.npm_lifecycle_event === "build";
const runtimeOrigin =
  configuredOrigin ??
  (process.env.VERCEL_PROJECT_PRODUCTION_URL
    ? `https://${process.env.VERCEL_PROJECT_PRODUCTION_URL}`
    : isProductionBuild
      ? "http://127.0.0.1:3000"
      : "http://127.0.0.1:3000");
const deploymentSecret = process.env.BETTER_AUTH_SECRET;
if (process.env.VERCEL && !deploymentSecret) {
  throw new Error("BETTER_AUTH_SECRET is required when deployed");
}
const trustedOrigins = Array.from(
  new Set([
    runtimeOrigin,
    "http://127.0.0.1:3000",
    "http://localhost:3000",
    ...(process.env.VERCEL_PROJECT_PRODUCTION_URL
      ? [`https://${process.env.VERCEL_PROJECT_PRODUCTION_URL}`]
      : []),
  ]),
);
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
  emailAndPassword: {
    enabled: true,
    minPasswordLength: 10,
    maxPasswordLength: 128,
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
