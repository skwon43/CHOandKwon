import {
  Color,
  Group,
  Mesh,
  MeshStandardMaterial,
  type Object3D,
  SphereGeometry,
} from "three";

import { appearanceFor } from "./world-show";

// Independent visual choices, unrelated to any account or identity attributes.
const tones = [
  "#593727",
  "#81503a",
  "#ac7050",
  "#c98c64",
  "#d8a77e",
  "#e7b69d",
  "#f3cbb2",
  "#704632",
];
const hair = ["#201919", "#42251b", "#9e522e", "#d2aa72", "#191620", "#322320"];
const source = new Color("#583828");
const multipliers = tones.map((hex) => {
  const c = new Color(hex);
  return new Color(c.r / source.r, c.g / source.g, c.b / source.b);
});

export { appearanceFor };
export function skinTint(seed: number) {
  return multipliers[appearanceFor(seed).tone];
}
export function isSkin(name: string) {
  return name === "B03_Skin_WarmBrown";
}

export function createAppearanceKit() {
  const materials = new Map<string, MeshStandardMaterial>();
  const originals = new WeakMap<MeshStandardMaterial, MeshStandardMaterial>();
  const curl = new SphereGeometry(1, 32, 22);
  const v = curl.attributes.position;
  for (let i = 0; i < v.count; i++) {
    const x = v.getX(i),
      y = v.getY(i),
      z = v.getZ(i);
    const r = 1 + 0.048 * Math.sin(x * 18 + y * 19) * Math.cos(z * 24 - x * 16);
    v.setXYZ(i, x * r, y * r, z * r);
  }
  curl.computeVertexNormals();
  return {
    apply(rig: Object3D, seed: number) {
      const style = appearanceFor(seed);
      const head = rig.getObjectByName("head");
      head?.getObjectByName("Club hair")?.removeFromParent();
      rig.traverse((obj) => {
        if (!(obj instanceof Mesh) || !(obj.material instanceof MeshStandardMaterial))
          return;
        const original = originals.get(obj.material) ?? obj.material;
        const skin = isSkin(original.name);
        if (!skin && !original.name.includes("Dark Curl and Temple Fade")) return;
        const key = `${original.uuid}:${skin ? style.tone : style.hair}`;
        let variant = materials.get(key);
        if (!variant) {
          variant = original.clone();
          if (skin) {
            variant.color.multiply(skinTint(seed));
            variant.roughness = 0.72;
          } else {
            variant.color.set(hair[style.hair]);
            variant.roughness = 0.84;
          }
          originals.set(variant, original);
          materials.set(key, variant);
        }
        obj.material = variant;
      });
      if (!head) return;
      const widths = [1, 0.94, 1.065, 0.97];
      head.scale.set(widths[style.shape], 1.01 - (widths[style.shape] - 1) * 0.65, 1);
      if (!style.cut || head.getObjectByName("Club headwear")) return;
      const locks = new Group();
      locks.name = "Club hair";
      head.add(locks);
      const shade = hair[style.hair];
      let mat = materials.get(shade);
      if (!mat) {
        mat = new MeshStandardMaterial({ color: shade, roughness: 0.95 });
        materials.set(shade, mat);
      }
      function lock(y: number, z: number, w: number, h: number, d: number) {
        const mesh = new Mesh(curl, mat);
        mesh.scale.set(w, h, d);
        mesh.position.set(0, y, z);
        locks.add(mesh);
      }
      if (style.cut === 1) lock(0.127, -0.024, 0.129, 0.116, 0.137);
      else if (style.cut === 2) lock(0.16, -0.105, 0.076, 0.071, 0.077);
      else {
        lock(0.095, -0.1, 0.064, 0.055, 0.065);
        lock(-0.023, -0.142, 0.052, 0.136, 0.053);
      }
    },
    dispose() {
      curl.dispose();
      for (const material of materials.values()) material.dispose();
      materials.clear();
    },
  };
}
