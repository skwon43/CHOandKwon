import {
  Box3,
  type Camera,
  type Intersection,
  type Material,
  Mesh,
  type Object3D,
  Raycaster,
  Sphere,
  Vector2,
  Vector3,
} from "three";
import { hasStudioLineOfSight, type StudioPlan } from "./studio-motion";

type PickTarget = {
  id: string;
  position: Vector3;
  meshes: readonly Mesh[];
};

const solid = (material: Material | undefined) =>
  material?.visible && material.depthWrite && !material.transparent;

const pointInPlan = ({ x, y, z }: Vector3): [number, number, number] => [x, -z, y];

export function createWorldAvatarPicker() {
  const cursor = new Vector2();
  const ray = new Raycaster();
  const obstructionRay = new Raycaster();
  const bounds = new Sphere(new Vector3(), 1.15);
  const boxHit = new Vector3();
  const intersections: Intersection[] = [];
  const obstructions: { mesh: Mesh; bounds: Box3 }[] = [];

  function setVenue(root: Object3D) {
    obstructions.length = 0;
    root.traverseVisible((object) => {
      if (!(object instanceof Mesh)) return;
      const materials = Array.isArray(object.material)
        ? object.material
        : [object.material];
      if (materials.some(solid)) {
        obstructions.push({ mesh: object, bounds: new Box3().setFromObject(object) });
      }
    });
  }

  function blocked(plan: StudioPlan, origin: Vector3, destination: Vector3) {
    if (!hasStudioLineOfSight(plan, pointInPlan(origin), pointInPlan(destination)))
      return true;
    const direction = obstructionRay.ray.direction.subVectors(destination, origin);
    const distance = direction.length();
    if (distance < 0.001) return false;
    obstructionRay.ray.origin.copy(origin);
    direction.divideScalar(distance);
    obstructionRay.far = distance;
    for (const { mesh, bounds } of obstructions) {
      const hit = obstructionRay.ray.intersectBox(bounds, boxHit);
      if (
        !hit ||
        (!bounds.containsPoint(origin) && origin.distanceToSquared(hit) > distance ** 2)
      )
        continue;
      intersections.length = 0;
      obstructionRay.intersectObject(mesh, false, intersections);
      if (
        intersections.some((hit) =>
          solid(
            Array.isArray(mesh.material)
              ? mesh.material[hit.face?.materialIndex ?? 0]
              : mesh.material,
          ),
        )
      )
        return true;
    }
    return false;
  }

  function pick(
    camera: Camera,
    rect: DOMRect,
    x: number,
    y: number,
    targets: Iterable<PickTarget>,
    plan: StudioPlan,
    selfId: string,
  ) {
    if (!rect.width || !rect.height) return null;
    cursor.set(
      2 * ((x - rect.left) / rect.width) - 1,
      1 - 2 * ((y - rect.top) / rect.height),
    );
    if (Math.abs(cursor.x) > 1 || Math.abs(cursor.y) > 1) return null;
    ray.setFromCamera(cursor, camera);
    ray.far = Infinity;
    let closest: { id: string; point: Vector3 } | null = null;
    for (const { id, position, meshes } of targets) {
      bounds.center.copy(position).y += 0.88;
      if (!ray.ray.intersectsSphere(bounds)) continue;
      for (const mesh of meshes) {
        intersections.length = 0;
        ray.intersectObject(mesh, false, intersections);
        const hit = intersections[0];
        if (!hit || hit.distance >= ray.far) continue;
        ray.far = hit.distance;
        closest = { id, point: hit.point };
      }
    }
    if (
      !closest ||
      closest.id === selfId ||
      blocked(plan, ray.ray.origin, closest.point)
    )
      return null;
    return closest.id;
  }

  return { blocked, pick, setVenue };
}
