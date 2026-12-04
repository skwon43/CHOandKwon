import {
  BufferGeometry, CanvasTexture, type Camera, Float32BufferAttribute, Frustum, Group, Matrix4,
  type Material, Mesh, MeshLambertMaterial, MeshStandardMaterial, type Object3D,
  type Scene, SkinnedMesh, SpotLight, Texture, Vector3, type WebGLRenderer,
} from "three";
import { mergeGeometries } from "three/addons/utils/BufferGeometryUtils.js";

type Context = { scene: Scene; renderer: WebGLRenderer; model: Object3D; actors: Object3D[]; camera: Camera };
type Undo = () => void;
type Experiment = (context: Context) => Undo;

function named(object: Object3D) {
  return String(object.userData.name ?? object.name);
}

function visibleMeshes(root: Object3D) {
  const meshes: Mesh[] = [];
  root.traverseVisible((object) => { if (object instanceof Mesh) meshes.push(object); });
  return meshes;
}

function opaqueMeshes(root: Object3D) {
  return visibleMeshes(root).filter((mesh) => !Array.isArray(mesh.material) && !mesh.material.transparent &&
    !mesh.material.userData.ar2_no_batch && !mesh.geometry.morphAttributes.position?.length);
}

function meshesByMaterial(root: Object3D) {
  return [...new Set(opaqueMeshes(root).map(({ material }) => material))]
    .filter((material): material is MeshStandardMaterial => material instanceof MeshStandardMaterial);
}

function removePunctual({ model }: Context) {
  const lights: Object3D[] = [];
  model.traverseVisible((object) => {
    if (object.type === "SpotLight" || object.type === "PointLight" || object.type === "DirectionalLight") {
      lights.push(object);
      object.visible = false;
    }
  });
  return () => { for (const light of lights) light.visible = true; };
}

function shadowTrial({ scene, renderer, model }: Context) {
  const light = model.getObjectByProperty("type", "SpotLight");
  if (!(light instanceof SpotLight)) throw new Error("A spotlight is required for the shadow control.");
  const states = visibleMeshes(scene).filter((mesh) => !mesh.name.includes("Haze"))
    .map((mesh) => ({ mesh, cast: mesh.castShadow, receive: mesh.receiveShadow }));
  const previous = renderer.shadowMap.enabled;
  const originalCastShadow = light.castShadow;
  const originalMapSize = light.shadow.mapSize.clone();
  for (const { mesh } of states) { mesh.castShadow = true; mesh.receiveShadow = true; }
  light.castShadow = true;
  light.shadow.mapSize.set(512, 512);
  renderer.shadowMap.enabled = true;
  renderer.shadowMap.needsUpdate = true;
  return () => {
    renderer.shadowMap.enabled = previous;
    light.castShadow = originalCastShadow;
    light.shadow.mapSize.copy(originalMapSize);
    light.shadow.dispose();
    light.shadow.map = null;
    for (const state of states) { state.mesh.castShadow = state.cast; state.mesh.receiveShadow = state.receive; }
  };
}

function subdivide(geometry: BufferGeometry) {
  const input = geometry.index ? geometry.toNonIndexed() : geometry.clone();
  const output = new BufferGeometry();
  const corners = [0, 3, 5, 3, 1, 4, 5, 4, 2, 3, 4, 5];
  for (const [name, attribute] of Object.entries(input.attributes)) {
    const { count, itemSize } = attribute;
    const result = new Float32Array(count * 4 * itemSize);
    for (let first = 0; first < count; first += 3) {
      for (let component = 0; component < itemSize; component += 1) {
        const a = attribute.getComponent(first, component);
        const b = attribute.getComponent(first + 1, component);
        const c = attribute.getComponent(first + 2, component);
        const values = [a, b, c, (a + b) / 2, (b + c) / 2, (c + a) / 2];
        for (let i = 0; i < corners.length; i += 1) {
          result[(first * 4 + i) * itemSize + component] = values[corners[i]];
        }
      }
    }
    output.setAttribute(name, new Float32BufferAttribute(result, itemSize));
  }
  if (geometry.boundingBox) output.boundingBox = geometry.boundingBox.clone();
  if (geometry.boundingSphere) output.boundingSphere = geometry.boundingSphere.clone();
  input.dispose();
  return output;
}

