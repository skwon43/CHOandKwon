import type { StudioPlan, StudioPose, StudioRole } from "./studio-motion";
import { moveStudioPlayer } from "./studio-motion";

async function loadRapier() {
  const physics = await import("@dimforge/rapier3d-compat");
  await physics.init();
  return physics;
}
let pending: ReturnType<typeof loadRapier> | undefined;

// Only the local performer or listener needs a controller. The static shell
// never integrates rigid bodies and network movement still uses the same plan.
export async function createVenueMotor(plan: StudioPlan, signal: AbortSignal) {
  pending ??= loadRapier().catch((error) => {
    pending = undefined;
    throw error;
  });
  const api = await pending;
  if (signal.aborted) return;
  const world = new api.World({ x: 0, y: 0, z: 0 });
  const labels = new Map<number, string>();
  const { radius, height } = plan.avatar;
  const skin = 0.004;
  try {
    for (const { min, max, id, kind } of plan.collision_boxes) {
      const desc = api.ColliderDesc.cuboid(
        (max[0] - min[0]) / 2,
        (max[2] - min[2]) / 2,
        (max[1] - min[1]) / 2,
      )
        .setTranslation(
          (min[0] + max[0]) / 2,
          (min[2] + max[2]) / 2,
          -(min[1] + max[1]) / 2,
        )
        .setCollisionGroups(kind === "access" ? 0x0002ffff : 0x0001ffff);
      labels.set(world.createCollider(desc).handle, id);
    }
    const player = world.createCollider(
      api.ColliderDesc.capsule(height / 2 - radius, radius - skin * 0.5),
    );
    const controller = world.createCharacterController(skin);
    controller.setSlideEnabled(true);
    world.updateSceneQueries();
    let count = 0;
    return {
      get steps() {
        return count;
      },
      move(from: StudioPose, desired: readonly [number, number], role: StudioRole) {
        const [dx, dy] = desired;
        if (!Number.isFinite(dx + dy) || (!dx && !dy))
          return moveStudioPlayer(plan, from, desired, role);
        player.setTranslation({ x: from.x, y: from.floor + height / 2, z: -from.y });
        controller.computeColliderMovement(
          player,
          { x: dx, y: 0, z: -dy },
          undefined,
          role === "performer" ? 0xffff0001 : 0xffff0003,
        );
        count++;
        const delta = controller.computedMovement();
        // A box edge can push a capsule up. Only explicit ramps and steps in
        // the shared walk surfaces are allowed to change elevation.
        const moved = moveStudioPlayer(plan, from, [delta.x, -delta.z], role);
        if (!moved.hit && controller.numComputedCollisions()) {
          const contact = controller.computedCollision(0)?.collider;
          if (contact) moved.hit = labels.get(contact.handle) ?? null;
        }
        return moved;
      },
      dispose() {
        world.free();
      },
    };
  } catch (error) {
    world.free();
    throw error;
  }
}

// Integrate acceleration in camera space. Immediate reset on input capture,
// seating, blur or a camera switch prevents drift into another interaction.
export function createTravel() {
  let x = 0,
    y = 0;
  const vector = { right: 0, ahead: 0, distance: 0 };
  return {
    reset() {
      x = y = 0;
    },
    tick(right: number, ahead: number, sprint: boolean, dt: number) {
      const input = Math.hypot(right, ahead);
      const speed = (sprint ? 3.6 : 1.94) / Math.max(1, input);
      const dx = right * speed - x,
        dy = ahead * speed - y;
      const change = Math.hypot(dx, dy);
      const rate = !input ? 31 : x * right + y * ahead < 0 ? 37 : 20;
      const scale = change ? Math.min(1, (rate * dt) / change) : 0;
      x += dx * scale;
      y += dy * scale;
      const length = Math.hypot(x, y);
      vector.right = length ? x / length : 0;
      vector.ahead = length ? y / length : 0;
      vector.distance = length * dt;
      return vector;
    },
  };
}
