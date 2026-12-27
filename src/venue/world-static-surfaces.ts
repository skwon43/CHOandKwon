import {
  Box3,
  BufferAttribute,
  type BufferGeometry,
  Group,
  InstancedBufferAttribute,
  Matrix4,
  Mesh,
  MeshPhysicalMaterial,
  MeshStandardMaterial,
  Object3D,
  StaticDrawUsage,
  Vector3,
} from "three";
import { mergeGeometries } from "three/addons/utils/BufferGeometryUtils.js";

const regionSize = 6;
const architecture = /^(Solid|Walk|Ceiling)_/;
const lounge = /^AR2 (?:(?:West|East)(Sofa|Table)\d|Lamp (?:West|East)Table\d)/;
const supportedAttribute = /^(position|normal|tangent|color|uv[1-3]?)$/;

type Surface = Mesh<BufferGeometry, MeshStandardMaterial>;

function mergeableMesh(object: Object3D): object is Surface {
  if (
    !(object instanceof Mesh) ||
    object.type !== "Mesh" ||
    object.children.length ||
    object.morphTargetInfluences ||
    object.layers.mask !== 1 ||
    object.renderOrder !== 0 ||
    object.castShadow ||
    object.receiveShadow ||
    !object.frustumCulled ||
    object.onBeforeRender !== Object3D.prototype.onBeforeRender ||
    object.onAfterRender !== Object3D.prototype.onAfterRender ||
    !(object.material instanceof MeshStandardMaterial) ||
    !object.material.visible ||
    object.material.transparent ||
    !object.material.depthTest ||
    !object.material.depthWrite ||
    !object.material.colorWrite ||
    object.material.stencilWrite ||
    (object.material instanceof MeshPhysicalMaterial &&
      object.material.transmission > 0)
  ) {
    return false;
  }

  const { geometry } = object;
  return (
    geometry.drawRange.start === 0 &&
    geometry.drawRange.count === Infinity &&
    geometry.groups.length === 0 &&
    Object.keys(geometry.morphAttributes).length === 0
  );
}

function surfaceKind(mesh: Surface, root: Object3D, mergeBakedFurniture: boolean) {
  let kind: string | undefined;
  for (
    let object: Object3D | null = mesh;
    object && object !== root;
    object = object.parent
  ) {
    const name = String(object.userData.name ?? object.name);
    if (
      name.startsWith("Collider_") ||
      object.userData.collision_id ||
      object.userData.marker_id ||
      object.renderOrder !== 0
    ) {
      return undefined;
    }
    kind ??= architecture.exec(name)?.[1];
    if (
      mergeBakedFurniture &&
      mesh.material.lightMap &&
      mesh.geometry.hasAttribute("uv1") &&
      !/West(?:Sofa|Table)3$/.test(name)
    ) {
      const furniture = lounge.exec(name);
      if (furniture) kind = `Lounge:${furniture[1] ?? "Lamp"}`;
    }
  }
  return kind;
}

function attributeLayout(geometry: BufferGeometry) {
  const signature: (string | number | boolean)[][] = [];
  for (const name of Object.keys(geometry.attributes).sort()) {
    const attribute = geometry.getAttribute(name);
    if (
      !supportedAttribute.test(name) ||
      !(attribute instanceof BufferAttribute) ||
      attribute instanceof InstancedBufferAttribute ||
      attribute.usage !== StaticDrawUsage ||
      ((name === "position" || name === "normal" || name === "tangent") &&
        !(attribute.array instanceof Float32Array))
    ) {
      return undefined;
    }
    signature.push([
      name,
      attribute.array.constructor.name,
      attribute.itemSize,
      attribute.normalized,
      attribute.gpuType,
    ]);
  }
  return JSON.stringify([
    geometry.index !== null,
    geometry.morphTargetsRelative,
    signature,
  ]);
}

function cellCoordinates(box: Box3) {
  const west = Math.floor(box.min.x / regionSize);
  const east = Math.floor(box.max.x / regionSize);
  const front = Math.floor(box.min.z / regionSize);
  const back = Math.floor(box.max.z / regionSize);
  if (
    box.isEmpty() ||
    box.max.x - box.min.x > regionSize ||
    box.max.z - box.min.z > regionSize
  ) {
    return undefined;
  }
  return [west, east, front, back];
}

export function mergeWorldStaticSurfaces(root: Object3D, mergeBakedFurniture = false) {
  root.updateWorldMatrix(true, true);
  const inverse = new Matrix4().copy(root.matrixWorld).invert();
  const boundingBox = new Box3();
  const center = new Vector3();
  const groups = new Map<string, { mesh: Surface; transform: Matrix4 }[]>();

  root.traverseVisible((mesh) => {
    if (!mergeableMesh(mesh)) return;
    const position = mesh.geometry.getAttribute("position");
    if (!(position instanceof BufferAttribute)) return;
    const kind = surfaceKind(mesh, root, mergeBakedFurniture);
    const layout = attributeLayout(mesh.geometry);
    if (!kind || !layout) return;
    const transform = new Matrix4().multiplyMatrices(inverse, mesh.matrixWorld);
    if (transform.determinant() <= 0) return;
    const box = boundingBox.setFromBufferAttribute(position).applyMatrix4(transform);
    box.getCenter(center);
    const coordinates = kind.startsWith("Lounge:")
      ? [Math.sign(center.x), center.z < 1]
      : cellCoordinates(box);
    if (!coordinates) return;
    const key = JSON.stringify([kind, mesh.material.uuid, coordinates, layout]);
    const entry = { mesh, transform };
    const peers = groups.get(key);
    if (peers) peers.push(entry);
    else groups.set(key, [entry]);
  });

  const merged = new Group();
  merged.name = "Merged static building surfaces";
  const sourceMeshes: Surface[] = [];
  for (const entries of groups.values()) {
    if (entries.length < 2) continue;
    const copies = entries.map(({ mesh, transform }) =>
      mesh.geometry.clone().applyMatrix4(transform),
    );
    const geometry = mergeGeometries(copies);
    for (const copy of copies) copy.dispose();
    if (!geometry) continue;
    geometry.computeBoundingBox();
    geometry.computeBoundingSphere();
    merged.add(new Mesh(geometry, entries[0].mesh.material));
    for (const { mesh } of entries) {
      mesh.visible = false;
      sourceMeshes.push(mesh);
    }
  }
  if (merged.children.length) root.add(merged);
  return {
    batches: merged.children.length,
    sourceMeshes: sourceMeshes.length,
    dispose() {
      merged.removeFromParent();
      for (const mesh of merged.children) {
        if (mesh instanceof Mesh) mesh.geometry.dispose();
      }
      merged.clear();
      for (const mesh of sourceMeshes) mesh.visible = true;
      sourceMeshes.length = 0;
    },
  };
}
