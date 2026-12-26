import {
  Box3,
  type BufferGeometry,
  type Camera,
  DynamicDrawUsage,
  Frustum,
  Group,
  InstancedMesh,
  Matrix4,
  type Object3D,
  Sphere,
  Vector3,
} from "three";
import type { AvatarAsset } from "../../docs/world-02-a/studio/assets";
import {
  type CrowdQuality,
  type CrowdTier,
  chooseCrowdTier,
  createCrowdPoseCache,
} from "../../docs/world-02-a/studio/optimized-crowd";
import { isSkin, skinTint } from "./world-appearance";
import type { Groove } from "./world-dance";
import { clothingPart, outfitFor } from "./world-outfits";

type SharedTier = Exclude<CrowdTier, "near">;
type Motion = "idle" | "walk";
type Batch = { meshes: InstancedMesh[]; capacity: number; count: number };

const samples = { idle: { mid: 6, far: 4 }, walk: { mid: 8, far: 5 } } as const;

export function createWorldCrowd(
  asset: AvatarAsset,
  reducePose?: (geometry: BufferGeometry) => void,
) {
  const root = new Group();
  const cache = createCrowdPoseCache(asset, clothingPart);
  const pose = new Matrix4();
  const sway = new Matrix4();
  const batches = new Map<string, Batch>();
  const active = new Map<string, Batch>();
  const bounds = new Box3().setFromObject(asset.root, true);
  const modelSphere = bounds.getBoundingSphere(new Sphere());
  const modelHeight = bounds.max.y - bounds.min.y;
  const viewSphere = new Sphere();
  const projection = new Matrix4();
  const frustum = new Frustum();
  const point = new Vector3();
  let view: Camera;
  let projectionScale = 0;
  let capacity = 0;
  let time = 0;
  let simplifyMid = true;
  let distanceScale = 1;

  function clear() {
    for (const { meshes } of active.values()) {
      for (const mesh of meshes) mesh.visible = false;
    }
    active.clear();
  }

  function disposeBatch(batch: Batch) {
    for (const mesh of batch.meshes) {
      mesh.removeFromParent();
      mesh.dispose();
    }
  }

  return {
    root,
    begin(
      camera: Camera,
      viewportHeight: number,
      participants: number,
      elapsed: number,
      quality: CrowdQuality = "balanced",
    ) {
      clear();
      view = camera;
      camera.updateWorldMatrix(true, false);
      frustum.setFromProjectionMatrix(
        projection.multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse),
      );
      projectionScale = viewportHeight * Math.abs(camera.projectionMatrix.elements[5]);
      capacity = 2 ** Math.ceil(Math.log2(participants));
      time = elapsed;
      simplifyMid = quality !== "high" || participants >= 20;
      // Keep the closest dancers on their full rigs and batch more of the back rows.
      distanceScale =
        1 +
        Math.min(1, Math.max(0, (participants - 12) / 16)) *
          (quality === "high" ? 0.82 : 0.54);
    },
    classify(
      position: Vector3,
      previous: CrowdTier | undefined,
      quality: CrowdQuality,
    ) {
      viewSphere.copy(modelSphere);
      viewSphere.center.add(position);
      viewSphere.radius += 0.35;
      if (!frustum.intersectsSphere(viewSphere)) return "outside" as const;
      if (!cache.supported) return "near" as const;
      point.copy(viewSphere.center).applyMatrix4(view.matrixWorldInverse);
      const pixels = (projectionScale * modelHeight) / (2 * Math.max(0.01, -point.z));
      return chooseCrowdTier(previous, point.length() * distanceScale, pixels, quality);
    },
    place(
      tier: SharedTier,
      actor: Object3D,
      motion: Motion = "idle",
      seed = 0,
      groove?: Groove,
      appearanceSeed = seed,
    ) {
      const activeKey = `${tier}/${motion}`;
      let batch = active.get(activeKey);
      if (!batch) {
        const count = samples[motion][tier];
        const phase = (time / asset[motion].duration) % 1;
        const step = Math.floor(phase * count);
        const simplified = tier === "far" || simplifyMid;
        const key = `${activeKey}/${simplified ? "simplified" : "full"}/${step}`;
        batch = batches.get(key);
        if (!batch || batch.capacity < capacity) {
          if (batch) disposeBatch(batch);
          const meshes = cache
            .sample(key, step / count, simplified, motion)
            .map(({ geometry, material }) => {
              const mesh = new InstancedMesh(geometry, material, capacity);
              mesh.frustumCulled = false;
              mesh.instanceMatrix.setUsage(DynamicDrawUsage);
              root.add(mesh);
              return mesh;
            });
          batch = { meshes, capacity, count: 0 };
          batches.set(key, batch);
        }
        if (simplified && reducePose) {
          for (const mesh of batch.meshes) reducePose(mesh.geometry);
        }
        batch.count = 0;
        active.set(activeKey, batch);
      }
      actor.updateMatrix();
      pose.copy(actor.matrix);
      if (groove && motion === "idle") {
        const angle =
          0.049 * groove.energy * Math.sin(Math.PI * groove.beat + (seed % 7));
        pose.multiply(sway.makeRotationZ(angle));
      }
      const style = outfitFor(seed);
      for (const mesh of batch.meshes) {
        mesh.setMatrixAt(batch.count, pose);
        const part = !Array.isArray(mesh.material) && clothingPart(mesh.material.name);
        if (part) mesh.setColorAt(batch.count, style[part]);
        else if (!Array.isArray(mesh.material) && isSkin(mesh.material.name))
          mesh.setColorAt(batch.count, skinTint(appearanceSeed));
      }
      batch.count += 1;
    },
    end() {
      for (const { meshes, count } of active.values()) {
        for (const mesh of meshes) {
          mesh.visible = true;
          mesh.count = count;
          mesh.instanceMatrix.needsUpdate = true;
          if (mesh.instanceColor) mesh.instanceColor.needsUpdate = true;
        }
      }
    },
    clear,
    dispose() {
      clear();
      for (const batch of batches.values()) disposeBatch(batch);
      batches.clear();
      cache.dispose();
      root.removeFromParent();
    },
  };
}
