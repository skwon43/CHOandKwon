import { toNextJsHandler } from "better-auth/next-js";
import { auth } from "../../../../auth/server";
import { persistDatabase } from "../../../../db/database";

const handlers = toNextJsHandler(auth);

export const GET = handlers.GET;

export async function POST(request: Request) {
  const response = await handlers.POST(request);
  await persistDatabase();
  return response;
}
