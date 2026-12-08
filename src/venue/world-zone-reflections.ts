import {
  Box3,
  Color,
  EquirectangularReflectionMapping,
  type HemisphereLight,
  InstancedMesh,
  type Material,
  Mesh,
  MeshStandardMaterial,
  type Object3D,
  PMREMGenerator,
  SRGBColorSpace,
  type Texture,
  TextureLoader,
  Vector3,
  type WebGLRenderer,
} from "three";
import type { StudioQuality } from "../../docs/world-02-a/studio/quality";

export const venueProbeZones = ["stage", "hall", "lounge", "bar"] as const;
type Zone = (typeof venueProbeZones)[number];

const ambient = {
  stage: new Color("#b6c0f5"),
  hall: new Color("#c3d4f4"),
  lounge: new Color("#f4c4a0"),
  bar: new Color("#f6c59c"),
};
const strength = { stage: 0.84, hall: 0.58, lounge: 0.92, bar: 0.82 };

function zoneAt(x: number, z: number): Zone {
  if (x > 8.5 && z > 9.4) return "bar";
  if (Math.abs(x) > 7.75) return "lounge";
  if (z < -6.6) return "stage";
  return "hall";
}

export async function createWorldZoneReflections(
  root: Object3D,
  renderer: WebGLRenderer,
  avatarSky: HemisphereLight,
  signal: AbortSignal,
  paths: Record<Zone, string>,
) {
  const loaded = await Promise.allSettled(venueProbeZones.map(async (zone) => {
    const response = await fetch(paths[zone], { signal });
    if (!response.ok) throw new Error(`Could not load the ${zone} reflection probe.`);
    const url = URL.createObjectURL(await response.blob());
    const texture = await new TextureLoader().loadAsync(url).finally(() => URL.revokeObjectURL(url));
    texture.mapping = EquirectangularReflectionMapping;
    texture.colorSpace = SRGBColorSpace;
    return { zone, texture };
  }));
  const sources = loaded.flatMap((result) => result.status === "fulfilled" ? [result.value] : []);
  if (signal.aborted || sources.length !== venueProbeZones.length) {
    for (const { texture } of sources) texture.dispose();
    signal.throwIfAborted();
    return null;
  }

  const generator = new PMREMGenerator(renderer);
  const targets = new Map(sources.map(({ zone, texture }) => [zone, generator.fromEquirectangular(texture)]));
  generator.dispose();
  for (const { texture } of sources) texture.dispose();

  const box = new Box3();
  const center = new Vector3();
  const surfaces: { material: MeshStandardMaterial; zone: Zone; floor: boolean; map: Texture | null; intensity: number }[] = [];
  const variants = new Map<MeshStandardMaterial, Map<string, MeshStandardMaterial>>();
  const edit: { mesh: Mesh; original: Mesh["material"] }[] = [];

  root.updateWorldMatrix(true, true);
  root.traverseVisible((mesh) => {
    if (!(mesh instanceof Mesh)) return;
    const name = String(mesh.userData.name ?? mesh.name);
    if (/Collider_|Marker_|LED|Screen|bounce card/i.test(name)) return;
    const bounded = mesh instanceof InstancedMesh ? mesh : mesh.geometry;
    if (!bounded.boundingBox) bounded.computeBoundingBox();
    const bounds = bounded.boundingBox;
    if (!bounds) return;
    box.copy(bounds).applyMatrix4(mesh.matrixWorld).getCenter(center);
    const zone = zoneAt(center.x, center.z);
    const original = mesh.material;
    function variant(source: Material): Material {
      if (!(source instanceof MeshStandardMaterial) || source.transparent ||
          /concrete|paint|shadow|grille|LED|opal|diffuser/i.test(source.name)) return source;
      const floor = /Honed charcoal slab/.test(source.name);
      const key = `${zone}:${floor}`;
      let existing = variants.get(source);
      if (!existing) {
        existing = new Map();
        variants.set(source, existing);
      }
      const shared = existing.get(key);
      if (shared) return shared;
      const material = source.clone();
      material.onBeforeCompile = source.onBeforeCompile;
      material.customProgramCacheKey = source.customProgramCacheKey;
      existing.set(key, material);
      surfaces.push({ material, zone, floor, map: source.envMap, intensity: source.envMapIntensity });
      return material;
    }
    const next = Array.isArray(original) ? original.map(variant) : variant(original);
    if (next === original) return;
    edit.push({ mesh, original });
    mesh.material = next;
  });

  let current = "";
  let probes = true;
  let floor = true;
  let active = false;
  return {
    setPreview(probeValue?: boolean, floorValue?: boolean) {
      probes = probeValue ?? true;
      floor = floorValue ?? true;
      current = "";
    },
    update(quality: StudioQuality, x: number, z: number, elapsed: number) {
      active = probes && quality !== "low";
      const key = `${active}:${floor}:${quality}`;
      if (key !== current) {
        current = key;
        for (const surface of surfaces) {
          const localized = active && (!surface.floor || floor && quality === "high");
          surface.material.envMap = localized ? targets.get(surface.zone)?.texture ?? surface.map : surface.map;
          surface.material.envMapIntensity = localized ? strength[surface.zone] : surface.intensity;
          surface.material.needsUpdate = true;
        }
      }
      avatarSky.color.lerp(active ? ambient[zoneAt(x, z)] : ambient.hall, 1 - Math.exp(-elapsed * 3.5));
    },
    read() {
      return { active, floor, zones: targets.size, materials: surfaces.length };
    },
    dispose() {
      for (const { mesh, original } of edit) mesh.material = original;
      for (const { material } of surfaces) material.dispose();
      for (const target of targets.values()) target.dispose();
    },
  };
}
