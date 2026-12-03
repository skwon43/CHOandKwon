import { beforeEach, expect, test, vi } from "vitest";
import { GET, POST } from "../src/app/api/showcase/operations/route";
import { POST as withdraw } from "../src/app/api/tracks/[publicId]/rights-withdrawal/route";

const { getSession, executeShowcaseControl, getShowcaseControlPanel } = vi.hoisted(
  () => ({
    getSession: vi.fn(),
    executeShowcaseControl: vi.fn(),
    getShowcaseControlPanel: vi.fn(),
  }),
);

vi.mock("../src/auth/server", () => ({ getSession }));
vi.mock("../src/showcase/operations", () => ({
  executeShowcaseControl,
  getShowcaseControlPanel,
}));

const origin = "http://localhost:3079";
const operations = `${origin}/api/showcase/operations`;
const sessionUser = "signed-in-user";
const track = "1e663dbd-e751-4068-986e-2b923e4d572d";
const actionId = "f3a17559-32ac-4ee3-8063-2b832412aa63";
const requestId = "6bcc5d01-e76c-458e-bb4c-c79de07b6072";
const editionId = "6acc8105-a616-4e68-b2dc-1e43847904d1";
const livePerformanceId = "bc8af751-ddfa-4460-aca5-c7444a97accc";
const trackContext = { params: Promise.resolve({ publicId: track.toUpperCase() }) };
const editionCancel = {
  action: "cancel-edition",
  editionId,
  liveAction: "interrupt-live",
  livePerformanceId,
  reason: "schedule-change",
  requestId,
};

function post(url: string, body: unknown, requestOrigin = origin) {
  return new Request(url, {
    method: "POST",
    headers: { "Content-Type": "application/json", Origin: requestOrigin },
    body: JSON.stringify(body),
  });
}

function withdrawRequest(body: unknown, requestOrigin?: string) {
  return post(`${origin}/api/tracks/${track}/rights-withdrawal`, body, requestOrigin);
}

beforeEach(() => {
  vi.resetAllMocks();
  getSession.mockResolvedValue({ user: { id: sessionUser } });
});

test("gates the admin projection by server session and validates track scope", async () => {
  getShowcaseControlPanel.mockResolvedValueOnce(null);
  const denied = await GET(new Request(operations));
  expect(denied.status).toBe(403);
  const panel = {
    permissions: { stage: false, content: true },
    tracks: [{ id: track }],
    audit: [],
  };
  getShowcaseControlPanel.mockResolvedValueOnce(panel);
  const response = await GET(
    new Request(`${operations}?trackId=${track.toUpperCase()}`),
  );
  expect(response.status).toBe(200);
  expect(response.headers.get("Cache-Control")).toBe("private, no-store");
  expect(await response.json()).toEqual(panel);
  expect(getShowcaseControlPanel).toHaveBeenLastCalledWith(sessionUser, track);
  expect(
    (await GET(new Request(`${operations}?trackId=${track}&trackId=${track}`))).status,
  ).toBe(400);
  expect(getShowcaseControlPanel).toHaveBeenCalledTimes(2);
});

test("rejects forged operation role, cross-origin writes and invalid restricted reason", async () => {
  expect(
    (await POST(post(operations, { ...editionCancel, role: "moderator" }))).status,
  ).toBe(400);
  expect(
    (await POST(post(operations, editionCancel, "https://outside.example.test")))
      .status,
  ).toBe(403);
  expect(
    (await POST(post(operations, { ...editionCancel, reason: "rights-claim" }))).status,
  ).toBe(400);
  expect(
    (await POST(post(operations, { ...editionCancel, livePerformanceId: undefined })))
      .status,
  ).toBe(400);
  expect(executeShowcaseControl).not.toHaveBeenCalled();
});

test("passes explicit live confirmation to the database command and preserves stable replays", async () => {
  executeShowcaseControl
    .mockResolvedValueOnce({ ok: false, error: "live-confirmation-required" })
    .mockResolvedValueOnce({ ok: true, id: actionId, replayed: true, transitions: [] });
  const conflict = await POST(post(operations, editionCancel));
  expect(conflict.status).toBe(409);
  expect(await conflict.json()).toEqual({ code: "live-confirmation-required" });
  const replay = await POST(
    post(operations, {
      ...editionCancel,
      livePerformanceId: livePerformanceId.toUpperCase(),
    }),
  );
  expect(replay.status).toBe(200);
  expect(await replay.json()).toMatchObject({ id: actionId, replayed: true });
  expect(executeShowcaseControl.mock.calls).toEqual([
    [sessionUser, editionCancel],
    [sessionUser, editionCancel],
  ]);
});

test("owner withdrawal sets a fixed reason and accepts only the session actor", async () => {
  executeShowcaseControl.mockResolvedValue({
    ok: true,
    id: actionId,
    replayed: false,
    transitions: [],
  });
  const response = await withdraw(withdrawRequest({ requestId }), trackContext);
  expect(await response.json()).toEqual({ id: actionId, replayed: false });
  expect(response.headers.get("Cache-Control")).toBe("private, no-store");
  expect(executeShowcaseControl).toHaveBeenCalledExactlyOnceWith(sessionUser, {
    action: "withdraw-rights",
    trackPublicId: track,
    reason: "rights-withdrawal",
    requestId,
  });
  expect(
    (await withdraw(withdrawRequest({ requestId, trackPublicId: track }), trackContext))
      .status,
  ).toBe(400);
});

test("owner withdrawal hides foreign tracks and blocks guest and cross-origin attempts", async () => {
  executeShowcaseControl.mockResolvedValue({ ok: false, error: "not-found" });
  expect((await withdraw(withdrawRequest({ requestId }), trackContext)).status).toBe(
    404,
  );
  expect(
    (
      await withdraw(
        withdrawRequest({ requestId }, "https://outside.example.test"),
        trackContext,
      )
    ).status,
  ).toBe(403);
  getSession.mockResolvedValue(null);
  expect((await withdraw(withdrawRequest({ requestId }), trackContext)).status).toBe(
    401,
  );
  expect(executeShowcaseControl).toHaveBeenCalledTimes(1);
});
