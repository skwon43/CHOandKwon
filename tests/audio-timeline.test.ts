import { readFileSync } from "node:fs";
import { describe, expect, test } from "vitest";
import { getDemoSession } from "../src/audio/demo-session";
import { getPositionGap, getSharedPosition, sampleClock } from "../src/audio/timeline";

const session = { ...getDemoSession(), startedAtMs: 1_000, serverTimeMs: 11_000 };

describe("shared audio timeline", () => {
  test("advances from server time at the local request midpoint", () => {
    const sample = sampleClock(session, 400, 600);

    expect(getSharedPosition(sample, 600)).toBeCloseTo(10.1);
    expect(getSharedPosition(sample, 1_500)).toBeCloseTo(11);
  });

  test("keeps clients aligned when one waits for the server to read the session", () => {
    const fast = sampleClock(session, 400, 600);
    const delayed = sampleClock(session, 400, 1_800, 1_200);

    expect(delayed.roundTripMs).toBe(200);
    expect(getSharedPosition(delayed, 1_800)).toBeCloseTo(11.3);
    expect(getSharedPosition(delayed, 1_800)).toBe(getSharedPosition(fast, 1_800));
  });

  test("does not derive negative transit time from server timing", () => {
    expect(sampleClock(session, 400, 600, 205)).toMatchObject({
      clientMidpointMs: 400,
      roundTripMs: 0,
    });
    expect(sampleClock(session, 400, 600, Number.NaN)).toEqual(
      sampleClock(session, 400, 600),
    );
  });

  test("clamps pre-start positions and wraps at the end of the repeated track", () => {
    const sample = sampleClock(session, 0, 0);

    expect(getSharedPosition(sample, -10_100)).toBe(0);
    expect(getSharedPosition(sample, 38_000)).toBe(0);
    expect(getSharedPosition(sample, 38_250)).toBe(0.25);
  });

  test("does not wrap an individual showcase performance after its duration", () => {
    const sample = sampleClock({ ...session, loop: false }, 0, 0);

    expect(getSharedPosition(sample, 38_000)).toBe(session.track.durationSeconds);
  });

  test("measures the shortest gap across the repeat boundary", () => {
    expect(getPositionGap(47.9, 0.1, 48)).toBeCloseTo(0.2);
    expect(getPositionGap(0.1, 47.9, 48)).toBeCloseTo(0.2);
    expect(getPositionGap(12.3, 10, 48)).toBeCloseTo(2.3);
  });

  test("keeps one shared start and track while sampling server time", () => {
    const first = getDemoSession();
    const second = getDemoSession();

    expect(first.startedAtMs).toBe(second.startedAtMs);
    expect(first.track).toEqual(second.track);
    expect(first.serverTimeMs).toBeGreaterThanOrEqual(first.startedAtMs);
    expect(second.serverTimeMs).toBeGreaterThanOrEqual(first.serverTimeMs);
  });

  test("matches the server duration to the actual PCM fixture", () => {
    const { track } = getDemoSession();
    const wave = readFileSync(new URL(`../public${track.src}`, import.meta.url));

    expect(wave.toString("ascii", 0, 4)).toBe("RIFF");
    expect(wave.toString("ascii", 8, 12)).toBe("WAVE");
    expect(wave.readUInt16LE(20)).toBe(1);
    expect(wave.readUInt32LE(40)).toBe(wave.length - 44);
    expect((wave.length - 44) / wave.readUInt32LE(28)).toBe(track.durationSeconds);
  });
});
