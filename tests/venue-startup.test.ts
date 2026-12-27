import {
  AnimationClip,
  BoxGeometry,
  Group,
  type InstancedMesh,
  Matrix4,
  Mesh,
  MeshStandardMaterial,
  PerspectiveCamera,
  Vector3,
} from "three";
import { afterEach, expect, it, vi } from "vitest";
import { createVoiceStandby } from "../src/showcase/voice-standby";
import { createWorldCrowd } from "../src/venue/world-crowd";

afterEach(() => {
  vi.useRealTimers();
});

function fixture() {
  vi.useFakeTimers();
  const close = vi.fn();
  const create = vi.fn(() => ({ close }) as unknown as RTCPeerConnection);
  return { create, close, standby: createVoiceStandby(create) };
}
it("only creates one standby peer and transfers ownership just once", () => {
  const { create, close, standby } = fixture();
  standby.prepare(() => true);
  standby.prepare(() => true);
  vi.advanceTimersByTime(61);
  expect(create).toHaveBeenCalledTimes(1);
  expect(standby.take()).toBe(create.mock.results[0].value);
  vi.advanceTimersByTime(20000);
  standby.clear();
  expect(close).not.toHaveBeenCalled();
  standby.take().close();
  expect(create).toHaveBeenCalledTimes(2);
});
it("does not prepare after permission is withdrawn, on cancellation, or after a fast offer", () => {
  const { create, standby } = fixture();
  let active = true;
  standby.prepare(() => active);
  active = false;
  vi.advanceTimersByTime(100);
  standby.prepare(() => true);
  standby.clear();
  vi.advanceTimersByTime(100);
  expect(create).not.toHaveBeenCalled();
  standby.prepare(() => true);
  standby.take().close();
  vi.advanceTimersByTime(20000);
  expect(create).toHaveBeenCalledTimes(1);
});
it("closes unused peers at expiry and on disconnect and falls back after native failure", () => {
  const { create, close, standby } = fixture();
  standby.prepare(() => true);
  vi.advanceTimersByTime(10061);
  expect(close).toHaveBeenCalledTimes(1);
  standby.prepare(() => true);
  vi.advanceTimersByTime(100);
  standby.clear();
  standby.clear();
  expect(close).toHaveBeenCalledTimes(2);
  create.mockImplementationOnce(() => {
    throw new Error("Busy");
  });
  standby.prepare(() => true);
  vi.advanceTimersByTime(100);
  expect(standby.take()).toBeDefined();
});
it("keeps dancing back rows in one stable batch across phase and capacity boundaries", () => {
  const root = new Group();
  const geometry = new BoxGeometry(0.45, 1.75, 0.3);
  const material = new MeshStandardMaterial();
  root.add(new Mesh(geometry, material));
  const group = createWorldCrowd({
    root,
    idle: new AnimationClip("Idle", 3, []),
    walk: new AnimationClip("Walk", 1, []),
  });
  const camera = new PerspectiveCamera(55, 1.6, 0.05, 100);
  const actor = new Group();
  const clock = { beat: 0, period: 0.6, energy: 1, accent: 0.8 };
  let original: InstancedMesh | undefined;
  const matrix = new Matrix4();
  try {
    group.prime(camera, clock);
    expect(group.root.children.length).toBeGreaterThan(0);
    expect(group.root.children.every((child) => !child.visible)).toBe(true);
    const primed = group.root.children[0];
    for (const n of [8, 16, 20, 30]) {
      group.begin(camera, 720, n, n / 9, "balanced", 28, 0, true);
      expect(group.limited).toBe(n >= 16);
      clock.beat = n / 10;
      for (let i = 0; i < n; i++) {
        actor.position.set(i * 0.3, 0, -10);
        group.place(
          i % 2 ? "mid" : "far",
          actor,
          "idle",
          i,
          clock,
          i,
          (i % 9) + 1,
          i,
          0.15,
        );
      }
      group.end();
      const meshes = group.root.children.filter((m) => m.visible);
      expect(meshes).toHaveLength(1);
      const batch = meshes[0] as InstancedMesh;
      original ??= batch;
      expect(batch).toBe(original);
      expect(batch).toBe(primed);
      expect(batch.count).toBe(n);
      batch.getMatrixAt(n - 1, matrix);
      const p = new Vector3().setFromMatrixPosition(matrix);
      expect(p.x).toBeCloseTo((n - 1) * 0.3);
      expect(p.y).toBeGreaterThanOrEqual(0.149);
    }
  } finally {
    group.dispose();
    geometry.dispose();
    material.dispose();
  }
});
