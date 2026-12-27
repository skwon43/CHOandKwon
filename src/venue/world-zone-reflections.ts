import {
  Box3,
  Color,
  CubeTexture,
  EquirectangularReflectionMapping,
  HalfFloatType,
  type HemisphereLight,
  InstancedMesh,
  LinearSRGBColorSpace,
  type Material,
  Mesh,
  MeshStandardMaterial,
  type Object3D,
  OrthographicCamera,
  PlaneGeometry,
  PMREMGenerator,
  Scene,
  ShaderMaterial,
  SRGBColorSpace,
  type Texture,
  TextureLoader,
  Vector3,
  type WebGLRenderer,
  WebGLRenderTarget,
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
const mix = {
  stage: [0.16, 0.59],
  hall: [0.18, 0.48],
  lounge: [0.2, 0.65],
  bar: [0.12, 0.48],
} as const;

function zoneAt(x: number, z: number): Zone {
  if (x > 8.5 && z > 9.4) return "bar";
  if (Math.abs(x) > 7.75) return "lounge";
  if (z < -6.6) return "stage";
  return "hall";
}

function filterProbes(
  renderer: WebGLRenderer,
  room: CubeTexture,
  sources: { zone: Zone; texture: Texture }[],
) {
  const generator = new PMREMGenerator(renderer);
  const panorama = new WebGLRenderTarget(256, 128, {
    type: HalfFloatType,
    colorSpace: LinearSRGBColorSpace,
    depthBuffer: false,
  });
  panorama.texture.mapping = EquirectangularReflectionMapping;
  const geometry = new PlaneGeometry(2, 2);
  const shader = new ShaderMaterial({
    uniforms: {
      neutral: { value: room },
      local: { value: room },
      gain: { value: [0, 0] },
    },
    vertexShader: `varying vec2 uvSample;
      void main() { uvSample = uv; gl_Position = vec4(position.xy, 0.0, 1.0); }`,
    fragmentShader: `uniform samplerCube neutral;
      uniform sampler2D local;
      uniform vec2 gain;
      varying vec2 uvSample;
      void main() {
        float longitude = (uvSample.x - 0.5) * 6.283185307;
        float latitude = (uvSample.y - 0.5) * 3.141592654;
        vec3 direction = vec3(cos(longitude) * cos(latitude), sin(latitude), sin(longitude) * cos(latitude));
        vec3 radiance = textureCube(neutral, direction).rgb * gain.x + texture2D(local, uvSample).rgb * gain.y;
        gl_FragColor = vec4(radiance, 1.0);
      }`,
    depthTest: false,
    depthWrite: false,
    toneMapped: false,
  });
  const pass = new Scene();
  const mesh = new Mesh(geometry, shader);
  mesh.frustumCulled = false;
  pass.add(mesh);
  const camera = new OrthographicCamera(-1, 1, 1, -1, 0, 1);
  const old = renderer.getRenderTarget();
  const targets = new Map<Zone, WebGLRenderTarget>();
  try {
    for (const { zone, texture } of sources) {
      // Filter the composed linear panorama into the driver's native PMREM format.
      // The source room is already a filtered cube, not a flat image.
      shader.uniforms.local.value = texture;
      shader.uniforms.gain.value = mix[zone];
      renderer.setRenderTarget(panorama);
      renderer.render(pass, camera);
      targets.set(zone, generator.fromEquirectangular(panorama.texture));
    }
    return targets;
  } catch (error) {
    for (const target of targets.values()) target.dispose();
    throw error;
  } finally {
    renderer.setRenderTarget(old);
    panorama.dispose();
    generator.dispose();
    geometry.dispose();
    shader.dispose();
  }
}

export async function createWorldZoneReflections(
  root: Object3D,
  renderer: WebGLRenderer,
  roomEnvironment: Texture,
  avatarSky: HemisphereLight,
  signal: AbortSignal,
  paths: Record<Zone, string>,
) {
  if (!(roomEnvironment instanceof CubeTexture)) return null;
  const loaded = await Promise.allSettled(
    venueProbeZones.map(async (zone) => {
      const response = await fetch(paths[zone], { signal });
      if (!response.ok) throw new Error(`Could not load the ${zone} reflection probe.`);
      const url = URL.createObjectURL(await response.blob());
      const texture = await new TextureLoader()
        .loadAsync(url)
        .finally(() => URL.revokeObjectURL(url));
      texture.mapping = EquirectangularReflectionMapping;
      texture.colorSpace = SRGBColorSpace;
      return { zone, texture };
    }),
  );
  const sources = loaded.flatMap((result) =>
    result.status === "fulfilled" ? [result.value] : [],
  );
  if (signal.aborted || sources.length !== venueProbeZones.length) {
    for (const { texture } of sources) texture.dispose();
    signal.throwIfAborted();
    return null;
  }

  let targets: Map<Zone, WebGLRenderTarget>;
  try {
    targets = filterProbes(renderer, roomEnvironment, sources);
  } finally {
    for (const { texture } of sources) texture.dispose();
  }

  const box = new Box3();
  const center = new Vector3();
  const surfaces: {
    material: MeshStandardMaterial;
    zone: Zone;
    floor: boolean;
    map: Texture | null;
    intensity: number;
  }[] = [];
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
      if (
        !(source instanceof MeshStandardMaterial) ||
        source.transparent ||
        /concrete|paint|shadow|grille|LED|opal|diffuser/i.test(source.name)
      )
        return source;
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
      surfaces.push({
        material,
        zone,
        floor,
        map: source.envMap,
        intensity: source.envMapIntensity,
      });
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
          const localized = active && (!surface.floor || (floor && quality === "high"));
          surface.material.envMap = localized
            ? (targets.get(surface.zone)?.texture ?? surface.map)
            : surface.map;
          surface.material.envMapIntensity = localized
            ? quality === "high"
              ? 1
              : 0.78
            : surface.intensity;
          surface.material.needsUpdate = true;
        }
      }
      avatarSky.color.lerp(
        active ? ambient[zoneAt(x, z)] : ambient.hall,
        1 - Math.exp(-elapsed * 3.5),
      );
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
