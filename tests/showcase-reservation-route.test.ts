import { beforeEach, describe, expect, test, vi } from "vitest";
import { GET, POST } from "../src/app/api/showcase/reservations/route";

const {
  getSession,
  listMyReservations,
  movePerformanceReservation,
  reservePerformanceSlot,
  cancelPerformanceReservation,
} = vi.hoisted(() => ({
  getSession: vi.fn(),
  listMyReservations: vi.fn(),
  movePerformanceReservation: vi.fn(),
  reservePerformanceSlot: vi.fn(),
  cancelPerformanceReservation: vi.fn(),
}));

vi.mock("../src/auth/server", () => ({ getSession }));
vi.mock("../src/showcase/reservations", () => ({
  listMyReservations,
  movePerformanceReservation,
  reservePerformanceSlot,
  cancelPerformanceReservation,
}));

const origin = "http://localhost:3074";
const route = `${origin}/api/showcase/reservations`;
const sessionUser = "signed-in-artist";
const slotId = "84d04aed-9246-43da-bda7-fe2e1162e7ca";
const trackPublicId = "90b229a3-5ca0-4a12-8095-a5dfc6a075e3";
const requestId = "b26e76f4-13ae-4ce2-8139-c41a44aea508";
const reservationId = "56946193-974a-4cb1-9f6c-3244e41a9f33";
const booking = { action: "reserve", slotId, trackPublicId, requestId };

function command(body: unknown, requestOrigin = origin) {
  return new Request(route, {
    method: "POST",
    headers: { "Content-Type": "application/json", Origin: requestOrigin },
    body: JSON.stringify(body),
  });
}

describe("private showcase reservation HTTP route", () => {
  beforeEach(() => {
    vi.resetAllMocks();
    getSession.mockResolvedValue({ user: { id: sessionUser } });
  });

  test("lists only the signed-in account with private no-store caching", async () => {
    const own = { reservations: [], eligibleTracks: [] };
    listMyReservations.mockResolvedValue(own);
    const response = await GET(new Request(`${route}?userId=another-artist`));
    expect(listMyReservations).toHaveBeenCalledExactlyOnceWith(sessionUser);
    expect(response.headers.get("Cache-Control")).toBe("private, no-store");
    expect(await response.json()).toEqual(own);
  });

  test("requires a session for lookup and submission", async () => {
    getSession.mockResolvedValue(null);
    expect((await GET(new Request(route))).status).toBe(401);
    expect((await POST(command(booking))).status).toBe(401);
    expect(listMyReservations).not.toHaveBeenCalled();
    expect(reservePerformanceSlot).not.toHaveBeenCalled();
  });

  test("rejects foreign origins, caller-selected accounts and invalid identifiers", async () => {
    expect((await POST(command(booking, "https://outside.example.test"))).status).toBe(
      403,
    );
    expect((await POST(command({ ...booking, userId: "another-artist" }))).status).toBe(
      400,
    );
    expect((await POST(command({ ...booking, requestId: "invalid" }))).status).toBe(
      400,
    );
    expect(
      (await POST(new Request(route, { method: "POST", body: "not json" }))).status,
    ).toBe(415);
    expect(reservePerformanceSlot).not.toHaveBeenCalled();
  });

  test("uses session identity and the same normalized IDs on submission and replay", async () => {
    const reservation = { id: reservationId };
    reservePerformanceSlot
      .mockResolvedValueOnce({ ok: true, reservation, replayed: false })
      .mockResolvedValueOnce({ ok: true, reservation, replayed: true });
    const first = await POST(command(booking));
    const replay = await POST(
      command({
        ...booking,
        slotId: slotId.toUpperCase(),
        trackPublicId: trackPublicId.toUpperCase(),
        requestId: requestId.toUpperCase(),
      }),
    );
    expect(first.status).toBe(201);
    expect(replay.status).toBe(200);
    expect(await replay.json()).toEqual({ reservation, replayed: true });
    expect(reservePerformanceSlot.mock.calls).toEqual([
      [sessionUser, { slotId, trackPublicId, requestId }],
      [sessionUser, { slotId, trackPublicId, requestId }],
    ]);
  });

  test("cancellation remains scoped to the session and returns generic not found", async () => {
    cancelPerformanceReservation.mockResolvedValue({ ok: false, error: "not-found" });
    const response = await POST(command({ action: "cancel", reservationId }));
    expect(cancelPerformanceReservation).toHaveBeenCalledExactlyOnceWith(
      sessionUser,
      reservationId,
    );
    expect(response.status).toBe(404);
    expect(await response.json()).toEqual({ code: "not-found" });
  });

  test("moves only the session's explicit reservation and returns replacement or unchanged conflict", async () => {
    const move = { ...booking, action: "move", reservationId };
    const replacement = { id: requestId };
    movePerformanceReservation
      .mockResolvedValueOnce({ ok: false, error: "slot-occupied" })
      .mockResolvedValueOnce({ ok: true, reservation: replacement, replayed: false })
      .mockResolvedValueOnce({ ok: true, reservation: replacement, replayed: true });
    expect((await POST(command(move))).status).toBe(409);
    expect((await POST(command(move))).status).toBe(201);
    const replay = await POST(
      command({ ...move, reservationId: reservationId.toUpperCase() }),
    );
    expect(replay.status).toBe(200);
    expect(await replay.json()).toEqual({ reservation: replacement, replayed: true });
    expect(movePerformanceReservation).toHaveBeenLastCalledWith(sessionUser, {
      reservationId,
      slotId,
      trackPublicId,
      requestId,
    });
    expect(reservePerformanceSlot).not.toHaveBeenCalled();
    expect(cancelPerformanceReservation).not.toHaveBeenCalled();
  });
});
