import { Color, Vector3 } from "three";

function look(
  name: string,
  base: string,
  accent: string,
  tint: number[],
  shape: number[],
) {
  return {
    name,
    base: new Color(base),
    accent: new Color(accent),
    tint: new Vector3(...tint),
    shape: new Vector3(...shape),
  };
}

// The first three cues form the live sequence. Keep the previous cool rig for comparison.
const looks = [
  look("Redline", "#ff1511", "#ffb838", [1.08, 0.55, 0.41], [1, 0, 0]),
  look("Acid", "#00e879", "#fff941", [0.62, 1.02, 0.62], [0, 1, 0]),
  look("Halogen", "#ff660c", "#fff3ce", [1.05, 0.87, 0.64], [0, 0, 1]),
  look("Ultraviolet", "#a06aff", "#24d9ff", [0.84, 0.81, 0.98], [0, 0, 0]),
];

export function createClubLook() {
  const base = new Color(),
    accent = new Color(),
    tint = new Vector3(),
    shape = new Vector3();
  let pin = -1;
  let name = looks[0].name;
  function update(seconds: number, reduced: boolean) {
    const t = reduced ? 0 : Math.max(0, seconds);
    const slot = pin >= 0 ? pin : Math.floor(t / 16) % 3;
    const next = pin >= 0 ? pin : (slot + 1) % 3;
    const a = looks[slot],
      b = looks[next];
    const u = Math.max(0, ((t % 16) - 14) / 2);
    const k = u * u * (3 - 2 * u);
    name = k < 0.5 ? a.name : b.name;
    base.copy(a.base).lerp(b.base, k);
    accent.copy(a.accent).lerp(b.accent, k);
    tint.lerpVectors(a.tint, b.tint, k);
    shape.lerpVectors(a.shape, b.shape, k);
  }
  update(0, false);
  return {
    base,
    accent,
    tint,
    shape,
    update,
    get name() {
      return name;
    },
    select(value: string) {
      pin = looks.findIndex((item) => item.name === value);
    },
  };
}
export type ClubLook = ReturnType<typeof createClubLook>;
