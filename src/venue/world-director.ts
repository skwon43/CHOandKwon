import { type PerspectiveCamera, Vector3 } from "three";
import { resolveStudioCamera, type StudioPlan } from "./studio-motion";
import type { CameraMode } from "./world-show";

export function concertShot(
  mode: CameraMode,
  t: number,
  reduced: boolean,
  artist: boolean,
) {
  if (mode !== "cinema") return mode;
  if (reduced) return "stage";
  const beat = ((t % 16) + 16) % 16;
  if (!artist) return beat < 8 ? "stage" : "crane";
  return beat < 4 ? "portrait" : beat < 8 ? "stage" : beat < 12 ? "shoulder" : "crane";
}

export function createDirector() {
  const focus = new Vector3(),
    eye = new Vector3(),
    aim = new Vector3();
  let shot: CameraMode = "stage",
    previous: CameraMode | undefined;
  return {
    get shot() {
      return shot;
    },
    frame(
      view: PerspectiveCamera,
      plan: StudioPlan,
      mode: CameraMode,
      seconds: number,
      reduced: boolean,
      artist: boolean,
      subject: Vector3,
      dt: number,
    ) {
      shot = concertShot(mode, seconds, reduced, artist);
      if (previous !== shot || reduced || focus.distanceToSquared(subject) > 16)
        focus.copy(subject);
      else focus.lerp(subject, 1 - Math.exp(-dt * 6));
      previous = shot;
      const sway = reduced ? 0 : Math.sin(seconds * 0.43);
      const dolly = reduced ? 0 : Math.cos(seconds * 0.33);
      const x = focus.x,
        z = focus.z;
      aim.set(x, 2.02, z);
      if (shot === "shoulder") {
        eye.set(x + 0.57 + 0.12 * sway, 2.64, z - 1.25);
        aim.set(x * 0.46, 1.74, z + 5.9);
      } else if (shot === "portrait") {
        eye.set(x + 0.85 * sway, 2.08 + 0.1 * dolly, z + 2.14 + 0.28 * dolly);
        aim.y = 2.03;
      } else if (shot === "crane") {
        eye.set(3.4 * sway, 4.05, -2.85 + 0.65 * dolly);
        aim.set(x * 0.58, 1.62, -8.8);
      } else {
        eye.set(2.3 * sway, 2.26 + 0.31 * dolly, -0.91 - 1.02 * (1 - dolly));
        aim.set(x * 0.54, 2.08, -9.78);
      }
      const safe = resolveStudioCamera(
        plan,
        [x, -z, 2.22],
        [eye.x, -eye.z, eye.y],
      ).position;
      view.position.set(safe[0], safe[2], -safe[1]);
      if (
        view.position.distanceToSquared(aim) < 0.44 ||
        (shot === "shoulder" && view.position.z > z - 0.48)
      ) {
        view.position.set(0, 2.4, -3.4);
        aim.set(x, 2.04, z);
      }
      view.lookAt(aim);
    },
  };
}
