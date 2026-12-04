import { Box3, type Camera, type Object3D, Vector3 } from "three";
import { InstancedMesh, LoadingManager, type Material, Mesh, SkinnedMesh, Texture } from "three";
import { GLTFLoader } from "three/addons/loaders/GLTFLoader.js";
import type { StudioPlan, StudioPoint } from "../../../src/venue/studio-motion";

export type WorldPlan = Omit<StudioPlan, "markers" | "zones"> & {
  cameras: { id: string; target: StudioPoint }[];
  markers: { id: string; kind: string; position: StudioPoint }[];
  zones: { id: string; label: string; bounds: readonly [number, number, number, number] }[];
};

export function studioPoint(vector: Vector3): StudioPoint {
  return [vector.x, -vector.z, vector.y];
}

export function setStudioPoint(vector: Vector3, [x, y, z]: StudioPoint) {
  return vector.set(x, z, -y);
}

export type StudioModel = {
  root: Object3D;
  cameras: Map<string, Camera>;
  cutaway: Object3D[];
  proxies: Object3D[];
  meshes: number;
};

const inspectionCameras = new Set(["AR2-Lounge", "AR2-Bar", "AR2-Terraces"]);

const manager = new LoadingManager();
manager.setURLModifier((url) => {
  if (url.startsWith("blob:") || url.startsWith("data:")) return url;
  throw new Error("GLB에 내장된 리소스만 사용할 수 있습니다.");
});
const loader = new GLTFLoader(manager);

export async function studioBuffer(url: string) {
  const response = await fetch(url, { cache: "no-store" });
  if (!response.ok) throw new Error(`GLB 요청 실패 (HTTP ${response.status})`);
  return response.arrayBuffer();
}

export function disposeAsset(root: Object3D) {
  root.removeFromParent();
  const resources = new Set<{ dispose(): void }>();
  root.traverse((object) => {
    if (!(object instanceof Mesh)) return;
    resources.add(object.geometry);
    const materials: Material[] = Array.isArray(object.material) ? object.material : [object.material];
    for (const material of materials) {
      resources.add(material);
      for (const value of Object.values(material)) {
        if (value instanceof Texture) resources.add(value);
      }
    }
    if (object instanceof SkinnedMesh) resources.add(object.skeleton);
    if (object instanceof InstancedMesh) resources.add(object);
  });
  for (const resource of resources) resource.dispose();
}

function readBox(object: Object3D) {
  const box = new Box3().setFromObject(object, true);
  return {
    min: [box.min.x, -box.max.z, box.min.y],
    max: [box.max.x, -box.min.z, box.max.y],
  };
}

function same(expected: readonly number[], actual: readonly number[]) {
  return expected.length === actual.length && expected.every((number, i) => Math.abs(number - actual[i]) < 0.01);
}

function addUnique<T>(index: Map<string, T>, key: string, value: T) {
  if (index.has(key)) throw new Error(`중복 공간 ID ${key}`);
  index.set(key, value);
}

export async function readVenueModel(buffer: ArrayBuffer, plan: WorldPlan): Promise<StudioModel> {
  if (buffer.byteLength < 20 || new DataView(buffer).getUint32(0, true) !== 0x46546c67) {
    throw new Error("유효한 GLB 파일이 아닙니다.");
  }
  const { scene: root } = await loader.parseAsync(buffer, "");
  try {
    root.updateMatrixWorld(true);
    const model: StudioModel = { root, cameras: new Map(), cutaway: [], proxies: [], meshes: 0 };
    const colliders = new Map<string, ReturnType<typeof readBox>>();
    const walks = new Map<string, ReturnType<typeof readBox>>();
    const markers = new Map<string, StudioPoint>();
    root.traverse((object) => {
      const name = object.userData.name ?? object.name;
      if (object.type === "OrthographicCamera" || object.type === "PerspectiveCamera") {
        addUnique(model.cameras, name, object as Camera);
      }
      if (name.startsWith("Ceiling_")) model.cutaway.push(object);
      if (object.userData.walk_surface_id) addUnique(walks, object.userData.walk_surface_id, readBox(object));
      if (object.userData.marker_id) {
        addUnique(markers, object.userData.marker_id, studioPoint(object.getWorldPosition(new Vector3())));
      }
      if (name.startsWith("Collider_")) {
        const id = object.userData.collision_id;
        if (name !== `Collider_${id}`) throw new Error(`충돌체 ID 불일치 ${name}`);
        addUnique(colliders, id, readBox(object));
        model.proxies.push(object);
        object.visible = false;
      }
      if (object instanceof Mesh && !hasColliderParent(object)) model.meshes += 1;
    });
    const contractCameras = [...model.cameras.keys()].filter((name) => !inspectionCameras.has(name));
    if (colliders.size !== plan.collision_boxes.length || walks.size !== plan.walk_surfaces.length
      || markers.size !== plan.markers.length || contractCameras.length !== plan.cameras.length) {
      throw new Error("GLB와 공간 명세의 충돌체·보행면·마커·카메라 개수가 다릅니다.");
    }
    for (const item of plan.collision_boxes) {
      const bounds = colliders.get(item.id);
      if (!bounds || !same(item.min, bounds.min) || !same(item.max, bounds.max)) throw new Error(`충돌 경계 불일치 ${item.id}`);
    }
    for (const item of plan.walk_surfaces) {
      const bounds = walks.get(item.id);
      const [left, front, right, back] = item.bounds;
      if (!bounds || !same([left, front, right, back, Math.max(item.z0, item.z1)], [
        ...bounds.min.slice(0, 2), ...bounds.max.slice(0, 2), bounds.max[2],
      ])) throw new Error(`보행 경계 불일치 ${item.id}`);
    }
    for (const item of plan.markers) {
      const position = markers.get(item.id);
      if (!position || !same(item.position, position)) throw new Error(`마커 위치 불일치 ${item.id}`);
    }
    if (!plan.cameras.every(({ id }) => model.cameras.has(id))) throw new Error("REF 카메라 구성이 다릅니다.");
    return model;
  } catch (error) {
    disposeAsset(root);
    throw error;
  }
}

function hasColliderParent(object: Object3D) {
  for (let current: Object3D | null = object; current; current = current.parent) {
    if ((current.userData.name ?? current.name).startsWith("Collider_")) return true;
  }
  return false;
}

export async function readAvatar() {
  const gltf = await loader.parseAsync(await studioBuffer("/assets/avatar.glb"), "");
  const bounds = new Box3().setFromObject(gltf.scene, true);
  const idle = gltf.animations.find((clip) => clip.name === "Idle");
  const walk = gltf.animations.find((clip) => clip.name === "Walk");
  let skinned = false;
  gltf.scene.traverse((object) => { if (object instanceof SkinnedMesh) skinned = true; });
  if (!idle || !walk || !skinned || Math.abs(bounds.max.y - 1.75) > 0.025 || Math.abs(bounds.min.y) > 0.025) {
    disposeAsset(gltf.scene);
    throw new Error("아바타 스킨, 1.75m 높이 또는 Idle/Walk 클립을 확인할 수 없습니다.");
  }
  return { root: gltf.scene, idle, walk };
}

export type AvatarAsset = Awaited<ReturnType<typeof readAvatar>>;
