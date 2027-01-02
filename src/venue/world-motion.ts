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

// Add measured phrasing without replacing the supporting foot, the jump
// trajectory or the hand that carries the mic. Frames are normalized offline.
// The scratch row is consumed synchronously and never retained by a dancer.
const channels = new Float64Array(11);
const accents = [
  null,
  null,
  bank.roll,
  bank.lock,
  null,
  bank.drop,
  bank.liquid,
  bank.jump,
  bank.spin,
];

function addAccent(
  pose: ClubPose,
  move: number,
  w: number,
  beat: number,
  side: number,
  period: number,
) {
  const take = accents[move - 1];
  if (!take) return;
  const t = ((beat % 4) + 4) % 4;
  let at = t,
    airborne = 0;
  if (move === 8) {
    // Match the two captured peaks to the actual airtime at this tempo.
    const tick = t % 2,
      flight = Math.min(0.48 / period, 0.88);
    const land = 0.55 + flight;
    const progress = Math.max(0, Math.min(1, (tick - 0.55) / flight));
    airborne = 4 * progress * (1 - progress);
    at =
      t -
      tick +
      (tick < 0.55
        ? (tick * 0.5) / 0.55
        : tick < land
          ? 0.5 + (tick - 0.55) / flight
          : 1.5 + ((tick - land) * 0.5) / (2 - land));
  }
  const pos = (at * take.length) / 4;
  const i = Math.floor(pos),
    f = pos - i;
  const a = take[i % take.length],
    b = take[(i + 1) % take.length];
  for (let j = 0; j < channels.length; j++)
    channels[j] = (a[j] + (b[j] - a[j]) * f) * 0.001;
  const x = channels[0],
    y = channels[1],
    bend = channels[2],
    tilt = channels[3],
    turn = channels[4];
  const ly = channels[5],
    lf = channels[6],
    le = channels[7];
  const ry = channels[8],
    rf = channels[9],
    re = channels[10];
  const lead = pose.limbs[side > 0 ? 1 : 0],
    trail = pose.limbs[side > 0 ? 0 : 1];
  const signed = w * side;
  switch (move) {
    case 3: {
      // Push the hip off centre. Let the ribs and the high wrist lag behind.
      pose.x += signed * 0.058 * x;
      pose.z += w * 0.037 * y;
      pose.drop += w * (0.021 - 0.029 * y);
      pose.twist += signed * 0.35 * turn;
      pose.lean += signed * 0.24 * tilt;
      pose.chest += w * (0.26 * bend - 0.17 * turn);
      pose.look -= signed * 0.34 * turn;
      pose.nod -= w * 0.18 * y;
      lead.arm(w, 0.33 * lf, 0.31 + 0.26 * turn, 0.44 * ly, -0.33 * turn, 0.52 * le);
      trail.arm(w, 0.3 * y, 0.19 - 0.16 * x, 0.42 * x, 0.22 * rf, -0.43 * x);
      break;
    }
    case 4: {
      // Stop the lead elbow on each double hit and recoil through the ribs.
      pose.twist -= signed * 0.23 * turn;
      pose.chest += w * 0.23 * (lf + rf);
      pose.nod -= w * 0.23 * Math.max(lf, rf);
      pose.lean += signed * 0.13 * tilt;
      pose.z += w * (0.022 * (le + re));
      lead.arm(w, 0.26 * ly, 0.13 + 0.13 * le, -0.1 * lf, 0.23 * (1 - lf), 0.38 * le);
      trail.arm(w, 0.26 * ry, 0.13 + 0.13 * re, -0.1 * rf, 0.23 * (1 - rf), 0.38 * re);
      break;
    }
    case 6: {
      // Catch the weight twice in the low part. Throw one shoulder up first.
      const low = Math.max(0, Math.min(1, 1.6 - Math.abs(t - 1.55) * 1.35));
      pose.drop -= w * low * 0.068 * y;
      pose.x += signed * low * 0.085 * x;
      pose.pitch += w * 0.19 * bend;
      pose.lean += signed * 0.22 * tilt;
      pose.twist += signed * 0.19 * turn;
      pose.nod += w * 0.18 * y;
      lead.arm(w, 0.51 * lf * low, 0.18 * (1 + le), 0.54 * low * (1 - ly), 0.36 * x);
      trail.arm(
        w,
        0.46 * rf * low - 0.36 * ry,
        0.19 * (1 + re),
        0.43 * (1 + ry),
        -0.36 * x,
      );
      break;
    }
    case 7: {
      // Pass the crest from one captured wrist through both elbows to the other.
      pose.twist += signed * 0.36 * turn;
      pose.lean += signed * 0.22 * tilt;
      pose.chest += w * 0.25 * bend;
      pose.look += signed * 0.46 * (ry - ly);
      lead.arm(w, 0.47 * rf, 0.42 * re, 0.31 * (1 - ry), 0.13 * rf, 0.63 * ry);
      trail.arm(w, 0.47 * lf, 0.42 * le, 0.31 * (1 - ly), 0.13 * lf, 0.63 * ly);
      lead.wave += w * 0.47 * (ry - re);
      trail.wave += w * 0.47 * (ly - le);
      break;
    }
    case 8: {
      // Alternate a straight fist with a bent elbow. Keep both landing times
      // and the entire vertical trajectory from the ballistic solver.
      const hit = Math.max(0, y) * airborne;
      const left = t < 2 ? lead : trail,
        right = t < 2 ? trail : lead;
      pose.twist += signed * (0.27 * turn + 0.15 * (lf - rf));
      pose.lean += signed * 0.23 * tilt;
      pose.chest += w * 0.22 * bend;
      pose.nod -= w * 0.17 * y;
      lead.arm(w, 0.27 * lf, 0.14 * ly, 0, 0, 0.37 * le);
      trail.arm(w, 0.25 * rf, 0, 0, 0, 0.26 * re);
      left.arm(w * hit, 0.06, 0, 0, 0);
      right.arm(w * hit, -1.45, 0.44, 1.37, 0.16);
      right.depth -= w * 0.14 * hit;
      break;
    }
    case 9: {
      // Wind up with the shoulders, tuck into the turn, spot the finish.
      pose.drop += w * (0.023 - 0.043 * y);
      pose.lean += signed * 0.18 * tilt;
      pose.twist += signed * 0.35 * turn;
      pose.look += signed * 0.63 * turn;
      pose.chest += w * 0.17 * bend;
      lead.arm(w, 0.46 * rf, 0.21 * (1 + re), 0.23 * ry, 0.3 * turn, 0.37 * ry);
      trail.arm(w, 0.33 * lf, 0.19 * (1 + le), 0.27 * ly, 0.32 * turn, -0.43 * ly);
      break;
    }
  }
}

