import {
  type Camera,
  Color,
  InstancedMesh,
  Light,
  type Material,
  Mesh,
  MeshBasicMaterial,
  MeshStandardMaterial,
  NoToneMapping,
  type Object3D,
  type Scene,
  ShaderChunk,
  type Texture,
  type WebGLRenderer,
} from "three";

const pilot =
  /WestSofa3|WestTable3|West lounge|Walk_WestDeck|Walk_WestSeatingRibbon|Solid_OuterWest|Walk_Main/i;
const nameOf = (object: Object3D) => String(object.userData.name ?? object.name);

export type WorldRenderReview = {
  baseColorOnly?: boolean;
  lightmap?: boolean;
  environment?: "off" | "diffuse" | "specular";
  directLights?: boolean;
  emissive?: boolean;
  transparent?: boolean;
  toneMapping?: boolean;
  avatars?: boolean;
  freezeAnimations?: boolean;
};

export function readWorldRenderReview(value: unknown): WorldRenderReview | null {
  if (!value || typeof value !== "object") return null;
  const input = value as WorldRenderReview;
  const review: WorldRenderReview = {};
  for (const key of [
    "baseColorOnly",
    "lightmap",
    "directLights",
    "emissive",
    "transparent",
    "toneMapping",
    "avatars",
    "freezeAnimations",
  ] as const) {
    if (typeof input[key] === "boolean") review[key] = input[key];
  }
  if (
    input.environment === "off" ||
    input.environment === "diffuse" ||
    input.environment === "specular"
  ) {
    review.environment = input.environment;
  }
  return review;
}

function textureDetails(texture: Texture | null) {
  if (!texture) return null;
  const image = texture.image as { width?: number; height?: number } | undefined;
  return {
    name: texture.name,
    colorSpace: texture.colorSpace || "none",
    channel: texture.channel,
    flipY: texture.flipY,
    dimensions: [image?.width, image?.height],
  };
}

