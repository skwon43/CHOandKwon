import { it, expect } from "vitest";
import {
  readVocalSettings,
  vocalPreferenceKey,
} from "../src/showcase/vocal-preferences";
import { vocalPresets } from "../src/showcase/live-vocal-chain";
it("only restores valid user adjustments, never a device, a track or mic consent", async () => {
  const valid = { ...vocalPresets.warm, preset: "custom", inputGainDb: 5 };
  expect(
    readVocalSettings(JSON.stringify({ ...valid, deviceId: "x", broadcast: true })),
  ).toEqual(valid);
  for (const raw of [
    null,
    "{",
    '{"preset":"__proto__"}',
    JSON.stringify({ ...valid, inputGainDb: 99 }),
    JSON.stringify({ ...valid, echoCancellation: 0 }),
  ])
    expect(readVocalSettings(raw)).toEqual(vocalPresets.natural);
  expect(await vocalPreferenceKey("a")).not.toBe(await vocalPreferenceKey("b"));
});
