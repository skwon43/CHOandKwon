import { isSameOrigin } from "../../../../auth/request-origin";
import { getSession } from "../../../../auth/server";
import { database } from "../../../../db/database";
import {
  executeShowcaseScheduleCommand,
  listManagedShowcaseEditions,
} from "../../../../showcase/editions";
import { isShowcaseOperator } from "../../../../showcase/operators";
import { scheduleCommandSchema } from "../../../../showcase/schedule-input";

const headers = { "Cache-Control": "no-store" };
const errorStatuses = { "not-found": 404, forbidden: 403, conflict: 409, invalid: 400 };

export const dynamic = "force-dynamic";

export async function GET(request: Request) {
  const session = await getSession(request.headers);
  if (!session)
    return Response.json({ code: "unauthorized" }, { status: 401, headers });

  const editions = await listManagedShowcaseEditions(session.user.id);
  if (!editions) return Response.json({ code: "forbidden" }, { status: 403, headers });

  return Response.json({ editions }, { headers });
}

export async function POST(request: Request) {
  if (!isSameOrigin(request)) {
    return Response.json({ code: "forbidden" }, { status: 403, headers });
  }
  const session = await getSession(request.headers);
  if (!session)
    return Response.json({ code: "unauthorized" }, { status: 401, headers });
  if (!(await isShowcaseOperator(database, session.user.id))) {
    return Response.json({ code: "forbidden" }, { status: 403, headers });
  }
  if (
    request.headers.get("content-type")?.split(";")[0]?.trim() !== "application/json"
  ) {
    return Response.json({ code: "invalid-request" }, { status: 415, headers });
  }
  const parsed = scheduleCommandSchema.safeParse(
    await request.json().catch(() => null),
  );
  if (!parsed.success) {
    return Response.json({ code: "invalid-request" }, { status: 400, headers });
  }

  const result = await executeShowcaseScheduleCommand(session.user.id, parsed.data);
  if (result.status !== "ok") {
    return Response.json(
      { code: result.code },
      { status: errorStatuses[result.status], headers },
    );
  }

  const status =
    !result.replayed &&
    (parsed.data.action === "create-edition" || parsed.data.action === "add-slot")
      ? 201
      : 200;
  return Response.json(
    { id: result.id, replayed: result.replayed },
    { status, headers },
  );
}
