import {
  Group,
  InstancedMesh,
  Matrix4,
  Mesh,
  MeshStandardMaterial,
  type Object3D,
  SkinnedMesh,
  Vector3,
} from "three";

const loungeName = /^AR2 (?:West|East)(?:Sofa|Table)|^AR2 Lamp (?:Lounge)?(?:West|East)/;
const stoolName = /^AR2 Bar \| Stool [1-4] finished asset$/;

export function instanceInterior(root: Object3D, skip: (mesh: Mesh) => boolean = () => false) {
  root.updateMatrixWorld(true);
  const batches = new Map<string, Mesh[]>();
  const position = new Vector3();

  root.traverseVisible((object) => {
    if (
      !(object instanceof Mesh) || object instanceof InstancedMesh || object instanceof SkinnedMesh
      || object.children.length > 0 || object.morphTargetInfluences || Array.isArray(object.material) || object.material.transparent
      || (object.material instanceof MeshStandardMaterial && object.material.lightMap) || skip(object)
    ) return;

    let boundary: number | undefined;
    for (let parent: Object3D | null = object; parent && parent !== root; parent = parent.parent) {
      const name = String(parent.userData.name ?? parent.name);
      if (loungeName.test(name)) {
        boundary = 1;
        break;
      }
      if (stoolName.test(name)) {
        boundary = 13.1;
        break;
      }
    }
    if (boundary === undefined) return;

    object.getWorldPosition(position);
    const key = [
      boundary, Math.sign(position.x), position.z < boundary ? "back" : "front",
      object.geometry.uuid, object.material.uuid, object.layers.mask, object.renderOrder,
      object.castShadow, object.receiveShadow, object.frustumCulled,
    ].join(":");
    const peers = batches.get(key);
    if (peers) peers.push(object);
    else batches.set(key, [object]);
  });

  const instances = new Group();
  instances.name = "AR2 Linked interior instances";
  const inverse = new Matrix4().copy(root.matrixWorld).invert();
  const instanceMatrix = new Matrix4();
  let hidden = 0;
  for (const peers of batches.values()) {
    if (peers.length < 2) continue;
    const source = peers[0];
    const batch = new InstancedMesh(source.geometry, source.material, peers.length);
    batch.layers.mask = source.layers.mask;
    batch.renderOrder = source.renderOrder;
    batch.castShadow = source.castShadow;
    batch.receiveShadow = source.receiveShadow;
    batch.frustumCulled = source.frustumCulled;
    for (let index = 0; index < peers.length; index += 1) {
      batch.setMatrixAt(index, instanceMatrix.multiplyMatrices(inverse, peers[index].matrixWorld));
      peers[index].visible = false;
      hidden += 1;
    }
    batch.instanceMatrix.needsUpdate = true;
    batch.computeBoundingSphere();
    instances.add(batch);
  }
  if (instances.children.length) root.add(instances);
  return { batches: instances.children.length, sourceMeshes: hidden };
}
