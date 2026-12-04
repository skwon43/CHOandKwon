import { Group, InstancedMesh, Matrix4, Mesh, type Object3D, Vector3 } from "three";

export function instanceInterior(root: Object3D, skip: (mesh: Mesh) => boolean = () => false) {
  root.updateMatrixWorld(true);
  const batches = new Map<string, Mesh[]>();
  const inheritedName = /^(?:AR2 (?:West|East)(?:Sofa|Table)|AR2 Lamp Lounge(?:West|East)|AR2 Lamp (?:West|East))/;
  const position = new Vector3();
  root.traverse((object) => {
    if (!(object instanceof Mesh) || Array.isArray(object.material) || object.material.transparent || skip(object)) return;
    let entitled = false;
    for (let parent: Object3D | null = object; parent && parent !== root; parent = parent.parent) {
      const name = String(parent.userData.name ?? parent.name);
      if (inheritedName.test(name)) { entitled = true; break; }
    }
    if (!entitled) return;
    object.getWorldPosition(position);
    const region = `${Math.sign(position.x)}:${position.z < 1 ? "back" : "front"}`;
    const key = `${region}:${object.geometry.uuid}:${object.material.uuid}`;
    const peers = batches.get(key);
    if (peers) peers.push(object);
    else batches.set(key, [object]);
  });
  const instances = new Group();
  instances.name = "AR2 Linked interior instances";
  const inverse = new Matrix4().copy(root.matrixWorld).invert();
  let hidden = 0;
  for (const peers of batches.values()) {
    if (peers.length < 2) continue;
    const source = peers[0];
    const batch = new InstancedMesh(source.geometry, source.material, peers.length);
    for (let i = 0; i < peers.length; i += 1) {
      batch.setMatrixAt(i, new Matrix4().multiplyMatrices(inverse, peers[i].matrixWorld));
      peers[i].visible = false;
      hidden += 1;
    }
    batch.instanceMatrix.needsUpdate = true;
    batch.computeBoundingSphere();
    instances.add(batch);
  }
  root.add(instances);
  return { batches: instances.children.length, sourceMeshes: hidden };
}
