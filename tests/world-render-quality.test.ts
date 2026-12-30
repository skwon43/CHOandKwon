import { describe, expect, it } from "vitest";
import {
  createAutoWorldResolution,
  WORLD_RENDER_SCALES,
  worldRenderScale,
  worldScenePixelRatio,
} from "../src/venue/world-render-quality";

function playback() {
  let time = 0;
  const controller = createAutoWorldResolution();
  controller.frame(time);
  return {
    controller,
    frames(duration: number, interval: number) {
      for (let elapsed = 0; elapsed < duration; elapsed += interval) {
        time += interval;
        controller.frame(time);
      }
      return controller.scale;
    },
    reset() {
      controller.reset(time);
    },
  };
}

describe("world scene resolution", () => {
  it("keeps the preset scales and caps pixel density before scaling the scene", () => {
    expect(worldRenderScale("high")).toBe(1);
    expect(worldRenderScale("balanced")).toBe(0.65);
    expect(worldRenderScale("low")).toBe(0.5);
    expect(worldRenderScale("auto")).toBe(0.65);
    expect(worldScenePixelRatio("high", 2)).toBe(1.5);
    expect(worldScenePixelRatio("balanced", 2)).toBe(0.65);
    expect(worldScenePixelRatio("low", 2)).toBe(0.5);
    expect(worldScenePixelRatio("auto", 2, 0.85)).toBe(0.85);
    expect(worldScenePixelRatio("high", 2, 0.5)).toBe(0.75);
    expect(worldScenePixelRatio("high", 0.75)).toBe(0.75);
  });

  it("keeps a reduced AUTO scale across Lite but remeasures before upgrading", () => {
    const run = playback();
    const previous = run.frames(5200, 35);
    expect(previous).toBe(0.5);
    const resumed = createAutoWorldResolution(previous);
    expect(resumed.scale).toBe(0.5);
    for (let t = 0; t < 3200; t += 16) resumed.frame(t);
    expect(resumed.scale).toBe(0.5);
    for (let t = 3200; t < 4800; t += 16) resumed.frame(t);
    expect(resumed.scale).toBe(0.65);
    expect(createAutoWorldResolution(1).scale).toBe(0.65);
  });

  it("starts balanced and only upgrades one step through the bounded levels", () => {
    const run = playback();
    expect(run.frames(3200, 16)).toBe(0.65);
    expect(run.frames(1200, 16)).toBe(0.75);
    expect(run.frames(1000, 16)).toBe(0.75);
    expect(run.frames(2400, 16)).toBe(0.85);
    expect(run.frames(3400, 16)).toBe(1);
    expect(run.frames(8000, 16)).toBe(WORLD_RENDER_SCALES.at(-1));
  });

  it("ignores a frame spike and scales down after sustained slow windows", () => {
    const run = playback();
    expect(run.frames(1800, 17.4)).toBe(0.65);
    expect(run.frames(160, 160)).toBe(0.65);
    expect(run.frames(1800, 17.4)).toBe(0.65);
    expect(run.frames(800, 28)).toBe(0.65);
    expect(run.frames(2200, 28)).toBe(0.5);
    expect(run.frames(10000, 36)).toBe(WORLD_RENDER_SCALES[0]);
  });

  it("reduces resolution when repeated drops lower average FPS but leave p90 fast", () => {
    const controller = createAutoWorldResolution();
    let now = 0;
    controller.frame(now);
    for (let frame = 1; now < 4500; frame += 1) {
      now += frame % 16 === 0 ? 80 : 16;
      controller.frame(now);
    }
    expect(controller.scale).toBe(0.5);
  });

  it("reverts a failed upgrade and avoids repeatedly probing it", () => {
    const run = playback();
    expect(run.frames(4400, 16)).toBe(0.75);
    expect(run.frames(1000, 27)).toBe(0.75);
    expect(run.frames(2200, 27)).toBe(0.65);
    expect(run.frames(15000, 16)).toBe(0.65);
    run.reset();
    expect(run.frames(12000, 16)).toBe(0.65);
  });

  it("clears interrupted samples after resize or a hidden tab", () => {
    const run = playback();
    expect(run.frames(2350, 30)).toBe(0.65);
    run.reset();
    expect(run.frames(2600, 30)).toBe(0.65);
    expect(run.frames(30000, 30000)).toBe(0.65);
    expect(run.frames(2600, 30)).toBe(0.65);
    expect(run.frames(700, 30)).toBe(0.5);
  });
});