export function createWorldLightmapReview(
  root: Object3D,
  scene: Scene,
  renderer: WebGLRenderer,
) {
  const darkness = new Color(0x111111);
  const materialViews = new Map<Material, MeshBasicMaterial>();
  let meshes: Mesh[] | undefined;
  const originals = new Map<Mesh, Mesh["material"]>();
  const hiddenMeshes: Mesh[] = [];
  const variants = new Map<Material, Map<string, Material>>();
  const directLights: Light[] = [];
  root.traverse((object) => {
    if (object instanceof Light) directLights.push(object);
  });
  const initialToneMapping = renderer.toneMapping;

  function restore() {
    for (const [mesh, material] of originals) mesh.material = material;
    for (const mesh of hiddenMeshes) mesh.visible = true;
    originals.clear();
    hiddenMeshes.length = 0;
    renderer.toneMapping = initialToneMapping;
  }

  function compositeMaterial(source: Material, review: WorldRenderReview, key: string) {
    if (!(source instanceof MeshStandardMaterial)) return source;
    let entries = variants.get(source);
    if (!entries) {
      entries = new Map();
      variants.set(source, entries);
    }
    const existing = entries.get(key);
    if (existing) return existing;
    if (review.baseColorOnly) {
      const color = new MeshBasicMaterial({
        color: source.color,
        map: source.map,
        vertexColors: source.vertexColors,
        side: source.side,
        transparent: source.transparent,
        opacity: source.opacity,
        alphaTest: source.alphaTest,
        depthWrite: source.depthWrite,
        fog: false,
        toneMapped: false,
      });
      entries.set(key, color);
      return color;
    }
    const material = source.clone();
    if (review.lightmap === false) material.lightMap = null;
    if (review.emissive === false) material.emissiveIntensity = 0;
    // Keep the authored material hook when isolating a lighting term.
    material.onBeforeCompile = (shader, webgl) => {
      source.onBeforeCompile.call(material, shader, webgl);
      if (!review.environment) return;
      let lighting = ShaderChunk.lights_fragment_maps;
      if (review.environment !== "diffuse")
        lighting = lighting.replace(
          "iblIrradiance += getIBLIrradiance( geometryNormal );",
          "",
        );
      if (review.environment !== "specular") {
        lighting = lighting.replace(
          /\b(?:radiance|retroIBLRadiance|clearcoatRadiance)\s*\+=[^;]+;/g,
          "",
        );
      }
      shader.fragmentShader = shader.fragmentShader.replace(
        "#include <lights_fragment_maps>",
        lighting,
      );
    };
    material.customProgramCacheKey = () => source.customProgramCacheKey() + key;
    entries.set(key, material);
    return material;
  }

  function materialView(material: Material) {
    const previous = materialViews.get(material);
    if (previous) return previous;
    const lightMap =
      material instanceof MeshStandardMaterial ? material.lightMap : null;
    const view = new MeshBasicMaterial({
      color: lightMap ? 0xffffff : 0x202020,
      lightMap,
      // MeshBasic undoes irradiance's PI factor. Show the atlas pixels in sRGB without exposure.
      lightMapIntensity: Math.PI,
      toneMapped: false,
      fog: false,
      side: material.side,
      depthWrite: material.depthWrite,
      transparent: material.transparent,
      opacity: material.opacity,
    });
    materialViews.set(material, view);
    return view;
  }

  return {
    setComposite(review: WorldRenderReview | null) {
      restore();
      if (!review) return;
      if (review.toneMapping === false) renderer.toneMapping = NoToneMapping;
      const changeMaterials =
        review.baseColorOnly ||
        review.lightmap === false ||
        review.emissive === false ||
        review.environment;
      const key = JSON.stringify([
        review.baseColorOnly,
        review.lightmap,
        review.emissive,
        review.environment,
      ]);
      root.traverseVisible((node) => {
        if (!(node instanceof Mesh)) return;
        const entries = Array.isArray(node.material) ? node.material : [node.material];
        if (
          review.transparent === false &&
          entries.some(
            (material) =>
              material instanceof MeshStandardMaterial && material.transparent,
          )
        ) {
          hiddenMeshes.push(node);
          node.visible = false;
        }
        if (
          !changeMaterials ||
          !entries.some((material) => material instanceof MeshStandardMaterial)
        )
          return;
        originals.set(node, node.material);
        node.material = Array.isArray(node.material)
          ? entries.map((m) => compositeMaterial(m, review, key))
          : compositeMaterial(node.material, review, key);
      });
    },
    withoutDirectLights(render: () => void) {
      const active = directLights.filter((light) => light.visible);
      try {
        for (const light of active) light.visible = false;
        render();
      } finally {
        for (const light of active) light.visible = true;
      }
    },
    render(camera: Camera) {
      meshes ??= [];
      if (!meshes.length)
        root.traverseVisible((mesh) => {
          if (mesh instanceof Mesh) meshes?.push(mesh);
        });
      const standard = meshes.map((mesh) => mesh.material);
      const hidden = scene.children.filter((child) => child !== root && child.visible);
      const background = scene.background;
      try {
        scene.background = darkness;
        for (const child of hidden) child.visible = false;
        for (const [index, mesh] of meshes.entries()) {
          const material = standard[index];
          mesh.material = Array.isArray(material)
            ? material.map(materialView)
            : materialView(material);
        }
        renderer.render(scene, camera);
      } finally {
        for (const [index, mesh] of meshes.entries()) mesh.material = standard[index];
        for (const child of hidden) child.visible = true;
        scene.background = background;
      }
    },
    read() {
      const materials: object[] = [];
      const lights: object[] = [];
      let visibleBakedMeshes = 0;
      let bakedMeshesWithoutUv1 = 0;
      let instancedBakedMeshes = 0;
      root.traverse((node) => {
        if (node instanceof Light) {
          lights.push({
            name: nameOf(node),
            type: node.type,
            visible: node.visible,
            intensity: node.intensity,
          });
        }
        if (!(node instanceof Mesh)) return;
        const entries = Array.isArray(node.material) ? node.material : [node.material];
        const uv1 = node.geometry.hasAttribute("uv1");
        const baked = entries.some(
          (material) => material instanceof MeshStandardMaterial && material.lightMap,
        );
        if (baked && node.visible) {
          visibleBakedMeshes += 1;
          if (!uv1) bakedMeshesWithoutUv1 += 1;
          if (node instanceof InstancedMesh) instancedBakedMeshes += 1;
        }
        const owner =
          node.parent && pilot.test(nameOf(node.parent))
            ? nameOf(node.parent)
            : nameOf(node);
        if (!pilot.test(owner)) return;
        for (const material of entries) {
          if (!(material instanceof MeshStandardMaterial)) continue;
          materials.push({
            owner,
            geometry: nameOf(node),
            name: material.name,
            materialType: material.type,
            visible: node.visible,
            instanced: node instanceof InstancedMesh,
            uv1,
            baseColor: material.color.toArray(),
            roughness: material.roughness,
            metalness: material.metalness,
            emissive: material.emissive.toArray(),
            emissiveIntensity: material.emissiveIntensity,
            lightMapIntensity: material.lightMap ? material.lightMapIntensity : null,
            textures: {
              baseColor: textureDetails(material.map),
              normal: textureDetails(material.normalMap),
              roughness: textureDetails(material.roughnessMap),
              metallic: textureDetails(material.metalnessMap),
              emissive: textureDetails(material.emissiveMap),
              lightmap: textureDetails(material.lightMap),
            },
          });
        }
      });
      return {
        materials,
        lights,
        visibleBakedMeshes,
        bakedMeshesWithoutUv1,
        instancedBakedMeshes,
        environmentIntensity: scene.environmentIntensity,
        environment: Boolean(scene.environment),
        toneMapping: renderer.toneMapping,
        exposure: renderer.toneMappingExposure,
      };
    },
    dispose() {
      restore();
      for (const material of materialViews.values()) material.dispose();
      for (const entries of variants.values())
        for (const material of entries.values()) material.dispose();
      variants.clear();
      materialViews.clear();
      meshes = undefined;
    },
  };
}
