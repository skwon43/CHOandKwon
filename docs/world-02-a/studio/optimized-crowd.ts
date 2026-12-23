import {
  AnimationMixer, Box3, BufferGeometry, type Camera, DynamicDrawUsage, Float32BufferAttribute,
  Frustum, Group, InstancedMesh, type Material, Matrix4, Mesh, MeshStandardMaterial, Object3D,
  SkinnedMesh, Sphere, Texture, Vector3,
} from "three";
import { mergeGeometries } from "three/addons/utils/BufferGeometryUtils.js";
import { clone } from "three/addons/utils/SkeletonUtils.js";
import type { StudioPose } from "../../../src/venue/studio-motion";
import type { AvatarAsset } from "./assets";
import { studioQuality, type StudioQuality } from "./quality";

export type CrowdQuality = StudioQuality;
export type CrowdMember = {
  pose: StudioPose;
  phase: number;
  heading: number;
  motion?: "idle" | "walk" | "dance";
};

type Individual = {
  root: Group;
  tick(dt: number, moving?: boolean): void;
  dispose(): void;
};

export type CrowdTier = "near" | "mid" | "far";
type Tier = CrowdTier;
type State = {
  member: CrowdMember;
  tier?: Tier;
  individual?: Individual;
  lastAnimation: number;
  local: Matrix4;
};
type Cluster = { mapping: Uint32Array; sizes: number[]; triangles: number[] };
type Source = {
  mesh: Mesh;
  material: Material;
  merged: boolean;
  cluster?: Cluster;
};
type BakedPart = { geometry: BufferGeometry; material: Material };
type Instances = { meshes: InstancedMesh[]; slots: number[] };

const farCellMeters = 0.052;
const modulo = (value: number, wrap: number) => ((value % wrap) + wrap) % wrap;

function materialSignature(material: MeshStandardMaterial) {
  const {
    metadata: _metadata, uuid: _uuid, name: _name, color: _color, userData: _data,
    ...lighting
  } = material.toJSON();
  return JSON.stringify(lighting);
}

function clusterGeometry(geometry: BufferGeometry, preserveUV = false) {
  const position = geometry.attributes.position;
  const uv = preserveUV ? geometry.attributes.uv : undefined;
  const mapping = new Uint32Array(position.count);
  const keys = new Map<string, number>();
  const sizes: number[] = [];
  for (let i = 0; i < position.count; i += 1) {
    const spatialCell = [position.getX(i), position.getY(i), position.getZ(i)]
      .map((coordinate) => Math.round(coordinate / farCellMeters)).join("/");
    const key = uv ? `${spatialCell}/${Math.round(uv.getX(i) * 24)}/${Math.round(uv.getY(i) * 24)}` : spatialCell;
    let cell = keys.get(key);
    if (cell === undefined) {
      cell = sizes.length;
      keys.set(key, cell);
      sizes.push(0);
    }
    mapping[i] = cell;
    sizes[cell] += 1;
  }
  const unique = new Set<string>();
  const triangles: number[] = [];
  const index = geometry.index;
  for (let vertex = 0; vertex < (index?.count ?? position.count); vertex += 3) {
    const a = mapping[index?.getX(vertex) ?? vertex];
    const b = mapping[index?.getX(vertex + 1) ?? vertex + 1];
    const c = mapping[index?.getX(vertex + 2) ?? vertex + 2];
    if (a === b || b === c || c === a) continue;
    const key = [a, b, c].sort((left, right) => left - right).join("/");
    if (!unique.has(key)) {
      unique.add(key);
      triangles.push(a, b, c);
    }
  }
  return triangles.length ? { mapping, sizes, triangles } : undefined;
}

