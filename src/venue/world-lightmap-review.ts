import {
  type Camera,
  Color,
  InstancedMesh,
  type Material,
  Light,
  Mesh,
  MeshBasicMaterial,
  MeshStandardMaterial,
  type Object3D,
  type Scene,
  type Texture,
  type WebGLRenderer,
} from "three";

const pilot = /WestSofa3|WestTable3|West lounge|Walk_WestDeck|Walk_WestSeatingRibbon|Solid_OuterWest|Walk_Main/i;
const nameOf = (object: Object3D) => String(object.userData.name ?? object.name);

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

export function createWorldLightmapReview(root: Object3D, scene: Scene, renderer: WebGLRenderer) {
  const darkness = new Color(0x111111);
  const materialViews = new Map<Material, MeshBasicMaterial>();
  let meshes: Mesh[] | undefined;

  function materialView(material: Material) {
    const previous = materialViews.get(material);
    if (previous) return previous;
    const lightMap = material instanceof MeshStandardMaterial ? material.lightMap : null;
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
    render(camera: Camera) {
      meshes ??= [];
      if (!meshes.length) root.traverseVisible((mesh) => { if (mesh instanceof Mesh) meshes?.push(mesh); });
      const standard = meshes.map((mesh) => mesh.material);
      const hidden = scene.children.filter((child) => child !== root && child.visible);
      const background = scene.background;
      try {
        scene.background = darkness;
        for (const child of hidden) child.visible = false;
        for (const [index, mesh] of meshes.entries()) {
          const material = standard[index];
          mesh.material = Array.isArray(material) ? material.map(materialView) : materialView(material);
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
          lights.push({ name: nameOf(node), type: node.type, visible: node.visible, intensity: node.intensity });
        }
        if (!(node instanceof Mesh)) return;
        const entries = Array.isArray(node.material) ? node.material : [node.material];
        const uv1 = node.geometry.hasAttribute("uv1");
        const baked = entries.some((material) => material instanceof MeshStandardMaterial && material.lightMap);
        if (baked && node.visible) {
          visibleBakedMeshes += 1;
          if (!uv1) bakedMeshesWithoutUv1 += 1;
          if (node instanceof InstancedMesh) instancedBakedMeshes += 1;
        }
        const owner = node.parent && pilot.test(nameOf(node.parent)) ? nameOf(node.parent) : nameOf(node);
        if (!pilot.test(owner)) return;
        for (const material of entries) {
          if (!(material instanceof MeshStandardMaterial)) continue;
          materials.push({
            owner, geometry: nameOf(node), name: material.name,
            materialType: material.type, visible: node.visible, instanced: node instanceof InstancedMesh, uv1,
            baseColor: material.color.toArray(), roughness: material.roughness, metalness: material.metalness,
            emissive: material.emissive.toArray(), emissiveIntensity: material.emissiveIntensity,
            lightMapIntensity: material.lightMap ? material.lightMapIntensity : null,
            textures: {
              baseColor: textureDetails(material.map), normal: textureDetails(material.normalMap),
              roughness: textureDetails(material.roughnessMap), metallic: textureDetails(material.metalnessMap),
              emissive: textureDetails(material.emissiveMap), lightmap: textureDetails(material.lightMap),
            },
          });
        }
      });
      return {
        materials, lights, visibleBakedMeshes, bakedMeshesWithoutUv1, instancedBakedMeshes,
        environmentIntensity: scene.environmentIntensity, environment: Boolean(scene.environment),
        toneMapping: renderer.toneMapping, exposure: renderer.toneMappingExposure,
      };
    },
    dispose() {
      for (const material of materialViews.values()) material.dispose();
      materialViews.clear();
      meshes = undefined;
    },
  };
}
