type AuthOriginEnvironment = {
  BETTER_AUTH_URL?: string;
  VERCEL_ENV?: string;
  VERCEL_PROJECT_PRODUCTION_URL?: string;
  VERCEL_URL?: string;
};

export function getAuthOrigins(environment: AuthOriginEnvironment) {
  const productionOrigin = environment.VERCEL_PROJECT_PRODUCTION_URL
    ? `https://${environment.VERCEL_PROJECT_PRODUCTION_URL}`
    : undefined;
  const deploymentOrigin = environment.VERCEL_URL
    ? `https://${environment.VERCEL_URL}`
    : undefined;
  const baseURL =
    (environment.VERCEL_ENV === "preview" ? deploymentOrigin : undefined) ??
    environment.BETTER_AUTH_URL ??
    productionOrigin ??
    "http://127.0.0.1:3000";
  const isVercelDeployment = Boolean(
    environment.VERCEL_ENV ||
      environment.VERCEL_URL ||
      environment.VERCEL_PROJECT_PRODUCTION_URL,
  );
  const localOrigins = isVercelDeployment
    ? []
    : ["http://127.0.0.1:3000", "http://localhost:3000"];

  return {
    baseURL,
    trustedOrigins: Array.from(
      new Set([
        baseURL,
        ...localOrigins,
        ...(productionOrigin ? [productionOrigin] : []),
        ...(deploymentOrigin ? [deploymentOrigin] : []),
      ]),
    ),
  };
}
