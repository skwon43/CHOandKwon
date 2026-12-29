import { expect, it } from "vitest";
import { eventCalendar, remaining } from "../src/showcase/calendar";
import { emptyWorldRoom, updateWorldRoom, worldMessage } from "../src/venue/world-room";
import {
  changeDesk,
  clubLooks,
  defaultStyle,
  styleValid,
  tryLook,
} from "../src/venue/world-show";

it("limits new audience without locking out the artist, a tab change or expired slots", () => {
  const state = emptyWorldRoom();
  const join = (id: string, now = 1000) =>
    updateWorldRoom({
      state,
      mode: "local",
      identity: { publicId: id, displayName: id },
      role: id === "artist" ? "performer" : "audience",
      artistId: "artist",
      message: { type: "join", connectionId: id + now },
      now,
      eventId: "e",
      env: { WORLD_AUDIENCE_LIMIT: "1" },
    }).snapshot;
  expect(join("fan").active).toBe(true);
  expect(join("artist").active).toBe(true);
  expect(join("fan", 1010).active).toBe(true);
  expect(join("next", 1020)).toMatchObject({ active: false, full: true, guests: [] });
  expect(join("next", 9000).active).toBe(true);
});
it("makes one bounded cue for three distinct fans, then one encore per set", () => {
  const state = emptyWorldRoom();
  const hit = (id: string, now: number, action: "join" | "cheer" | "encore") =>
    updateWorldRoom({
      state,
      mode: "local",
      role: "audience",
      identity: { publicId: id, displayName: id },
      performanceId: "set",
      message:
        action === "join"
          ? { type: "join", connectionId: id }
          : {
              type: "sync",
              connectionId: id,
              ...(action === "cheer" ? { cheerFor: "set" } : { encoreFor: "set" }),
            },
      env: {},
      now,
      eventId: "e",
    }).snapshot.crowd?.ovation;
  for (const id of ["a", "b", "c"]) hit(id, 100, "join");
  for (const id of ["a", "a", "b"]) expect(hit(id, 200, "cheer")).toBeUndefined();
  expect(hit("c", 250, "cheer")).toEqual({ kind: "cheer", at: 250 });
  hit("a", 300, "encore");
  hit("b", 300, "encore");
  expect(hit("c", 320, "encore")).toEqual({ kind: "encore", at: 320 });
  expect(hit("c", 3600, "encore")).toBeUndefined();
});
it("keeps tone and shape when trying outfits", () => {
  const original = defaultStyle("test-artist");
  for (const look of clubLooks) {
    const style = tryLook(original, look);
    expect(styleValid(style)).toBe(true);
    expect(style.tone).toBe(original.tone);
    expect(style.shape).toBe(original.shape);
  }
});
it("excludes a new artist before their first on-stage poll", () => {
  const state = emptyWorldRoom();
  const enter = (person: string, on: boolean) =>
    updateWorldRoom({
      state,
      mode: "local",
      identity: { publicId: person, displayName: person },
      role: "audience",
      message: { type: "join", connectionId: person },
      artistId: on ? "dj" : undefined,
      performanceId: on ? "set" : undefined,
      now: 1000,
      eventId: "test",
      env: {},
    });
  enter("dj", false);
  const view = enter("fan", true);
  expect(view.snapshot.guests).toHaveLength(2);
  expect(view.audience).toBe(1);
  expect(view.snapshot).not.toHaveProperty("artistId");
});
it("escapes calendar properties, folds UTF-8 lines and sets a UTC alarm", () => {
  const file = eventCalendar(
    {
      id: "show",
      startsAt: "2027-01-16T22:30:00+09:00",
      endsAt: "2027-01-16T22:35:00+09:00",
      title: "dance;\r\nEND:VEVENT",
      artistName: "가수,".repeat(40),
    },
    "https://example.test/showcases",
  );
  expect(file).toContain("DTSTART:20270116T133000Z");
  expect(file).toContain("TRIGGER:-PT10M");
  expect(file.match(/\r\nEND:VEVENT/g)).toHaveLength(1);
  for (const line of file.split("\r\n"))
    expect(new TextEncoder().encode(line).length).toBeLessThanOrEqual(75);
  expect(remaining(-1)).toBe("00:00:00");
  expect(remaining(3600001)).toBe("01:00:01");
});
it("keeps a group dance on the server clock with a cooldown and an Auto reset", () => {
  const desk = changeDesk(undefined, "set", "Unison", 5000);
  expect(desk.rallyAt).toBe(8000);
  expect(changeDesk(desk, "set", "Unison", 10000).rallyAt).toBe(8000);
  expect(changeDesk(desk, "set", "Auto", 11000).rallyAt).toBeUndefined();
  expect(changeDesk(desk, "new", "Acid", 11000).rallyAt).toBeUndefined();
});
it("limits encores to one per active audience account per show and protects the stage", () => {
  const state = emptyWorldRoom();
  const tick = (
    actor: string,
    payload: Record<string, unknown>,
    id = "a",
    now = 5000,
  ) =>
    updateWorldRoom({
      state,
      mode: "local",
      identity: { publicId: actor, displayName: actor },
      role: actor === "dj" ? "performer" : "audience",
      message: worldMessage.parse({
        type: "sync",
        connectionId:
          actor === "dj"
            ? "67a3a361-e12b-403e-9969-3436232fedbf"
            : "67a3a361-e12b-403e-9969-3436232fedba",
        ...payload,
      }),
      performanceId: id,
      now,
      eventId: "e",
      env: {},
    });
  tick("dj", { type: "join" });
  tick("fan", { type: "join" });
  expect(tick("dj", { encoreFor: "a" }).snapshot.crowd?.encores).toBeUndefined();
  expect(tick("fan", { encoreFor: "b" }).snapshot.crowd?.encores).toBeUndefined();
  const request = { encoreFor: "a", command: { action: "Unison", performanceId: "a" } };
  expect(tick("fan", request).rejected).toBe("not-performing");
  expect(tick("fan", request).snapshot.crowd?.requested).toBe(true);
  expect(tick("dj", {}).snapshot.crowd).toEqual({
    performanceId: "a",
    energy: 0,
    encores: 1,
  });
  expect(tick("dj", {}).snapshot.desk).toBeUndefined();
  expect(tick("dj", { command: request.command }).snapshot.desk?.rallyAt).toBe(8000);
  expect(tick("dj", {}, "b").snapshot.crowd?.encores).toBeUndefined();
  expect(tick("dj", {}, "a", 9000).snapshot.crowd?.encores).toBe(1);
  expect(tick("dj", {}, "a", 10500).snapshot.crowd?.encores).toBeUndefined();
});