// Full clips blend with the authored phrase. The other six are additive
// layers around a locked foot, a hand accent or an airborne trajectory.
export function addDancePhrase(
  pose: ClubPose,
  move: number,
  weight: number,
  beat: number,
  side: number,
  accent: number,
  period: number,
  reduced = false,
) {
  let blend = 0;
  if (!reduced) {
    if (move === 1) blend = 0.43;
    if (move === 2) blend = 0.42;
    if (move === 5) {
      const count = ((beat % 4) + 4) % 4;
      blend = 0.26 * Math.min(1, Math.max(0, (Math.abs(count - 3.4) - 0.18) / 0.36));
    }
  }
  pose.add(move, weight * (1 - blend), beat, side, accent, period);
  if (!reduced)
    addCapture(
      pose,
      move,
      weight * (accents[move - 1] ? 1 : blend),
      beat,
      side,
      period,
    );
}

// Sample the captured phrasing on the same four-beat clock as the authored
// choreography. Leave accent hits, hand shapes and the jump/pivot intact.
export function addCapture(
  pose: ClubPose,
  move: number,
  weight: number,
  beat: number,
  side: number,
  period = 0.5,
) {
  if (!weight) return;
  if (accents[move - 1]) return addAccent(pose, move, weight, beat, side, period);
  if (move !== 1 && move !== 2 && move !== 5) return;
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
