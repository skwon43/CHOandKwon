import {
  type BufferGeometry,
  type Object3D,
  SkinnedMesh,
  Uint32BufferAttribute,
} from "three";
import type { MeshoptSimplifier } from "meshoptimizer/simplifier";

type Simplifier = typeof MeshoptSimplifier;

// B-03 is in metres. Keep the original rig and all material/UV boundaries.
// Only the indices of large primitives change. Faces moving downstage, solo
// performers and selected guests always get the original asset.
export function reduceAudienceMesh(source: BufferGeometry, simplify: Simplifier) {
  const indices = source.index;
  const position = source.getAttribute("position");
  if (
    !indices ||
    indices.count < 7000 ||
    !position ||
    source.groups.length ||
    Object.keys(source.morphAttributes).length
  )
    return;
  const points = new Float32Array(position.count * 3);
  for (let i = 0; i < position.count; i++) {
    points[3 * i] = position.getX(i);
    points[3 * i + 1] = position.getY(i);
    points[3 * i + 2] = position.getZ(i);
  }
  const [compact] = simplify.simplify(
    Uint32Array.from(indices.array),
    points,
    3,
    Math.floor(indices.count / 12) * 3,
    0.003,
    ["ErrorAbsolute"],
  );
  if (compact.length >= 0.85 * indices.count) return;
  const result = source.clone();
  result.setIndex(new Uint32BufferAttribute(compact, 1));
  return result;
}

export function createAudienceDetail() {
  const reduced = new Map<BufferGeometry, BufferGeometry>();
  const checked = new WeakSet<BufferGeometry>();
  let started = false;
  let disposed = false;
  return {
    prepare(model: Object3D) {
      if (started) return;
      started = true;
      // Optional on browsers that block WebAssembly. Never delay venue entry.
      return import("meshoptimizer/simplifier")
        .then(async ({ MeshoptSimplifier: optimizer }) => {
          if (!optimizer.supported || disposed) return;
          await optimizer.ready;
          if (disposed) return;
          model.traverse((part) => {
            if (!(part instanceof SkinnedMesh) || reduced.has(part.geometry)) return;
            const coarse = reduceAudienceMesh(part.geometry, optimizer);
            if (coarse) reduced.set(part.geometry, coarse);
          });
        })
        .catch(() => {
          // The original geometry stays usable if the optional chunk cannot load.
        });
    },
    // Poses baked for InstancedMesh have their own positions and index
    // copies. Only reuse the reduced indices when topology is identical.
    reducePose(geometry: BufferGeometry) {
      if (!reduced.size || checked.has(geometry) || reduced.has(geometry)) return;
      checked.add(geometry);
      const index = geometry.index;
      if (!index || index.count < 7000) return;
      for (const [full, coarse] of reduced) {
        const original = full.index;
        if (
          !original ||
          !coarse.index ||
          original.count !== index.count ||
          full === geometry ||
          original === index ||
          full.attributes.position.count !== geometry.attributes.position.count
        )
          continue;
        if (!original.array.every((v, i) => v === index.array[i])) continue;
        index.array.set(coarse.index.array);
        index.needsUpdate = true;
        geometry.setDrawRange(0, coarse.index.count);
        return;
      }
    },
    bind(rig: Object3D) {
      const parts: { mesh: SkinnedMesh; full: BufferGeometry }[] = [];
      rig.traverse((mesh) => {
        if (mesh instanceof SkinnedMesh && (mesh.geometry.index?.count ?? 0) >= 7000) {
          parts.push({ mesh, full: mesh.geometry });
        }
      });
      let active = false;
      return (pixelsPerMeter: number) => {
        // <1 projected pixel of geometric error. Hysteresis avoids switching
        // back and forth when dancers move around the boundary.
        const next = reduced.size > 0 && pixelsPerMeter < (active ? 320 : 275);
        if (active === next) return;
        active = next;
        for (const { mesh, full } of parts)
          mesh.geometry = (next && reduced.get(full)) || full;
      };
    },
    dispose() {
      disposed = true;
      for (const geometry of reduced.values()) geometry.dispose();
      reduced.clear();
    },
  };
}
