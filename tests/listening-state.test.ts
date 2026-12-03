import { describe, expect, it } from "vitest";
import { getDemoSession } from "../src/audio/demo-session";
import { idleListening, transitionListening } from "../src/audio/listening-state";
import { getPositionGap, isSamePlaybackRun } from "../src/audio/timeline";

describe("persistent listening intent", () => {
  it("only starts after an explicit command and waits across an empty stage", () => {
    expect(transitionListening(idleListening, "playing")).toBe(idleListening);
    const waiting = transitionListening(
      transitionListening(idleListening, "begin"),
      "waiting",
    );
    expect(waiting).toEqual({ intent: "play", playback: "waiting" });
    expect(transitionListening(waiting, "playing")).toEqual({
      intent: "play",
      playback: "playing",
    });
  });

  it("retains personal pause across reconnection and performance changes", () => {
    const paused = transitionListening(
      transitionListening(idleListening, "begin"),
      "pause",
    );
    expect(paused).toEqual({ intent: "pause", playback: "paused" });
    for (const event of ["connect", "waiting", "playing", "buffering"] as const) {
      expect(transitionListening(paused, event)).toBe(paused);
    }
    expect(transitionListening(paused, "begin")).toEqual({
      intent: "play",
      playback: "joining",
    });
  });

  it("offers a manual retry after autoplay rejection without replaying from server events", () => {
    const blocked = transitionListening(
      transitionListening(idleListening, "begin"),
      "blocked",
    );
    expect(blocked).toEqual({ intent: "pause", playback: "blocked" });
    expect(transitionListening(blocked, "connect")).toBe(blocked);
    expect(transitionListening(blocked, "playing")).toBe(blocked);
    expect(transitionListening(blocked, "begin").intent).toBe("play");
  });

  it("ends consent and ignores late buffering or playing callbacks", () => {
    const stopped = transitionListening(
      transitionListening(idleListening, "begin"),
      "end",
    );
    expect(stopped).toBe(idleListening);
    expect(transitionListening(stopped, "buffering")).toBe(idleListening);
    expect(transitionListening(stopped, "playing")).toBe(idleListening);
  });
});

describe("persistent playback clock identity", () => {
  const session = { ...getDemoSession(), loop: false };

  it("does not reset one performance for a fresh clock observation", () => {
    expect(
      isSamePlaybackRun(session, {
        ...session,
        serverTimeMs: session.serverTimeMs + 1000,
      }),
    ).toBe(true);
  });

  it("treats another performance or start time as new, even with identical source", () => {
    expect(
      isSamePlaybackRun(session, {
        ...session,
        startedAtMs: session.startedAtMs + 1000,
      }),
    ).toBe(false);
    expect(
      isSamePlaybackRun(session, {
        ...session,
        track: { ...session.track, id: "repeat-performance" },
      }),
    ).toBe(false);
  });

  it("measures showcase drift linearly and demo drift over the repeat boundary", () => {
    expect(getPositionGap(47.9, 0.1, 48, false)).toBeCloseTo(47.8);
    expect(getPositionGap(47.9, 0.1, 48, true)).toBeCloseTo(0.2);
  });
});
