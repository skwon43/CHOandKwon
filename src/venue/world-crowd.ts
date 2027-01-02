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
import { ClubPose, pivotAngle } from "./world-club-pose";
import { addDancePhrase } from "./world-motion";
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
  // Reserve full rigs for the front rows when a dense group exhausts the
  // frame budget. Never degrade the player, performer or selected guest.
  let slow = 0,
    fast = 0,
    limited = false,
    lastTime = 0;
  const front: Vector3[] = [];
  const distances = new Float64Array(16);
  const stepPose = new ClubPose();
  let limit = 0;
  let lift = 0;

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
    // Create only hidden buffers. No placeholder guest enters the roster.
    prime(view: Camera, groove: Groove) {
      if (!cache.supported || batches.size) return;
      this.begin(view, 1, 32, 0);
      this.place("far", root, "idle", 0, groove, 0, 1);
      clear();
    },
    begin(
      camera: Camera,
      viewportHeight: number,
      participants: number,
      elapsed: number,
      quality: CrowdQuality = "balanced",
      frameMs = 0,
      pressure = 0,
      adaptive = false,
    ) {
      const dt = Math.min(0.1, Math.max(0, elapsed - lastTime));
      lastTime = elapsed;
      if (participants < 14 || !cache.supported || frameMs <= 0) {
        limited = false;
        fast = slow = 0;
      } else {
        slow = frameMs > 32 ? slow + dt : 0;
        fast = frameMs < 20 ? fast + dt : 0;
        // Avoid loading every full rig before the rolling average can
        // catch up to a large join. Leave fast machines at full detail.
        if (
          slow > 1.25 ||
          (adaptive &&
            (pressure > 0 || (participants >= 16 && frameMs > 24) || frameMs > 48))
        )
          limited = true;
        if (fast > 6) limited = false;
      }
      limit = limited
        ? Math.max(
            3,
            (quality === "high" ? 12 : quality === "low" ? 5 : 8) -
              (pressure === 2 ? 3 : 0),
          )
        : 0;
      front.length = 0;
      clear();
      view = camera;
      camera.updateWorldMatrix(true, false);
      frustum.setFromProjectionMatrix(
        projection.multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse),
      );
      projectionScale = viewportHeight * Math.abs(camera.projectionMatrix.elements[5]);
      // Avoid disposing every instance buffer at the 8/16/32 boundaries.
      capacity = 2 ** Math.ceil(Math.log2(Math.max(32, participants)));
      time = elapsed;
      simplifyMid = quality !== "high" || participants >= 20 || pressure > 0;
      // Keep the closest dancers on their full rigs and batch more of the back rows.
      distanceScale =
        1 +
        Math.min(1, Math.max(0, (participants - 12) / 16)) *
          (quality === "high" ? 0.82 : 0.54);
    },
    get limited() {
      return limited;
    },
    prioritize(position: Vector3, previous: CrowdTier | "outside" | undefined) {
      if (!limit) return;
      viewSphere.copy(modelSphere);
      viewSphere.center.add(position);
      viewSphere.radius += 0.35;
      if (!frustum.intersectsSphere(viewSphere)) return;
      // A small bias for occupants of the front row avoids flicker on ties.
      const score =
        viewSphere.center.distanceToSquared(view.position) *
        (previous === "near" ? 0.83 : 1);
      let at = front.length;
      while (at > 0 && distances[at - 1] > score) at--;
      if (at >= limit) return;
      for (let j = Math.min(limit - 1, front.length); j > at; j--) {
        distances[j] = distances[j - 1];
        front[j] = front[j - 1];
      }
      front[at] = position;
      distances[at] = score;
    },
    get lift() {
      return lift;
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
      const tier = chooseCrowdTier(
        previous,
        point.length() * distanceScale,
        pixels,
        quality,
      );
      return tier === "near" && limited && !front.includes(position) ? "mid" : tier;
    },
    place(
      tier: SharedTier,
      actor: Object3D,
      motion: Motion = "idle",
      seed = 0,
      groove?: Groove,
      appearanceSeed = seed,
      move?: number,
      motionSeed = seed,
      jump = 0,
    ) {
      lift = 0;
      // Explicit club moves animate each instance matrix, so simplified
      // back rows can share one standing base instead of CPU-skinning ten
      // idle poses across mid/far. Keep walk and normal idle samples intact.
      const simplified = tier === "far" || simplifyMid;
      const club = motion === "idle" && simplified && !!groove && !!move;
      const activeKey = club ? "club" : `${tier}/${motion}`;
      let batch = active.get(activeKey);
      if (!batch) {
        const count = club ? 1 : samples[motion][tier];
        const phase = (time / asset[motion].duration) % 1;
        const step = Math.floor(phase * count);
        const key = `${activeKey}/${simplified ? "simplified" : "full"}/${step}`;
        batch = batches.get(key);
        if (!batch || batch.capacity < capacity) {
          if (batch) disposeBatch(batch);
          const meshes = cache
            .sample(
              club ? "mid/idle/simplified/0" : key,
              step / count,
              simplified,
              motion,
            )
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
        if (move) {
          const beat = groove.beat + ((motionSeed % 101) / 101 - 0.5) * 0.22;
          const side = motionSeed & 1 ? 1 : -1;
          stepPose.reset();
          addDancePhrase(
            stepPose,
            move,
            0.48 + 0.52 * groove.energy,
            beat,
            side,
            groove.accent,
            groove.period,
          );
          lift = Math.max(0, -stepPose.drop) + jump;
          pose.elements[13] += lift;
          if (move === 9) pose.multiply(sway.makeRotationY(pivotAngle(beat, side)));
          pose.multiply(sway.makeRotationZ(0.42 * stepPose.lean - 0.5 * stepPose.x));
        } else {
          const angle =
            0.049 * groove.energy * Math.sin(Math.PI * groove.beat + (motionSeed % 7));
          pose.multiply(sway.makeRotationZ(angle));
        }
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
