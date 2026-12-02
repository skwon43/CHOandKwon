import { getSession } from "../../../../auth/server";
import {
  canBroadcastLivePerformance,
  getLivePerformanceAudio,
} from "../../../../showcase/repository";
import { publishLiveSignal, readLiveSignals } from "../../../../showcase/live-room";
import { liveSignalSchema } from "../../../../showcase/live-signals";

const headers = { "Cache-Control": "private, no-store" };

function sameOrigin(request: Request) {
  const origin = request.headers.get("origin");
  const host = request.headers.get("host");
  const expected = host ? `${new URL(request.url).protocol}//${host}` : null;
  return !origin || !expected || origin === expected;
}

export async function GET(request: Request) {
  const url = new URL(request.url);
  const performanceId = url.searchParams.get("performanceId");
  const connectionId = url.searchParams.get("connectionId");
  const after = Number.parseInt(url.searchParams.get("after") ?? "0", 10);
  if (
    !performanceId ||
    !connectionId ||
    !zUuid(performanceId) ||
    !zUuid(connectionId) ||
    !Number.isSafeInteger(after) ||
    after < 0
  ) {
    return Response.json(
      { error: "Invalid live room query" },
      { status: 400, headers },
    );
  }
  if (!(await getLivePerformanceAudio(performanceId))) {
    return Response.json(
      { error: "Performance is not live" },
      { status: 404, headers },
    );
  }
  return Response.json(readLiveSignals(performanceId, connectionId, after), {
    headers,
  });
}

export async function POST(request: Request) {
  if (!sameOrigin(request))
    return Response.json({ error: "Forbidden" }, { status: 403, headers });
  const parsed = liveSignalSchema.safeParse(await request.json().catch(() => null));
  if (!parsed.success)
    return Response.json({ error: "Invalid live signal" }, { status: 400, headers });
  if (!(await getLivePerformanceAudio(parsed.data.performanceId))) {
    return Response.json(
      { error: "Performance is not live" },
      { status: 404, headers },
    );
  }
  if (parsed.data.type === "performer-ready" || parsed.data.type === "offer") {
    const session = await getSession(request.headers);
    if (
      !session ||
      !(await canBroadcastLivePerformance(parsed.data.performanceId, session.user.id))
    ) {
      return Response.json(
        { error: "Only the live artist may broadcast" },
        { status: 403, headers },
      );
    }
  }
  return Response.json(
    { sequence: publishLiveSignal(parsed.data) },
    { status: 201, headers },
  );
}

function zUuid(value: string) {
  return /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(
    value,
  );
}
