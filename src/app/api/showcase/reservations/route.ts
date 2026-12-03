import { z } from "zod";
import { isSameOrigin } from "../../../../auth/request-origin";
import { getSession } from "../../../../auth/server";
import {
  cancelPerformanceReservation,
  listMyReservations,
  type ReservationError,
  reservePerformanceSlot,
} from "../../../../showcase/reservations";

const uuid = z.uuid().transform((id) => id.toLowerCase());
const commandSchema = z.discriminatedUnion("action", [
  z.strictObject({
    action: z.literal("reserve"),
    slotId: uuid,
    trackPublicId: uuid,
    requestId: uuid,
  }),
  z.strictObject({ action: z.literal("cancel"), reservationId: uuid }),
]);

const headers = { "Cache-Control": "private, no-store" };
const errorStatuses: Record<ReservationError, number> = {
  "slot-unavailable": 404,
  "slot-occupied": 409,
  "outside-window": 409,
  "booking-closed": 409,
  "active-request": 409,
  "track-unavailable": 422,
  "track-too-long": 422,
  "request-conflict": 409,
  "not-found": 404,
  "already-started": 409,
};

export const dynamic = "force-dynamic";

export async function GET(request: Request) {
  if (!isSameOrigin(request))
    return Response.json({ code: "forbidden" }, { status: 403, headers });
  const session = await getSession(request.headers);
  if (!session)
    return Response.json({ code: "unauthorized" }, { status: 401, headers });

  return Response.json(await listMyReservations(session.user.id), { headers });
}

export async function POST(request: Request) {
  if (!isSameOrigin(request))
    return Response.json({ code: "forbidden" }, { status: 403, headers });
  const session = await getSession(request.headers);
  if (!session)
    return Response.json({ code: "unauthorized" }, { status: 401, headers });
  if (
    request.headers.get("content-type")?.split(";")[0]?.trim().toLowerCase() !==
    "application/json"
  ) {
    return Response.json({ code: "invalid-request" }, { status: 415, headers });
  }

  const parsed = commandSchema.safeParse(await request.json().catch(() => null));
  if (!parsed.success)
    return Response.json({ code: "invalid-request" }, { status: 400, headers });

  const { data } = parsed;
  const result =
    data.action === "reserve"
      ? await reservePerformanceSlot(session.user.id, {
          slotId: data.slotId,
          trackPublicId: data.trackPublicId,
          requestId: data.requestId,
        })
      : await cancelPerformanceReservation(session.user.id, data.reservationId);
  if (!result.ok)
    return Response.json(
      { code: result.error },
      { status: errorStatuses[result.error], headers },
    );

  return Response.json(
    { reservation: result.reservation, replayed: result.replayed },
    { status: data.action === "reserve" && !result.replayed ? 201 : 200, headers },
  );
}
