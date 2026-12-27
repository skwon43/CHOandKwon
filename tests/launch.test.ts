import { expect, it } from "vitest";
import { eventCalendar, remaining } from "../src/showcase/calendar";
import { emptyWorldRoom, updateWorldRoom, worldMessage } from "../src/venue/world-room";
import { changeDesk } from "../src/venue/world-show";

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
