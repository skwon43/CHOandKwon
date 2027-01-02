import {
  AnimationClip,
  AnimationMixer,
  type Object3D,
  QuaternionKeyframeTrack,
  VectorKeyframeTrack,
} from "three";
import bank from "../../public/world/b03-motion.json";
import type { ClubPose } from "./world-club-pose";

function gait(name: string, frames: number[][]) {
  const keys = [...frames, frames[0]];
  const time = keys.map((_, i) => i / frames.length);
  const track = (offset: number, size: number) =>
    keys.flatMap((row) => row.slice(offset, offset + size).map((n) => n / 10000));
  return new AnimationClip(name, 1, [
    new VectorKeyframeTrack("pelvis.position", time, track(0, 3)),
    ...bank.bones.map(
      (bone, i) =>
        new QuaternionKeyframeTrack(`${bone}.quaternion`, time, track(3 + i * 4, 4)),
    ),
  ]);
}

// Share immutable tracks. Mixers, phase and weights belong to the individual rig.
const walk = gait("Walk", bank.walk);
const jog = gait("Jog", bank.jog);
export function createStride(rig: Object3D, idleClip: AnimationClip) {
  const mixer = new AnimationMixer(rig);
  const idle = mixer.clipAction(idleClip).play();
  const step = mixer.clipAction(walk).play();
  const run = mixer.clipAction(jog).play();
  step.paused = run.paused = true;
  let weight = 0,
    fast = 0,
    phase = 0,
    velocity = 0;
  return {
    get phase() {
      return phase;
    },
    get weight() {
      return weight;
    },
    get jog() {
      return fast * weight;
    },
    get idleTime() {
      return idle.time;
    },
    tick(dt: number, distance: number, moving: boolean, seated = false) {
      if (seated) {
        weight = fast = velocity = phase = 0;
      } else if (dt > 0) {
        // The observer's interpolated positions arrive in bursts. Smooth the
        // estimate, but advance feet by actual displacement, including at walls.
        const travelled = moving ? Math.min(distance, dt * 4.5) : 0;
        velocity += (travelled / dt - velocity) * (1 - Math.exp(-dt * 10));
        const target = Math.min(1, Math.max(0, (velocity - 2.15) / 1.05));
        fast += (target - fast) * (1 - Math.exp(-dt * 13));
        weight +=
          ((moving ? 1 : 0) - weight) * (1 - Math.exp(-dt * (moving ? 20 : 16)));
        if (weight < 0.001) weight = 0;
        if (fast < 0.001) fast = 0;
        if (weight === 0) phase = 0;
        else phase = (phase + travelled / (1.5 + 0.49 * fast)) % 1;
      }
      idle.setEffectiveWeight(1 - weight);
      step.time = run.time = phase;
      step.setEffectiveWeight(weight * (1 - fast));
      run.setEffectiveWeight(weight * fast);
      step.enabled = weight > 0;
      run.enabled = fast > 0 && weight > 0;
      mixer.update(dt);
    },
    dispose() {
      mixer.stopAllAction();
      mixer.uncacheRoot(rig);
    },
  };
}

// Sample the captured phrasing on the same four-beat clock as the authored
// choreography. Leave accent hits, hand shapes and the jump/pivot intact.
export function addCapture(
  pose: ClubPose,
  move: number,
  weight: number,
  beat: number,
  side: number,
) {
  const frames = move === 2 ? bank.moon : move === 5 ? bank.charleston : bank.salsa;
  // Align the lifted foot of the captured step with the free foot of
  // the skate and running-man routines before blending the ankle targets.
  const phrase = beat % 4;
  const offset = move === 2 ? phrase + 0.8 : move === 5 ? phrase * 2 + 0.13 : phrase;
  const p = ((((offset % 4) + 4) % 4) * frames.length) / 4;
  const i = Math.floor(p) % frames.length,
    a = frames[i],
    b = frames[(i + 1) % frames.length];
  const t = p - Math.floor(p);
  const read = (n: number) => (a[n] + (b[n] - a[n]) * t) * 0.001;
  const mirror = side < 0 ? -1 : 1;
  pose.x += read(0) * weight * mirror;
  pose.drop += read(1) * weight;
  pose.pitch += read(2) * weight;
  pose.twist += read(3) * weight * mirror;
  pose.lean += read(4) * weight * mirror;
  pose.look -= read(3) * weight * mirror * 0.55;
  pose.nod -= read(2) * weight * 0.48;
  for (let limb = 0; limb < 2; limb++) {
    const k = 5 + (mirror === 1 ? limb : 1 - limb) * 6;
    const target = pose.limbs[limb];
    target.arm(weight, read(k), read(k + 1), read(k + 2), 0.16);
    if (move !== 1) {
      const height = read(k + 4);
      const free = Math.min(1, height / 0.06);
      target.foot(weight, read(k + 3) * free, height, read(k + 5) * free, free * 0.22);
    }
  }
}