function bakeGeometry(source: Source, far: boolean) {
  const { mesh, merged } = source;
  const sourceGeometry = mesh.geometry;
  const { position, normal } = sourceGeometry.attributes;
  const cluster = far ? source.cluster : undefined;
  const count = cluster?.sizes.length ?? position.count;
  const positions = new Float32Array(count * 3);
  const normals = normal && new Float32Array(count * 3);
  const colors = merged && new Float32Array(count * 3);
  const uv = cluster && !merged ? sourceGeometry.attributes.uv : undefined;
  const uvs = uv && new Float32Array(count * 2);
  const v = new Vector3();
  const n = new Vector3();
  for (let i = 0; i < position.count; i += 1) {
    mesh.getVertexPosition(i, v);
    if (normal) {
      n.fromBufferAttribute(normal, i);
      if (mesh instanceof SkinnedMesh) {
        // Skin the normal's endpoint and subtract the skinned position so translation cancels.
        n.set(
          n.x + position.getX(i),
          n.y + position.getY(i),
          n.z + position.getZ(i),
        );
        mesh.applyBoneTransform(i, n).sub(v).normalize();
      }
    }
    const cell = cluster?.mapping[i] ?? i;
    const offset = 3 * cell;
    const average = 1 / (cluster?.sizes[cell] ?? 1);
    positions[offset] += v.x * average;
    positions[offset + 1] += v.y * average;
    positions[offset + 2] += v.z * average;
    if (normals) {
      normals[offset] += n.x;
      normals[offset + 1] += n.y;
      normals[offset + 2] += n.z;
    }
    if (uvs && uv) {
      uvs[2 * cell] += uv.getX(i) * average;
      uvs[2 * cell + 1] += uv.getY(i) * average;
    }
  }
  if (normals && cluster) {
    for (let i = 0; i < normals.length; i += 3) n.fromArray(normals, i).normalize().toArray(normals, i);
  }
  if (colors && !Array.isArray(mesh.material) && mesh.material instanceof MeshStandardMaterial) {
    for (let i = 0; i < colors.length; i += 3) mesh.material.color.toArray(colors, i);
  }
  const geometry = merged || cluster ? new BufferGeometry() : sourceGeometry.clone();
  geometry.deleteAttribute("skinIndex");
  geometry.deleteAttribute("skinWeight");
  if (merged || cluster) geometry.setIndex(cluster?.triangles ?? sourceGeometry.index?.clone() ?? null);
  geometry.setAttribute("position", new Float32BufferAttribute(positions, 3));
  if (normals) geometry.setAttribute("normal", new Float32BufferAttribute(normals, 3));
  if (colors) geometry.setAttribute("color", new Float32BufferAttribute(colors, 3));
  if (uvs) geometry.setAttribute("uv", new Float32BufferAttribute(uvs, 2));
  geometry.applyMatrix4(mesh.matrixWorld);
  geometry.computeBoundingSphere();
  return geometry;
}

export function createCrowdPoseCache(asset: AvatarAsset, tintGroup?: (name: string) => string | null) {
  const sampleRig = clone(asset.root);
  const mixer = new AnimationMixer(sampleRig);
  let activeAction = mixer.clipAction(asset.idle).play();
  const sourceMeshes: Mesh[] = [];
  sampleRig.traverseVisible((object) => { if (object instanceof Mesh) sourceMeshes.push(object); });
  // Keep arbitrary materials in the independent path if a pose cannot be represented faithfully.
  const supported = sourceMeshes.length > 0 && sourceMeshes.every((mesh) =>
    !Array.isArray(mesh.material) && !mesh.material.transparent &&
    !mesh.geometry.morphAttributes.position?.length && !mesh.geometry.morphAttributes.normal?.length &&
    mesh.geometry.drawRange.start === 0 && mesh.geometry.drawRange.count === Infinity &&
    (!mesh.geometry.attributes.tangent || !(mesh instanceof SkinnedMesh)));
  const mergedMaterials = new Map<string, MeshStandardMaterial>();
  const sources = supported ? sourceMeshes.map((mesh): Source => {
    const material = mesh.material as Material;
    const textures = Object.values(material).filter((entry): entry is Texture => entry instanceof Texture);
    if (!(material instanceof MeshStandardMaterial) || material.vertexColors ||
        !mesh.geometry.attributes.normal || textures.length) {
      const attributes = Object.keys(mesh.geometry.attributes);
      const compatibleUV = textures.length > 0 && textures.every((texture) => texture.channel === 0) &&
        mesh.geometry.attributes.uv && attributes.every((name) =>
          ["position", "normal", "uv", "skinIndex", "skinWeight"].includes(name));
      return { mesh, material, merged: false, cluster: compatibleUV ? clusterGeometry(mesh.geometry, true) : undefined };
    }
    const tint = tintGroup?.(material.name);
    const key = (tint ?? "") + materialSignature(material);
    let merged = mergedMaterials.get(key);
    if (!merged) {
      merged = material.clone();
      merged.color.setRGB(1, 1, 1);
      merged.vertexColors = !tint;
      mergedMaterials.set(key, merged);
    }
    return { mesh, material: merged, merged: true, cluster: clusterGeometry(mesh.geometry) };
  }) : [];
  const samples = new Map<string, BakedPart[]>();

  function sample(key: string, phase: number, far: boolean, motion: "idle" | "walk" = "idle") {
    let parts = samples.get(key);
    if (parts) return parts;
    const clip = asset[motion];
    if (activeAction.getClip() !== clip) {
      activeAction.stop();
      activeAction = mixer.clipAction(clip).reset().play();
    }
    mixer.setTime(phase * clip.duration);
    // SkinnedMesh updates its bind inverse in updateMatrixWorld, not updateWorldMatrix.
    sampleRig.updateMatrixWorld(true);
    const groups = new Map<string, { material: Material; geometries: BufferGeometry[] }>();
    parts = [];
    for (const source of sources) {
      const geometry = bakeGeometry(source, far);
      if (!source.merged) {
        parts.push({ geometry, material: source.material });
        continue;
      }
      const key = `${source.material.uuid}:${geometry.index !== null}`;
      let group = groups.get(key);
      if (!group) {
        group = { material: source.material, geometries: [] };
        groups.set(key, group);
      }
      group.geometries.push(geometry);
    }
    for (const { material, geometries } of groups.values()) {
      const merged = geometries.length > 1 ? mergeGeometries(geometries) : undefined;
      if (merged) {
        merged.computeBoundingSphere();
        for (const geometry of geometries) geometry.dispose();
        parts.push({ geometry: merged, material });
      } else {
        for (const geometry of geometries) parts.push({ geometry, material });
      }
    }
    samples.set(key, parts);
    return parts;
  }

  return {
    supported,
    sample,
    sampleCount: () => samples.size,
    dispose() {
      for (const parts of samples.values()) for (const { geometry } of parts) geometry.dispose();
      samples.clear();
      for (const material of mergedMaterials.values()) material.dispose();
      mixer.stopAllAction();
      mixer.uncacheRoot(sampleRig);
      const skeletons = new Set(sourceMeshes.flatMap((mesh) => mesh instanceof SkinnedMesh ? [mesh.skeleton] : []));
      for (const skeleton of skeletons) skeleton.dispose();
    },
  };
}

