import { Object3D, PerspectiveCamera, Vector3 } from "three";
import { expect, it, vi } from "vitest";
import plan from "../public/world/art-03/club_plan.json";
import { suggestCues } from "../src/venue/world-arrangement";
import { centerCrop, createCapture } from "../src/venue/world-capture";
import { createCrowdResponse, responseWeight } from "../src/venue/world-dance";
import { concertShot, createDirector } from "../src/venue/world-director";
import { createHighFrameBudget } from "../src/venue/world-high-budget";
import {
  emptyWorldRoom,
  updateWorldRoom,
  type WorldMessage,
} from "../src/venue/world-room";
import { advanceProgram, changeDesk } from "../src/venue/world-show";

it("brings the artist to the public-facing mark once and releases the stage at show end", () => {
  const state = emptyWorldRoom(),
    connectionId = "47a62adc-f240-40f5-8e6e-217100534500";
  let now = 1000;
  const send = (
    live: boolean,
    message: WorldMessage = { connectionId, type: "sync" },
  ) => {
    now += 250;
    return updateWorldRoom({
      state,
      identity: { publicId: "s", displayName: "Singer" },
      eventId: "e",
      mode: "local",
      message,
      now,
      role: live ? "performer" : "audience",
      performanceId: live ? "a" : undefined,
    }).snapshot.guests[0];
  };
  expect(send(false, { connectionId, type: "join" }).floor).toBe(0);
  expect(send(true)).toMatchObject({ floor: 0.75, y: 8.54, heading: Math.PI });
  const move = send(true, {
    connectionId,
    type: "sync",
    pose: { x: 0.42, y: 8.54, heading: Math.PI, clip: "Walk" },
  });
  expect(move.x).toBeCloseTo(0.42);
  expect(send(true).x).toBeCloseTo(0.42);
  expect(send(false).floor).toBe(0);
  expect(
    send(true, { connectionId: "47a62adc-f240-40f5-8e6e-217100534501", type: "join" })
      .floor,
  ).toBe(0.75);
});
it("frames the stage and avoids cuts with reduced motion", () => {
  expect([0, 4, 8, 12, 16].map((t) => concertShot("cinema", t, false, true))).toEqual([
    "portrait",
    "stage",
    "shoulder",
    "crane",
    "portrait",
  ]);
  expect(concertShot("cinema", 8, true, true)).toBe("stage");
  expect(concertShot("cinema", 0, false, false)).toBe("stage");
  const director = createDirector(),
    view = new PerspectiveCamera();
  for (let i = 0; i < 16; i++) {
    director.frame(
      view,
      plan,
      "cinema",
      i,
      false,
      true,
      new Vector3(0, 0.75, -8.54),
      0.016,
    );
    expect(view.position.toArray().every(Number.isFinite)).toBe(true);
    if (i === 8) expect(view.position.z).toBeLessThan(-8.54);
    if (i === 0) expect(view.position.z).toBeGreaterThan(-8.54);
  }
});
it("uses shared effect times and resets all temporary commands", () => {
  const desk = changeDesk(undefined, "s", "Phones", 1000);
  const next = advanceProgram(
    {
      ...desk,
      program: {
        bpm: 120,
        offset: 0,
        drops: [],
        cues: [
          { at: 3, action: "Confetti" },
          { at: 6, action: "Glitch" },
        ],
      },
    },
    1000,
    7800,
  );
  expect(next).toMatchObject({ phones: true, confettiAt: 4000, glitchAt: 7000 });
  const reset = changeDesk(next, "s", "Auto", 9000);
  expect([reset.confettiAt, reset.phones, reset.glitchAt]).toEqual([
    undefined,
    undefined,
    undefined,
  ]);
});
it("keeps authored cues, deduplicates drop times and only drafts future slots", () => {
  const data = {
    bpm: 120,
    offset: 0,
    drops: [5, 8, 30, 30, 51],
    cues: [{ at: 30, action: "Cover" as const }],
  };
  const cues = suggestCues(data, 10, 54);
  expect(cues).toEqual([
    { at: 28, action: "Fog" },
    ...data.cues,
    { at: 49, action: "Spotlight" },
  ]);
  expect(suggestCues({ ...data, cues }, 10, 54)).toEqual(cues);
  expect(data.cues.length).toBe(1);
});
it("paints the first portrait frame before opening the stream and releases a cancelled clip", () => {
  const events: string[] = [];
  const canvas = {
    width: 1440,
    height: 810,
    captureStream: () => {
      events.push("stream");
      return { getTracks: () => [{ stop: () => events.push("release") }] };
    },
    getContext: () => ({ drawImage: () => events.push("paint") }),
  };
  vi.stubGlobal("document", { createElement: () => ({ ...canvas }) });
  vi.stubGlobal(
    "MediaRecorder",
    class {
      state = "recording";
      onstop?: () => void;
      start() {
        events.push("start");
      }
      stop() {
        this.onstop?.();
      }
    },
  );
  try {
    const capture = createCapture(canvas as unknown as HTMLCanvasElement);
    const cancel = vi.fn();
    expect(capture.clip(true, cancel)).toBe(true);
    expect(events).toEqual([]);
    capture.frame();
    expect(events).toEqual(["paint", "stream", "start"]);
    expect(capture.clip(true)).toBe(false);
    capture.dispose();
    capture.dispose();
    expect(cancel).toHaveBeenCalledTimes(1);
    expect(events.at(-1)).toBe("release");
    expect(capture.clip()).toBe(false);
  } finally {
    vi.unstubAllGlobals();
  }
});

