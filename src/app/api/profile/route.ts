import { canVerifyEmail } from "../../../auth/password-reset-email";
import { getSession } from "../../../auth/server";
import { limitedJson } from "../../../http/limited-json";
import {
  getOwnProfile,
  updateOwnProfile,
  ownSpotlight,
  InvalidSpotlight,
} from "../../../profile/repository";
import { profileInputSchema } from "../../../profile/schema";

const headers = { "Cache-Control": "no-store" };

export async function GET(request: Request) {
  const session = await getSession(request.headers);
  if (!session)
    return Response.json({ error: "Unauthorized" }, { status: 401, headers });
  return Response.json(
    {
      ...(await getOwnProfile(session.user)),
      spotlight: await ownSpotlight(session.user.id),
      ...(canVerifyEmail() && { emailVerified: session.user.emailVerified }),
    },
    { headers },
  );
}

export async function PUT(request: Request) {
  const origin = request.headers.get("origin");
  const host = request.headers.get("host");
  const expectedOrigin = host ? `${new URL(request.url).protocol}//${host}` : null;
  if (origin && expectedOrigin && origin !== expectedOrigin) {
    return Response.json({ error: "Forbidden" }, { status: 403, headers });
  }
  const contentType = request.headers.get("content-type")?.split(";")[0]?.trim();
  if (contentType !== "application/json") {
    return Response.json({ error: "Expected JSON" }, { status: 415, headers });
  }
  const session = await getSession(request.headers);
  if (!session)
    return Response.json({ error: "Unauthorized" }, { status: 401, headers });
  const body = await limitedJson(request, 8192);
  if (body.status !== 200)
    return Response.json(
      { error: "Invalid profile" },
      { status: body.status, headers },
    );
  const parsed = profileInputSchema.safeParse(body.value);
  if (!parsed.success) {
    return Response.json({ error: "Invalid profile" }, { status: 400, headers });
  }
  const profile = await updateOwnProfile(session.user, parsed.data).catch((err) => {
    if (err instanceof InvalidSpotlight) return null;
    throw err;
  });
  if (!profile)
    return Response.json({ error: "Invalid featured track" }, { status: 400, headers });
  return Response.json(
    {
      ...profile,
      spotlight: await ownSpotlight(session.user.id),
      ...(canVerifyEmail() && { emailVerified: session.user.emailVerified }),
    },
    { headers },
  );
}
