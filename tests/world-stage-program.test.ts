import { afterEach, expect, it, vi } from "vitest";
import type { ShowcasePerformanceView } from "../src/showcase/types";
import { createVenueFollows } from "../src/venue/world-follow";
import { finishedSet, stageProgram } from "../src/venue/world-stage-program";

const live: ShowcasePerformanceView = {
  id: "a",
  artistPublicId: "artist",
  title: "Signal",
  artistName: "Artist",
  startsAt: "2026-12-20T18:00:00Z",
  endsAt: "2026-12-20T18:01:00Z",
  status: "live",
  durationSeconds: 60,
};
const next = { ...live, id: "b", status: "scheduled" as const };
const schedule = [live, next, { ...next, id: "c" }];
afterEach(() => vi.unstubAllGlobals());

it("only recaps a recent natural end observed from the server", () => {
  const end = Date.parse(live.endsAt);
  expect(finishedSet(live, undefined, end)).toBe(live);
  expect(finishedSet(live, { ...live, id: "other" }, end + 1000)).toBe(live);
  expect(finishedSet(live, undefined, end - 1)).toBeUndefined();
  expect(finishedSet(live, live, end)).toBeUndefined();
  expect(finishedSet(live, undefined, end + 45000)).toBeUndefined();
  expect(finishedSet(next, undefined, end)).toBeUndefined();
});

it("keeps the current track ahead of the next booking and uses server queue order", () => {
  expect(stageProgram(true, "a", schedule)).toEqual({ live, next, card: live });
  expect(stageProgram(true, undefined, schedule).card).toBe(next);
  expect(stageProgram(true, undefined, []).card).toBeUndefined();
});

it("never labels an unrelated or stale booking as live", () => {
  expect(stageProgram(true, "b", schedule).card).toBeUndefined();
  expect(stageProgram(true, "other", schedule).card).toBeUndefined();
  expect(stageProgram(false, "a", schedule)).toEqual({
    live: undefined,
    next: undefined,
    card: undefined,
  });
  expect(stageProgram(false, undefined, schedule).card).toBeUndefined();
});

it("shares a single read, blocks double writes and keeps the profile in sync", async () => {
  const fetcher = vi
    .fn()
    .mockResolvedValueOnce(Response.json({ following: false }))
    .mockResolvedValueOnce(Response.json({ following: true }))
    .mockResolvedValueOnce(Response.json({ following: false }));
  vi.stubGlobal("fetch", fetcher);
  const follows = createVenueFollows();
  const card = follows("viewer", "artist");
  const profile = follows("viewer", "artist");
  const close = card.subscribe(vi.fn());
  const leave = profile.subscribe(vi.fn());
  await vi.waitFor(() => expect(card.snapshot()).toBe("available"));
  const save = card.change();
  expect(profile.snapshot()).toBe("saving");
  void profile.change();
  close();
  await save;
  expect(profile.snapshot()).toBe("following");
  await profile.change();
  expect(profile.snapshot()).toBe("available");
  expect(fetcher.mock.calls.map(([, options]) => options.method)).toEqual([
    "GET",
    "PUT",
    "DELETE",
  ]);
  leave();
  expect(card.snapshot()).toBe("loading");
});

it("aborts unused reads and keeps late responses isolated by artist and account", async () => {
  const stale = Promise.withResolvers<Response>();
  const fetcher = vi
    .fn()
    .mockReturnValueOnce(stale.promise)
    .mockResolvedValueOnce(Response.json({ following: false }));
  vi.stubGlobal("fetch", fetcher);
  const follows = createVenueFollows();
  const card = follows("one", "artist");
  const close = card.subscribe(vi.fn());
  close();
  expect(fetcher.mock.calls[0][1].signal.aborted).toBe(true);
  const leave = card.subscribe(vi.fn());
  await vi.waitFor(() => expect(card.snapshot()).toBe("available"));
  stale.resolve(Response.json({ following: true }));
  await new Promise((resolve) => setTimeout(resolve, 0));
  expect(card.snapshot()).toBe("available");
  expect(follows("two", "artist").snapshot()).toBe("loading");
  expect(follows("one", "other").snapshot()).toBe("loading");
  leave();
});

it("reconciles a lost write response before allowing another change and handles expired sessions", async () => {
  const fetcher = vi
    .fn()
    .mockResolvedValueOnce(Response.json({ following: false }))
    .mockRejectedValueOnce(new Error("lost response"))
    .mockResolvedValueOnce(Response.json({ following: true }))
    .mockResolvedValueOnce(new Response(null, { status: 401 }));
  vi.stubGlobal("fetch", fetcher);
  const action = createVenueFollows()("viewer", "artist");
  const leave = action.subscribe(vi.fn());
  await vi.waitFor(() => expect(action.snapshot()).toBe("available"));
  await action.change();
  expect(action.snapshot()).toBe("error");
  await action.change();
  expect(fetcher.mock.calls[2][1].method).toBe("GET");
  expect(action.snapshot()).toBe("following");
  await action.change();
  expect(action.snapshot()).toBe("expired");
  leave();
});
