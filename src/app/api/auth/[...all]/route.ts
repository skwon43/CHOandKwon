import { toNextJsHandler } from "better-auth/next-js";
import { auth, getSession } from "../../../../auth/server";
import { persistDatabase } from "../../../../db/database";

const handlers = toNextJsHandler(auth);

export async function GET(request: Request) {
  const response = await handlers.GET(request);
  if (new URL(request.url).pathname.endsWith("/verify-email")) await persistDatabase();
  return response;
}

export async function POST(request: Request) {
  if (
    new URL(request.url).pathname
      .replace(/\/+$/, "")
      .endsWith("/send-verification-email") &&
    !(await getSession(request.headers))
  ) {
    return Response.json(
      { error: "Unauthorized" },
      { status: 401, headers: { "Cache-Control": "no-store" } },
    );
  }
  const response = await handlers.POST(request);
  await persistDatabase();
  return response;
}
