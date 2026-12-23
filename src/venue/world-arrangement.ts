import { type MusicLevels, quietStage } from "./world-music";
export type Passage =
  | "Standby"
  | "Intro"
  | "Groove"
  | "Build"
  | "Drop"
  | "Break"
  | "Outro";
export function createArrangement() {
  let previous = -1,
    fast = 0,
    slow = 0,
    low = 0,
    pressure = 0,
    release = 0,
    peak = -10;
  let track = "";
  const result = { part: "Standby" as Passage, drive: 1, swell: 0, hit: 0 };
  return {
    read(
      id: string,
      t: number,
      duration: number,
      live: boolean,
      levels: MusicLevels,
      drops?: number[],
    ) {
      const energy = levels.bass * 0.57 + levels.body * 0.32 + levels.air * 0.11;
      const reset =
        track !== id ||
        previous < 0 ||
        previous > t ||
        t - previous > 0.65 ||
        !live ||
        levels === quietStage;
      const dt = reset ? 0 : t - previous;
      track = id;
      previous = t;
      if (reset) {
        fast = slow = energy;
        low = levels.bass;
        pressure = release = 0;
        peak = -10;
      }
      fast += (energy - fast) * (1 - Math.exp(-dt * 5));
      slow += (energy - slow) * (1 - Math.exp(-dt * 0.41));
      low += (levels.bass - low) * (1 - Math.exp(-dt * 1.7));
      const rising = fast > slow + 0.06 && levels.air + levels.body > 0.4;
      pressure = Math.min(1, Math.max(0, pressure + (rising ? 1.6 : -0.7) * dt));
      if (
        t > 4 &&
        t - peak > 5 &&
        levels.bass > 0.47 &&
        levels.bass > low + 0.18 &&
        (pressure > 0.35 || fast > slow + 0.09)
      )
        peak = t;
      release = Math.max(0, 1 - (t - peak) / 2.35);
      let anticipation = 0;
      if (live && drops)
        for (const drop of drops) {
          if (t >= drop - 3 && t < drop) anticipation = (3 + t - drop) / 3;
          if (t >= drop && t < drop + 2)
            release = Math.max(release, 1 - (t - drop) / 2);
        }
      const end =
        live && duration > 14 ? Math.min(1, Math.max(0, 1 - (duration - t) / 4)) : 0;
      result.part = !live
        ? "Standby"
        : t < 3.4
          ? "Intro"
          : end > 0
            ? "Outro"
            : release > 0
              ? "Drop"
              : pressure > 0.32 || anticipation > 0.05
                ? "Build"
                : fast < slow * 0.61 && slow > 0.14
                  ? "Break"
                  : "Groove";
      result.hit = release * (1 - end);
      result.swell = Math.max(anticipation, pressure) * (1 - end);
      result.drive =
        (1 + 0.31 * result.hit + 0.13 * result.swell - 0.41 * end) *
        (result.part === "Break" ? 0.7 : 1);
      return result;
    },
  };
}
export type Arrangement = ReturnType<ReturnType<typeof createArrangement>["read"]>;
