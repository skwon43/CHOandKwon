import {
  BoxGeometry,
  type BufferGeometry,
  CircleGeometry,
  Color,
  CylinderGeometry,
  DirectionalLight,
  Group,
  HemisphereLight,
  IcosahedronGeometry,
  Mesh,
  MeshBasicMaterial,
  MeshLambertMaterial,
  type Object3D,
  OrthographicCamera,
  RingGeometry,
  Scene,
  WebGLRenderer,
} from "three";
import { avatarColors, type Guest, type Position } from "./presence";

function box(
  parent: Object3D,
  size: [number, number, number],
  at: [number, number, number],
  color: string,
) {
  const mesh = new Mesh(new BoxGeometry(...size), new MeshLambertMaterial({ color }));
  mesh.position.set(...at);
  parent.add(mesh);
  return mesh;
}

function floorMark(
  parent: Object3D,
  geometry: BufferGeometry,
  x: number,
  y: number,
  z: number,
  color: string,
) {
  const mesh = new Mesh(geometry, new MeshBasicMaterial({ color }));
  mesh.rotation.x = -Math.PI / 2;
  mesh.position.set(x, y, z);
  parent.add(mesh);
}

function buildClub(scene: Scene) {
  box(scene, [12.4, 0.46, 13.5], [0, -0.25, -1], "#35313e");
  box(scene, [12.6, 3.8, 0.3], [0, 1.7, -7.65], "#413747");
  for (const side of [-1, 1]) {
    const x = side * 6.05;
    box(scene, [0.3, 2.3, 4.3], [x, 1.05, -5.35], "#302737");
    box(scene, [0.25, 0.45, 8.6], [x, 0.13, 1.05], "#302737");
    box(scene, [1, 1.8, 0.7], [side * 4.65, 1.45, -5.2], "#17151f");
    box(scene, [0.68, 0.7, 0.04], [side * 4.65, 1.42, -4.83], "#534759");
    box(scene, [0.24, 3.1, 0.26], [side * 3.8, 2.05, -6.85], "#292631");
    floorMark(scene, new CircleGeometry(1.15, 24), side * 1.9, 0.54, -4.7, "#5c486c");
  }

  box(scene, [10.7, 0.6, 3.9], [0, 0.23, -5.1], "#514355");
  box(scene, [10.6, 0.08, 0.08], [0, 0.32, -3.12], "#a88aa8");
  box(scene, [7.9, 0.24, 0.23], [0, 3.5, -6.85], "#332939");
  box(scene, [1.65, 0.86, 0.73], [0, 0.95, -5.42], "#1d1a27");
  box(scene, [1.74, 0.07, 0.78], [0, 1.41, -5.42], "#9c849e");

  for (const x of [-2.7, -0.9, 0.9, 2.7]) {
    box(scene, [0.4, 0.22, 0.37], [x, 3.26, -6.76], "#746283");
    box(scene, [0.28, 0.12, 0.025], [x, 3.24, -6.56], "#c2a1cc");
  }

  for (const x of [-4.8, -2.4, 0, 2.4, 4.8]) {
    box(scene, [0.018, 0.012, 7.7], [x, -0.01, 1.2], "#4b4353");
  }

  scene.add(new HemisphereLight("#d9cafc", "#605262", 2.1));
  const key = new DirectionalLight("#f6d0b6", 2.3);
  key.position.set(-4, 7, 4);
  scene.add(key);
}

function createAvatar(guest: Guest, isLocal: boolean) {
  const avatar = new Group();
  const color = avatarColors[guest.colorIndex] ?? avatarColors[0];
  box(avatar, [0.16, 0.36, 0.22], [-0.12, 0.2, 0], "#4e465a");
  box(avatar, [0.16, 0.36, 0.22], [0.12, 0.2, 0], "#4e465a");
  const torso = new Mesh(
    new CylinderGeometry(0.28, 0.22, 0.49, 5),
    new MeshLambertMaterial({ color }),
  );
  torso.position.y = 0.58;
  avatar.add(torso);
  const head = new Mesh(
    new IcosahedronGeometry(0.205),
    new MeshLambertMaterial({ color: "#ded0df" }),
  );
  head.position.y = 0.99;
  avatar.add(head);
  floorMark(
    avatar,
    isLocal ? new RingGeometry(0.32, 0.39, 24) : new CircleGeometry(0.33, 16),
    0,
    0.012,
    0,
    isLocal ? "#f1d5fb" : "#423e4f",
  );
  return avatar;
}

function disposeMeshes(root: Object3D) {
  root.traverse((object) => {
    if (object instanceof Mesh) {
      object.geometry.dispose();
      object.material.dispose();
    }
  });
}

export function createVenueScene(host: HTMLElement, onUnavailable: () => void) {
  const canvas = document.createElement("canvas");
  const context = canvas.getContext("webgl2", { antialias: true, alpha: false });
  if (!context) return null;

  const renderer = new WebGLRenderer({ canvas, context, antialias: true });
  renderer.setPixelRatio(Math.min(window.devicePixelRatio, 1.5));
  canvas.addEventListener("webglcontextlost", onUnavailable);
  host.append(canvas);

  const scene = new Scene();
  scene.background = new Color("#131018");
  const camera = new OrthographicCamera(-8, 8, 6, -6, 0.1, 60);
  camera.position.set(0, 11.5, 15.5);
  camera.lookAt(0, 0.2, -1.6);
  buildClub(scene);

  const avatars = new Map<string, Group>();

  function render() {
    renderer.render(scene, camera);
  }

  function resize() {
    const { clientWidth: width, clientHeight: height } = host;
    if (!width || !height) return;
    const aspect = width / height;
    const halfHeight = Math.max(6.2, 7.1 / aspect);
    camera.top = halfHeight;
    camera.bottom = -halfHeight;
    camera.left = -halfHeight * aspect;
    camera.right = halfHeight * aspect;
    camera.updateProjectionMatrix();
    renderer.setSize(width, height, false);
    render();
  }

  const observer = new ResizeObserver(resize);
  observer.observe(host);
  resize();

  return {
    update(guests: Guest[], selfId: string | undefined, local: Position | null) {
      const active = new Set(guests.map((guest) => guest.id));
      for (const [id, avatar] of avatars) {
        if (active.has(id)) continue;
        scene.remove(avatar);
        disposeMeshes(avatar);
        avatars.delete(id);
      }

      for (const guest of guests) {
        const isLocal = guest.id === selfId;
        let avatar = avatars.get(guest.id);
        if (!avatar) {
          avatar = createAvatar(guest, isLocal);
          avatars.set(guest.id, avatar);
          scene.add(avatar);
        }
        const position = isLocal && local ? local : guest;
        avatar.position.set(position.x, 0.015, position.z);
      }
      render();
    },

    dispose() {
      observer.disconnect();
      canvas.removeEventListener("webglcontextlost", onUnavailable);
      disposeMeshes(scene);
      renderer.dispose();
      renderer.forceContextLoss();
      canvas.remove();
    },
  };
}