function triangleTrial({ model }: Context) {
  const replaced = opaqueMeshes(model).filter(({ geometry }) =>
    geometry.drawRange.count === Infinity && (geometry.index?.count ?? geometry.attributes.position.count) >= 900)
    .map((mesh) => ({ mesh, original: mesh.geometry, denser: subdivide(mesh.geometry) }));
  for (const entry of replaced) entry.mesh.geometry = entry.denser;
  return () => {
    for (const entry of replaced) { entry.mesh.geometry = entry.original; entry.denser.dispose(); }
  };
}

function drawTrial({ model, scene, camera }: Context) {
  // Restrict groups to meshes that the unchanged test camera would submit.
  model.updateWorldMatrix(true, true);
  camera.updateMatrixWorld();
  const frustum = new Frustum().setFromProjectionMatrix(new Matrix4().multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse));
  const source = opaqueMeshes(model).filter((mesh) =>
    !mesh.geometry.groups.length && !mesh.name.includes("Collider_") && mesh.geometry.drawRange.count === Infinity &&
    (!mesh.frustumCulled || frustum.intersectsObject(mesh)));
  const groups = new Map<string, Mesh[]>();
  for (const mesh of source) {
    const material = mesh.material as Material;
    const layout = Object.entries(mesh.geometry.attributes).sort(([a], [b]) => a.localeCompare(b))
      .map(([name, attribute]) => `${name}:${attribute.itemSize}:${attribute.normalized}:${attribute.array.constructor.name}`);
    const key = `${material.uuid}:${mesh.geometry.index !== null}:${layout.join(",")}`;
    const group = groups.get(key);
    if (group) group.push(mesh);
    else groups.set(key, [mesh]);
  }
  const batches = new Group();
  const hidden: Mesh[] = [];
  for (const group of groups.values()) {
    if (group.length < 2) continue;
    const copies = group.map((mesh) => mesh.geometry.clone().applyMatrix4(mesh.matrixWorld));
    const merged = mergeGeometries(copies);
    for (const geometry of copies) geometry.dispose();
    if (!merged) continue;
    const batch = new Mesh(merged, group[0].material);
    batches.add(batch);
    for (const mesh of group) { mesh.visible = false; hidden.push(mesh); }
  }
  scene.add(batches);
  return () => {
    batches.removeFromParent();
    for (const object of batches.children) if (object instanceof Mesh) object.geometry.dispose();
    for (const mesh of hidden) mesh.visible = true;
  };
}

function normalTrial({ model }: Context) {
  const materials = meshesByMaterial(model).filter(({ normalMap }) => normalMap);
  const maps = materials.map(({ normalMap }) => normalMap);
  materials.forEach((material) => { material.normalMap = null; material.needsUpdate = true; });
  return () => materials.forEach((material, i) => { material.normalMap = maps[i]; material.needsUpdate = true; });
}

function textureTrial({ model }: Context) {
  const slots = ["map", "normalMap", "roughnessMap", "metalnessMap", "emissiveMap", "aoMap"] as const;
  const replacements = new Map<Texture, CanvasTexture>();
  const swaps: { material: MeshStandardMaterial; slot: (typeof slots)[number]; original: Texture }[] = [];
  for (const material of meshesByMaterial(model)) {
    for (const slot of slots) {
      const original = material[slot];
      if (!original) continue;
      if (!replacements.has(original)) {
        const pixel = document.createElement("canvas");
        pixel.width = pixel.height = 1;
        const context = pixel.getContext("2d");
        const image = original.image as HTMLImageElement | ImageBitmap | HTMLCanvasElement | undefined;
        if (!context || !image?.width || !image?.height) continue;
        context.drawImage(image, 0, 0, 1, 1);
        const texture = new CanvasTexture(pixel);
        texture.colorSpace = original.colorSpace;
        texture.channel = original.channel;
        replacements.set(original, texture);
      }
      material[slot] = replacements.get(original) ?? original;
      swaps.push({ material, slot, original });
    }
    material.needsUpdate = true;
  }
  return () => {
    for (const { material, slot, original } of swaps) { material[slot] = original; material.needsUpdate = true; }
    for (const texture of replacements.values()) texture.dispose();
  };
}