it("crops tall and wide canvases without stretching or including the DOM", () => {
  for (const [width, height] of [
    [1440, 810],
    [320, 720],
    [900, 1600],
  ]) {
    const c = centerCrop(width, height);
    expect(c.w / c.h).toBeCloseTo(9 / 16);
    expect(c.x * 2 + c.w).toBeCloseTo(width);
    expect(c.y * 2 + c.h).toBeCloseTo(height);
  }
});
it("brings both palms together even during an asymmetric dance and restores the rig", () => {
  const root = new Object3D();
  root.rotation.y = 1.8;
  const arms = ["l", "r"].map((s, i) => {
    const upper = new Object3D(),
      lower = new Object3D(),
      hand = new Object3D();
    upper.name = `upperarm_${s}`;
    lower.name = `lowerarm_${s}`;
    hand.name = `hand_${s}`;
    root.add(upper);
    upper.add(lower);
    lower.add(hand);
    upper.position.set(i ? 0.19 : -0.19, 1.4, 0);
    lower.position.y = -0.26;
    hand.position.y = -0.35;
    upper.rotation.x = i ? 2.4 : 0.25;
    return { upper, hand, prior: upper.quaternion.clone() };
  });
  const response = createCrowdResponse(root, 0);
  response.pose(0, 1.5 / 2.6, "clap", 0);
  const gap = arms[0].hand
    .getWorldPosition(new Vector3())
    .distanceTo(arms[1].hand.getWorldPosition(new Vector3()));
  expect(gap).toBeLessThan(0.09);
  response.reset();
  for (const { upper, prior } of arms)
    expect(upper.quaternion.equals(prior)).toBe(true);
});

it("bounds the crowd response envelope and varies start times", () => {
  expect(responseWeight(-1, 0)).toBe(0);
  expect(responseWeight(0.1, 0)).not.toBe(responseWeight(0.1, 768));
  expect(responseWeight(1, 768)).toBe(1);
  expect(responseWeight(2.4, 768)).toBe(0);
});
it("scales down a persistent 35fps high scene but holds stable 45fps", () => {
  const b = createHighFrameBudget();
  for (let i = 0; i < 200; i++) b.frame(1000 / 45);
  expect(b.scale).toBe(1);
  for (let i = 0; i < 80; i++) b.frame(1000 / 35);
  expect(b.scale).toBe(0.85);
  const adaptive = createHighFrameBudget(true);
  for (let i = 0; i < 430; i++) adaptive.frame(1000 / 35);
  expect(adaptive.scale).toBe(0.65);
});
