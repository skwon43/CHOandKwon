import { type Camera, OrthographicCamera, PerspectiveCamera } from "three";
import { type StudioPlan, type StudioPoint, type StudioPose, resolveStudioCamera } from "../../../src/venue/studio-motion";
import { setStudioPoint } from "./assets";

export type ViewMode = "follow" | "free" | "observer";
export type Travel = { right: number; ahead: number; lift: number };

function limit(value: number, minimum: number, maximum: number) {
  return Math.max(minimum, Math.min(maximum, value));
}

const followHeightSpeed = 2;

function interpolate(a: StudioPoint, b: StudioPoint, factor: number): StudioPoint {
  return [a[0] + (b[0] - a[0]) * factor, a[1] + (b[1] - a[1]) * factor, a[2] + (b[2] - a[2]) * factor];
}

export function setAspect(camera: Camera, aspect: number) {
  if (camera instanceof PerspectiveCamera) camera.aspect = aspect;
  else if (camera instanceof OrthographicCamera) {
    const halfHeight = (camera.top - camera.bottom) / 2;
    camera.left = -halfHeight * aspect;
    camera.right = halfHeight * aspect;
  } else return;
  camera.updateProjectionMatrix();
}

export function createStudioCamera(plan: StudioPlan, { reuseSettledFollow = false } = {}) {
  const live = new PerspectiveCamera(57, 16 / 9, 0.07, 90);
  const easeFollowHeight = plan.walk_surfaces.some(
    (surface) => surface.public && surface.axis === "x" && surface.z0 !== surface.z1,
  );
  let yaw = 0;
  let pitch = 0.25;
  let requestedDistance = 4.7;
  let distance = requestedDistance;
  let freeFov = 57;
  let mode: ViewMode = "follow";
  let position: StudioPoint | undefined;
  let target: StudioPoint | undefined;
  let lastCollision: string | null = null;
  let settled: { x: number; y: number; floor: number; yaw: number; pitch: number; distance: number } | undefined;

  return {
    live,
    reset() {
      yaw = 0;
      pitch = 0.25;
      distance = 4.7;
      requestedDistance = distance;
      freeFov = 57;
      position = undefined;
      target = undefined;
      settled = undefined;
      lastCollision = null;
      mode = "follow";
      live.fov = 57;
      live.updateProjectionMatrix();
    },
    changeMode(next: ViewMode) {
      settled = undefined;
      mode = next;
      pitch = limit(pitch, next === "free" ? -1.3 : 0.065, next === "free" ? 1.3 : 0.70);
      live.fov = next === "free" ? freeFov : 57;
      live.updateProjectionMatrix();
    },
    rotate(dx: number, dy: number) {
      if (mode === "observer") return;
      yaw = (yaw - dx * 0.006) % (Math.PI * 2);
      pitch = limit(pitch + dy * 0.004, mode === "free" ? -1.3 : 0.065, mode === "free" ? 1.3 : 0.70);
    },
    zoom(delta: number) {
      if (mode === "follow") requestedDistance = limit(requestedDistance + delta * 0.006, 2.0, 7.6);
      if (mode === "free") {
        freeFov = limit(freeFov + delta * 0.025, 32, 77);
        live.fov = freeFov;
        live.updateProjectionMatrix();
      }
    },
    heading(travel: Travel, speed: number): [number, number] {
      const magnitude = Math.max(1, Math.hypot(travel.right, travel.ahead));
      const factor = speed / magnitude;
      const sin = Math.sin(yaw);
      const cos = Math.cos(yaw);
      return [(travel.right * cos + travel.ahead * sin) * factor, (travel.ahead * cos - travel.right * sin) * factor];
    },
    tick(pose: StudioPose, travel: Travel, dt: number) {
      if (mode === "observer") return;
      if (settled && pose.x === settled.x && pose.y === settled.y && pose.floor === settled.floor
        && yaw === settled.yaw && pitch === settled.pitch && requestedDistance === settled.distance) return;
      settled = undefined;
      const anchor: StudioPoint = [pose.x, pose.y, pose.floor + 1.28];
      const sin = Math.sin(yaw);
      const cos = Math.cos(yaw);
      if (mode === "follow") {
        const blend = 1 - Math.exp(-12 * dt);
        distance += (requestedDistance - distance) * blend;
        const back = Math.cos(pitch) * distance;
        const ideal: StudioPoint = [anchor[0] - sin * back, anchor[1] - cos * back, anchor[2] + Math.sin(pitch) * distance];
        const boom = resolveStudioCamera(plan, anchor, ideal);
        const previous = position;
        const smoothed = previous ? interpolate(previous, boom.position, blend) : boom.position;
        const heightStep = followHeightSpeed * dt;
        const desired: StudioPoint = easeFollowHeight && previous
          ? [smoothed[0], smoothed[1], limit(smoothed[2], previous[2] - heightStep, previous[2] + heightStep)]
          : smoothed;
        const blocked = resolveStudioCamera(plan, anchor, desired, previous);
        position = blocked.position;
        lastCollision = boom.hit ?? blocked.hit;
        const heightError = Math.abs(position[2] - desired[2]);
        if (easeFollowHeight && previous && blocked.hit && heightError > 0.002) {
          // A column can shorten the boom immediately. Recheck the shortened horizontal
          // position at the eased height before allowing a vertical collision correction.
          const adjusted = resolveStudioCamera(
            plan, anchor, [position[0], position[1], desired[2]], previous,
          );
          if (Math.abs(adjusted.position[2] - desired[2]) < heightError) {
            position = adjusted.position;
          }
        }
        const lookAhead: StudioPoint = [anchor[0] + sin * 1.9, anchor[1] + cos * 1.9, anchor[2] + 0.16];
        target = target ? interpolate(target, lookAhead, blend) : lookAhead;
        // Identical follow inputs need no new camera traces once both easing paths have settled.
        if (reuseSettledFollow && distance === requestedDistance
          && position.every((value, axis) => value === boom.position[axis])
          && target.every((value, axis) => value === lookAhead[axis])) {
          settled = { x: pose.x, y: pose.y, floor: pose.floor, yaw, pitch, distance };
        }
      } else {
        const from = position ?? anchor;
        const movement = this.heading(travel, 5.4 * dt);
        const desired: StudioPoint = [from[0] + movement[0], from[1] + movement[1], from[2] + travel.lift * 3 * dt];
        const blocked = resolveStudioCamera(plan, from, desired, from);
        position = blocked.position;
        lastCollision = blocked.hit;
        target = [position[0] + sin, position[1] + cos, position[2] - Math.tan(pitch)];
      }
      setStudioPoint(live.position, position);
      live.lookAt(target[0], target[2], -target[1]);
    },
    read(pose: StudioPose) {
      return {
        position,
        target,
        yaw,
        pitch,
        distance: position ? Math.hypot(position[0] - pose.x, position[1] - pose.y, position[2] - pose.floor - 1.28) : 0,
        requestedDistance,
        lastCollision,
      };
    },
  };
}