function materialTrial({ model }: Context) {
  const simplified = new Map<MeshStandardMaterial, MeshLambertMaterial>();
  const assignments: { mesh: Mesh; original: MeshStandardMaterial }[] = [];
  for (const mesh of opaqueMeshes(model)) {
    const original = mesh.material;
    if (!(original instanceof MeshStandardMaterial)) continue;
    let replacement = simplified.get(original);
    if (!replacement) {
      replacement = new MeshLambertMaterial({ color: original.color, map: original.map,
        emissive: original.emissive, emissiveMap: original.emissiveMap, side: original.side,
        emissiveIntensity: original.emissiveIntensity, vertexColors: original.vertexColors });
      simplified.set(original, replacement);
    }
    assignments.push({ mesh, original });
    mesh.material = replacement;
  }
  return () => {
    for (const { mesh, original } of assignments) mesh.material = original;
    for (const material of simplified.values()) material.dispose();
  };
}

function skinningTrial({ actors }: Context) {
  const replacements: { skinned: SkinnedMesh; rigid: Mesh }[] = [];
  const v = new Vector3();
  const endpoint = new Vector3();
  for (const actor of actors) {
    actor.updateWorldMatrix(true, true);
    for (const skinned of visibleMeshes(actor)) {
      if (!(skinned instanceof SkinnedMesh) || !skinned.parent) continue;
      const geometry = skinned.geometry.clone();
      const position = skinned.geometry.attributes.position;
      const normal = skinned.geometry.attributes.normal;
      const positions = new Float32Array(position.count * 3);
      const normals = new Float32Array(position.count * 3);
      for (let i = 0; i < position.count; i += 1) {
        skinned.getVertexPosition(i, v).toArray(positions, i * 3);
        endpoint.fromBufferAttribute(normal, i).add(new Vector3().fromBufferAttribute(position, i));
        skinned.applyBoneTransform(i, endpoint).sub(v).normalize().toArray(normals, i * 3);
      }
      geometry.setAttribute("position", new Float32BufferAttribute(positions, 3));
      geometry.setAttribute("normal", new Float32BufferAttribute(normals, 3));
      geometry.computeBoundingSphere();
      const rigid = new Mesh(geometry, skinned.material);
      rigid.position.copy(skinned.position);
      rigid.quaternion.copy(skinned.quaternion);
      rigid.scale.copy(skinned.scale);
      skinned.parent.add(rigid);
      skinned.visible = false;
      replacements.push({ skinned, rigid });
    }
  }
  return () => {
    for (const { skinned, rigid } of replacements) {
      skinned.visible = true;
      rigid.removeFromParent();
      rigid.geometry.dispose();
    }
  };
}

const experiments: Record<string, Experiment> = {
  "no-punctual": removePunctual,
  "one-shadow": shadowTrial,
  "more-triangles": triangleTrial,
  "merged-meshes": drawTrial,
  "no-normal-maps": normalTrial,
  "small-textures": textureTrial,
  "cheap-materials": materialTrial,
  "no-skinning": skinningTrial,
  "lower-resolution": ({ renderer }) => {
    const previous = renderer.getPixelRatio();
    renderer.setPixelRatio(previous * 0.75);
    return () => { renderer.setPixelRatio(previous); };
  },
  "no-haze": ({ scene }) => {
    const haze = scene.getObjectByName("Art light haze");
    if (haze) haze.visible = false;
    return () => { if (haze) haze.visible = true; };
  },
  "no-environment": ({ scene }) => {
    const previous = scene.environment;
    scene.environment = null;
    return () => { scene.environment = previous; };
  },
};

export function createStudioDiagnostics(resolve: () => Context | undefined) {
  let active = "baseline";
  let undo: Undo | undefined;
  function reset() {
    undo?.();
    undo = undefined;
    active = "baseline";
  }
  function read() {
    const context = resolve();
    return { active, available: ["baseline", "freeze-animation", ...Object.keys(experiments)],
      shadows: context?.renderer.shadowMap.enabled ?? false, postProcessingPasses: 0,
      drawingBuffer: context ? [context.renderer.domElement.width, context.renderer.domElement.height] : null,
      animationEnabled: active !== "freeze-animation",
    };
  }
  return {
    reset,
    apply(factor: string) {
      if (factor !== "baseline" && factor !== "freeze-animation" && !Object.hasOwn(experiments, factor)) throw new Error("Unknown diagnostic factor.");
      reset();
      const context = resolve();
      if (!context) throw new Error("Load a venue model before diagnostics.");
      undo = experiments[factor]?.(context);
      active = factor;
      return read();
    },
    read,
    animationEnabled: () => active !== "freeze-animation",
  };
}
