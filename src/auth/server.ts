import "server-only";

import { betterAuth } from "better-auth";
import { database } from "../db/database";
import { getOwnProfile } from "../profile/repository";

const configuredOrigin = process.env.BETTER_AUTH_URL;
const isProductionBuild = process.env.npm_lifecycle_event === "build";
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
  baseURL:
    configuredOrigin ?? (isProductionBuild ? "http://127.0.0.1:3000" : undefined),
  secret:
    process.env.BETTER_AUTH_SECRET ??
    (isProductionBuild ? "kc-build-only-secret-never-used-at-runtime" : undefined),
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
  trustedOrigins: configuredOrigin ? [configuredOrigin] : [],
});

export async function getSession(requestHeaders: Headers) {
  return auth.api.getSession({ headers: requestHeaders });
}