export function chooseCrowdTier(
  previousTier: CrowdTier | undefined, distance: number, pixels: number, quality: CrowdQuality,
): CrowdTier {
  const { near, nearPixels, mid, midPixels } = studioQuality[quality];
  const retainedNear = previousTier === "near";
  if (distance <= near * (retainedNear ? 1.13 : 1) && pixels >= nearPixels * (retainedNear ? 0.88 : 1)) {
    return "near";
  }
  const retainedMid = previousTier === "mid";
  return distance <= mid * (retainedMid ? 1.13 : 1) && pixels >= midPixels * (retainedMid ? 0.88 : 1)
    ? "mid" : "far";
}

export function createOptimizedCrowd(
  asset: AvatarAsset, createIndividual: (phase: number, member: CrowdMember) => Individual,
) {
  const root = new Group();
  root.name = "Optimized crowd";
  const rendered = new Group();
  root.add(rendered);
  const cache = createCrowdPoseCache(asset);
  const instances = new Map<string, Instances>();
  const frustum = new Frustum();
  const projection = new Matrix4();
  const sphere = new Sphere();
  const viewPoint = new Vector3();
  const bounds = new Box3().setFromObject(asset.root, true);
  const actorSphere = bounds.getBoundingSphere(new Sphere());
  const modelHeight = bounds.max.y - bounds.min.y;
  const transform = new Object3D();
  let members: State[] = [];
  let animationTime = 0;
  let totals = { visible: 0, culled: 0, independent: 0, mid: 0, far: 0, batches: 0 };

  function clearInstances() {
    for (const instance of instances.values()) {
      for (const mesh of instance.meshes) {
        mesh.removeFromParent();
        mesh.dispose();
      }
    }
    instances.clear();
  }

  function replace(next: readonly CrowdMember[]) {
    for (const state of members) state.individual?.dispose();
    clearInstances();
    animationTime = 0;
    members = next.map((member) => {
      transform.position.set(member.pose.x, member.pose.floor, -member.pose.y);
      transform.rotation.y = member.heading;
      transform.updateMatrix();
      return { member, lastAnimation: 0, local: transform.matrix.clone() };
    });
    totals = { visible: 0, culled: members.length, independent: 0, mid: 0, far: 0, batches: 0 };
  }

  function syncInstances(key: string, slots: number[], phase: number, far: boolean) {
    let instance = instances.get(key);
    if (!instance) {
      const meshes = cache.sample(key, phase, far).map(({ geometry, material }) => {
        const mesh = new InstancedMesh(geometry, material, members.length);
        mesh.name = far ? "Far idle cohort" : "Mid idle cohort";
        // Per-avatar frustum testing was already performed before this cohort was populated.
        mesh.frustumCulled = false;
        mesh.instanceMatrix.setUsage(DynamicDrawUsage);
        rendered.add(mesh);
        return mesh;
      });
      instance = { meshes, slots: [] };
      instances.set(key, instance);
    }
    if (slots.length !== instance.slots.length || slots.some((slot, i) => slot !== instance.slots[i])) {
      for (const mesh of instance.meshes) {
        slots.forEach((index, slot) => mesh.setMatrixAt(slot, members[index].local));
        mesh.instanceMatrix.needsUpdate = true;
      }
      instance.slots = slots;
    }
    for (const mesh of instance.meshes) {
      mesh.visible = true;
      mesh.count = slots.length;
    }
    return instance.meshes.length;
  }

  function update(view: Camera, dt: number, viewportHeight: number, quality: CrowdQuality = "balanced", animate = true) {
    if (!members.length) return;
    if (animate) animationTime += Math.max(0, dt);
    view.updateWorldMatrix(true, false);
    root.updateWorldMatrix(true, false);
    frustum.setFromProjectionMatrix(projection.multiplyMatrices(view.projectionMatrix, view.matrixWorldInverse));
    const projectionScale = Math.abs(view.projectionMatrix.elements[5]);
    const isOrtho = view.projectionMatrix.elements[15] === 1;
    const { midHz, farHz } = studioQuality[quality];
    const cohorts = new Map<string, { slots: number[]; phase: number; far: boolean }>();
    totals = { visible: 0, culled: 0, independent: 0, mid: 0, far: 0, batches: 0 };
    for (let index = 0; index < members.length; index += 1) {
      const state = members[index];
      const { member } = state;
      const { pose } = member;
      sphere.copy(actorSphere);
      sphere.radius += 0.15;
      sphere.applyMatrix4(state.local).applyMatrix4(root.matrixWorld);
      if (!frustum.intersectsSphere(sphere)) {
        if (state.individual) state.individual.root.visible = false;
        totals.culled += 1;
        continue;
      }
      totals.visible += 1;
      viewPoint.copy(sphere.center).applyMatrix4(view.matrixWorldInverse);
      const pixels = viewportHeight * projectionScale * modelHeight /
        (2 * (isOrtho ? 1 : Math.max(0.01, -viewPoint.z)));
      const tier = !cache.supported || (member.motion && member.motion !== "idle")
        ? "near" : chooseCrowdTier(state.tier, viewPoint.length(), pixels, quality);
      state.tier = tier;
      if (tier === "near") {
        totals.independent += 1;
        if (!state.individual) {
          const phase = modulo(animationTime / asset.idle.duration + member.phase, 1);
          state.individual = createIndividual(phase, member);
          state.individual.root.position.set(pose.x, pose.floor, -pose.y);
          state.individual.root.rotation.y = member.heading;
          root.add(state.individual.root);
          state.lastAnimation = animationTime;
        }
        state.individual.root.visible = true;
        if (animate) state.individual.tick(animationTime - state.lastAnimation, member.motion === "walk");
        state.lastAnimation = animationTime;
        continue;
      }
      if (state.individual) state.individual.root.visible = false;
      totals[tier] += 1;
      const far = tier === "far";
      const rate = far ? farHz : midHz;
      const samples = Math.max(1, Math.round(asset.idle.duration * rate));
      const offset = Math.floor(modulo(member.phase, 1) * samples);
      const step = modulo(Math.floor(animationTime * samples / asset.idle.duration) + offset, samples);
      const key = `${tier}/${samples}/${step}`;
      let cohort = cohorts.get(key);
      if (!cohort) {
        cohort = { slots: [], phase: step / samples, far };
        cohorts.set(key, cohort);
      }
      cohort.slots.push(index);
    }
    for (const [key, instance] of instances) {
      if (!cohorts.has(key)) for (const mesh of instance.meshes) { mesh.count = 0; mesh.visible = false; }
    }
    for (const [key, { slots, phase, far }] of cohorts) totals.batches += syncInstances(key, slots, phase, far);
  }

  return {
    root,
    replace,
    update,
    stats: () => ({ ...totals, count: members.length, animated: members.length,
      batched: totals.mid + totals.far, cachedPoseCount: cache.sampleCount() }),
    dispose() {
      replace([]);
      cache.dispose();
      root.removeFromParent();
    },
  };
}
