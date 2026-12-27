import { expect, it } from "vitest";
import { appearanceFor } from "../src/venue/world-appearance";
import { createArrangement } from "../src/venue/world-arrangement";
import { quietStage } from "../src/venue/world-music";
import {
  emptyWorldRoom,
  updateWorldRoom,
  type WorldMessage,
  worldMessage,
} from "../src/venue/world-room";
import {
  changeDesk,
  defaultStyle,
  distanceGain,
  soloLevel,
  styleSeed,
  styleValid,
} from "../src/venue/world-show";

const connectionId = "47a62adc-f240-40f5-8e6e-217100534500";
const identity = { publicId: "performer", displayName: "Test" };
it("ties desk changes to an active connection, artist role and current show, then resets", () => {
  const state = emptyWorldRoom();
  let now = 0;
  const send = (
    message: WorldMessage,
    role: "performer" | "audience" = "performer",
    performanceId: string | undefined = "a",
  ) => {
    now += 500;
    return updateWorldRoom({
      state,
      identity,
      role,
      performanceId,
      message,
      mode: "local",
      now,
      eventId: "evt",
    });
  };
  send({ connectionId, type: "join" });
  const cue = {
    type: "sync" as const,
    connectionId,
    command: { performanceId: "a", action: "Acid" as const },
  };
  expect(send(cue, "audience").rejected).toBe("not-performing");
  expect(send(cue, "performer", "b").snapshot.desk).toBeUndefined();
  expect(send({ ...cue, connectionId: "other" }).snapshot.desk).toBeUndefined();
  expect(send(cue).snapshot.desk?.scene).toBe("Acid");
  const fog = { ...cue, command: { performanceId: "a", action: "Fog" as const } };
  const initial = send(fog).snapshot.desk?.fogAt;
  expect(initial).toBe(now);
  expect(send(fog, "audience").snapshot.desk?.fogAt).toBe(initial);
  const retrigger = send(fog);
  expect(retrigger.changed).toBe(true);
  expect(retrigger.snapshot.desk).toMatchObject({ scene: "Acid", fogAt: now });
  expect(
    send({ connectionId, type: "sync" }, "audience", "b").snapshot.desk,
  ).toBeUndefined();
  expect(state.desk).toBeUndefined();
});
it("keeps transients bounded and prevents rapid solo retriggers", () => {
  const desk = changeDesk(undefined, "a", "Spotlight", 1000);
  expect(changeDesk(desk, "a", "Blackout", 3100).solo?.kind).toBe("Spotlight");
  expect(changeDesk(desk, "a", "Laser", 1150).lasers).toBe(true);
  expect(changeDesk(desk, "a", "Laser", 1900).lasers).toBe(false);
  expect([0, 1000, 3600].map(soloLevel)).toEqual([0, 1, 0]);
});
it("rejects invalid appearance values, injected roles and unknown controls", () => {
  const style = defaultStyle("hello");
  const msg = { connectionId, type: "sync", style };
  expect(styleValid(style)).toBe(true);
  expect(worldMessage.safeParse(msg).success).toBe(true);
  expect(style).toMatchObject(appearanceFor(styleSeed(style)));
  expect(appearanceFor(styleSeed(style))).toMatchObject(
    appearanceFor(styleSeed({ ...style, outfit: 7 })),
  );
  for (const bad of [
    { tone: 8 },
    { outfit: -1 },
    { shape: 2.5 },
    { cut: 4 },
    { hair: "red" },
    { id: "other" },
  ]) {
    expect(
      worldMessage.safeParse({ ...msg, style: { ...style, ...bad } }).success,
    ).toBe(false);
  }
  expect(worldMessage.safeParse({ ...msg, role: "performer" }).success).toBe(false);
  expect(
    worldMessage.safeParse({ ...msg, command: { performanceId: "a", action: "boom" } })
      .success,
  ).toBe(false);
});
it("retains all hair, cut and head shape combinations separately", () => {
  for (let hair = 0; hair < 6; hair++)
    for (let cut = 0; cut < 4; cut++)
      for (let shape = 0; shape < 4; shape++) {
        const features = { hair, cut, shape, tone: 4 };
        expect(appearanceFor(styleSeed({ ...features, outfit: 2 }))).toEqual(features);
      }
});
it("detects a sustained rise and a bass attack without replaying them on seek", () => {
  const a = createArrangement();
  const base = { ...quietStage, body: 0.1 };
  const run = (t: number, levels = base) => a.read("a", t, 55, true, levels).part;
  for (let i = 0; i < 180; i++) run(i / 30);
  expect(run(6)).toBe("Groove");
  for (let i = 181; i < 217; i++) run(i / 30, { ...base, air: 0.82, body: 0.83 });
  expect(run(7.24, { ...base, air: 0.82, body: 0.83 })).toBe("Build");
  expect(run(7.3, { ...base, bass: 0.94 })).toBe("Drop");
  expect(run(1)).toBe("Intro");
  expect(run(54)).toBe("Outro");
  expect(a.read("", 0, 0, false, quietStage).part).toBe("Standby");
});
it("keeps distance gain within the listener volume limit", () => {
  expect(distanceGain(0, -9)).toBe(1);
  expect(distanceGain(0, 9)).toBeLessThan(distanceGain(0, 2));
  expect(distanceGain(15, 9)).toBeGreaterThan(0);
});
