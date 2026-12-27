import { type Object3D, Quaternion, Vector3 } from "three";
import type { MusicLevels } from "./world-music";

export type Groove = { beat: number; energy: number; period: number; accent: number };
const tau = Math.PI * 2;

// Track bass attacks using a refractory interval and bounded phase corrections.
// Do not jump the animation when a sync sample or a kick arrives late.
export function createGroove() {
  const frame: Groove = { beat: 0, energy: 0, period: 0.6, accent: 0 };
  // Reuse one fallback frame for every dancer, independent of the audio analyser.
  const manual: Groove = { ...frame };
  let previous = -1,
    last = -1,
    delay = 0,
    armed = true;
  return {
    frame,
    forMove(
      move: number | undefined,
      automatic: boolean,
      live: boolean,
      roomMs: number,
    ) {
      if (move === 0) return;
      if (move === undefined) return automatic && live ? frame : undefined;
      manual.period = live ? frame.period : 0.6;
      manual.beat = live ? frame.beat : roomMs / 600;
      manual.energy = live ? Math.max(0.72, frame.energy) : 0.85;
      manual.accent = live ? frame.accent : 0;
      return manual;
    },
    update(
      t: number,
      levels: MusicLevels,
      enabled: boolean,
      grid?: { bpm: number; offset: number },
    ) {
      if (!enabled || previous < 0 || t < previous || t - previous > 0.75) {
        last = -1;
        delay = 0;
        armed = true;
        frame.beat = t / 0.6;
        frame.period = 0.6;
        frame.energy = 0;
        frame.accent = 0;
        previous = enabled ? t : -1;
        return;
      }
      const dt = t - previous;
      previous = t;
      if (levels.pulse < 0.22) armed = true;
      if (armed && levels.pulse > 0.33 && (last < 0 || t - last > 0.33)) {
        if (last >= 0) {
          const gap = t - last;
          if (gap < 0.86) frame.period += 0.32 * (gap - frame.period);
        }
        delay = Math.round(frame.beat) - frame.beat;
        last = t;
        armed = false;
      }
      const correct = delay * (1 - Math.exp(-dt * 5));
      delay -= correct;
      frame.beat += dt / frame.period + Math.max(-dt * 0.85, correct);
      if (grid?.bpm) {
        frame.period = 60 / grid.bpm;
        const phase = t / frame.period - grid.offset;
        const shift = phase - frame.beat;
        frame.beat += (shift - Math.round(shift)) * (1 - Math.exp(-dt * 9));
      }
      frame.accent = levels.pulse;
      const target =
        levels.strength *
        Math.min(
          1,
          0.15 + 0.94 * levels.bass + 0.4 * levels.body + 0.24 * levels.pulse,
        );
      frame.energy +=
        (target - frame.energy) *
        (1 - Math.exp(-dt * (target > frame.energy ? 7 : 3.8)));
    },
  };
}

const xAxis = new Vector3(1, 0, 0),
  yAxis = new Vector3(0, 1, 0),
  zAxis = new Vector3(0, 0, 1);
const quat = new Quaternion(),
  basis = new Quaternion(),
  axis = new Vector3();
const hipPos = new Vector3(),
  kneePos = new Vector3(),
  footPos = new Vector3(),
  delta = new Vector3();
const along = new Vector3(),
  bend = new Vector3(),
  newKnee = new Vector3(),
  before = new Vector3(),
  after = new Vector3();
const ankleWorld = new Quaternion(),
  parent = new Quaternion(),
  next = new Quaternion();

function rotate(joint: Object3D, direction: Vector3, angle: number, yaw: Quaternion) {
  if (!joint.parent) return;
  joint.parent.getWorldQuaternion(basis).invert().multiply(yaw);
  axis.copy(direction).applyQuaternion(basis);
  joint.quaternion.premultiply(quat.setFromAxisAngle(axis, angle));
}

// Solve the hip/knee triangle for the original ankle target and keep the sole level.
function plant(thigh: Object3D, knee: Object3D, foot: Object3D, yaw: Quaternion) {
  thigh.getWorldPosition(hipPos);
  knee.getWorldPosition(kneePos);
  foot.getWorldPosition(footPos);
  foot.getWorldQuaternion(ankleWorld);
  const a = hipPos.distanceTo(kneePos),
    b = kneePos.distanceTo(footPos);
  footPos.sub(delta);
  along.subVectors(footPos, hipPos);
  const d = Math.max(0.01, along.length());
  along.normalize();
  const reach = (a * a - b * b + d * d) / (2 * d);
  bend.set(0, 0, -1).applyQuaternion(yaw);
  bend.addScaledVector(along, -bend.dot(along)).normalize();
  newKnee
    .copy(hipPos)
    .addScaledVector(along, reach)
    .addScaledVector(bend, Math.sqrt(Math.max(0, a * a - reach * reach)));
  function aim(bone: Object3D, oldTip: Vector3, newTip: Vector3, base: Vector3) {
    before.subVectors(oldTip, base).normalize();
    after.subVectors(newTip, base).normalize();
    bone.parent?.getWorldQuaternion(parent);
    next.setFromUnitVectors(before, after).multiply(parent).multiply(bone.quaternion);
    bone.quaternion.copy(parent.invert()).multiply(next);
  }
  aim(thigh, kneePos, newKnee, hipPos);
  knee.getWorldPosition(kneePos);
  foot.getWorldPosition(before);
  aim(knee, before, footPos, kneePos);
  knee.getWorldQuaternion(parent);
  foot.quaternion.copy(parent.invert()).multiply(ankleWorld);
}

export type CrowdResponse = "clap" | "heart" | "fire";
export function responseWeight(age: number, seed: number) {
  const t = age - ((seed >>> 6) % 17) * 0.014;
  return t <= 0 || t >= 1.86 ? 0 : Math.min(1, t * 5, (1.86 - t) * 2.5);
}

// Add a short upper-body layer without changing the network pose or playback.
export function createCrowdResponse(root: Object3D, seed: number) {
  const bones = ["head", "upperarm_l", "lowerarm_l", "upperarm_r", "lowerarm_r"].map(
    (name) => root.getObjectByName(name),
  );
  const saved = bones.map(() => new Quaternion());
  let active = false;
  const phase = (seed % 79) * 0.078;
  const palms = ["l", "r"].map(
    (s) => root.getObjectByName(`middle_01_${s}`) ?? root.getObjectByName(`hand_${s}`),
  );
  const center = new Vector3(),
    target = new Vector3(),
    origin = new Vector3(),
    tip = new Vector3(),
    turn = new Quaternion();
  // Blend towards absolute directions so a raised dance arm cannot double-rotate.
  function point(joint: Object3D, end: Object3D, goal: Vector3, w: number) {
    joint.getWorldPosition(origin);
    end.getWorldPosition(tip);
    joint.parent?.getWorldQuaternion(parent);
    turn.setFromUnitVectors(tip.sub(origin).normalize(), goal.sub(origin).normalize());
    next
      .copy(parent)
      .invert()
      .multiply(turn)
      .multiply(parent)
      .multiply(joint.quaternion);
    joint.quaternion.slerp(next, w);
  }
  return {
    reset() {
      if (active)
        for (let i = 0; i < bones.length; i++) bones[i]?.quaternion.copy(saved[i]);
      active = false;
    },
    pose(t: number, age: number, kind: CrowdResponse, look: number) {
      const w = responseWeight(age, seed);
      const [head, left, lFore, right, rFore] = bones;
      active = true;
      for (let i = 0; i < bones.length; i++) {
        const bone = bones[i];
        if (bone) saved[i].copy(bone.quaternion);
      }
      const yaw = root.quaternion;
      if (head) {
        rotate(head, yAxis, look * 0.44 + Math.sin(t * 0.72 + phase) * 0.056, yaw);
        rotate(head, xAxis, Math.cos(t * 1.73 + phase) * 0.036, yaw);
      }
      if (!w) return 0;
      const clap = kind === "clap",
        jump = kind === "fire";
      const beat = age * 2 * Math.PI;
      if (left && right) {
        left.getWorldPosition(center);
        center.lerp(right.getWorldPosition(target), 0.5);
      }
      for (const side of [-1, 1]) {
        const arm = side === -1 ? left : right,
          fore = side === -1 ? lFore : rFore;
        if (!arm || !fore) continue;
        const raised = jump || clap || side === (seed % 2 ? 1 : -1);
        if (!raised) continue;
        const palm = palms[side === -1 ? 0 : 1];
        if (!palm) continue;
        const open = 0.5 + 0.5 * Math.cos(beat * 2.6);
        const swing = 0.18 * Math.sin(beat);
        if (clap) target.set(side * (0.184 + open * 0.06), -0.175, -0.19);
        else target.set(side * 0.3 + swing * 0.35, 0.195, -0.11);
        point(arm, fore, target.applyQuaternion(yaw).add(center), w);
        if (clap) target.set(side * (0.023 + open * 0.2), 0.035, -0.43);
        else target.set(side * 0.34 + swing, 0.53, -0.17);
        point(fore, palm, target.applyQuaternion(yaw).add(center), w);
      }
      return jump ? w * 0.12 * Math.max(0, Math.sin(beat * 1.7)) : 0;
    },
  };
}

export function createDancer(root: Object3D, seed: number) {
  const saved: { bone: Object3D; rotation: Quaternion }[] = [];
  function find(name: string) {
    const bone = root.getObjectByName(name);
    if (bone) saved.push({ bone, rotation: new Quaternion() });
    return bone;
  }
  const pelvis = find("pelvis"),
    spine = find("spine_02"),
    head = find("head");
  const limbs = ["l", "r"].map((s, i) => ({
    sign: i === 0 ? -1 : 1,
    upper: find(`upperarm_${s}`),
    lower: find(`lowerarm_${s}`),
    hand: find(`hand_${s}`),
    thigh: find(`thigh_${s}`),
    knee: find(`calf_${s}`),
    foot: find(`foot_${s}`),
  }));
  const original = new Vector3();
  const offset = ((seed % 101) / 101 - 0.5) * 0.22;
  const defaultMove = 1 + ((seed >>> 8) % 5);
  let move = defaultMove;
  const mix = [0, 0, 0, 0, 0];
  mix[move - 1] = 1;
  const side = seed & 1 ? 1 : -1;
  let active = false;
  let weight = 0;
  return {
    get move() {
      return move;
    },
    get active() {
      return active;
    },
    restore() {
      if (!active) return;
      for (const { bone, rotation } of saved) bone.quaternion.copy(rotation);
      pelvis?.position.copy(original);
      active = false;
    },
    apply(
      groove: Groove,
      dt: number,
      allowed: boolean,
      requested?: number,
      atDecks = false,
    ) {
      move =
        requested && Number.isInteger(requested) && requested >= 1 && requested <= 5
          ? requested
          : defaultMove;
      for (let i = 0; i < 5; i++)
        mix[i] +=
          ((move === i + 1 ? 1 : 0) - mix[i]) *
          (weight > 0 ? 1 - Math.exp(-dt * 12) : 1);
      const [nod, rock, roll, pump, club] = mix;
      if (!allowed || !pelvis?.parent || !spine || !head || dt === 0) {
        weight = 0;
        return;
      }
      weight += (groove.energy - weight) * (1 - Math.exp(-dt * 7));
      if (weight < 0.015) return;
      active = true;
      for (const item of saved) item.rotation.copy(item.bone.quaternion);
      original.copy(pelvis.position);
      const phase = tau * (groove.beat + offset);
      const sway = side * Math.sin(phase / 2 - 0.35);
      const push = 0.5 + 0.5 * Math.cos(phase - 0.65);
      const drive = 0.12 * nod + 0.62 * rock + 0.84 * roll + pump + 1.26 * club;
      const bounce = drive * weight * (0.009 + 0.048 * push + 0.019 * groove.accent);
      const turn = side * Math.sin(phase / 2 - 1.12);
      const yaw = root.quaternion;
      // Keep the performer planted behind the mixer. Alternate hands over
      // four beats and let the head settle a fraction after the shoulders.
      if (atDecks && requested === undefined) {
        const crossfade = Math.sin(phase / 4);
        rotate(spine, xAxis, -weight * (0.17 + 0.12 * push), yaw);
        rotate(spine, yAxis, weight * 0.28 * crossfade, yaw);
        rotate(spine, zAxis, weight * 0.08 * turn, yaw);
        rotate(head, xAxis, -weight * (0.16 + 0.2 * Math.cos(phase - 1.16)), yaw);
        rotate(head, yAxis, weight * 0.21 * Math.sin(phase / 8), yaw);
        for (const { upper, lower, hand, sign } of limbs) {
          if (!upper || !lower) continue;
          const reach = 0.5 + 0.5 * crossfade * sign;
          rotate(upper, xAxis, weight * (0.72 + 0.53 * reach), yaw);
          rotate(upper, zAxis, sign * weight * (0.16 + 0.11 * turn), yaw);
          rotate(lower, xAxis, weight * (0.84 - 0.35 * reach + 0.16 * push), yaw);
          if (hand) rotate(hand, zAxis, weight * sign * (0.31 + 0.24 * sway), yaw);
        }
        return;
      }
      delta
        .set(
          sway *
            (0.008 * nod + 0.084 * rock + 0.055 * roll + 0.036 * pump + 0.088 * club) *
            weight,
          -bounce,
          0.5 * bounce,
        )
        .applyQuaternion(yaw);
      pelvis.position.add(
        axis
          .copy(delta)
          .applyQuaternion(pelvis.parent.getWorldQuaternion(basis).invert()),
      );
      rotate(
        spine,
        yAxis,
        weight *
          (sway * (0.13 * rock + 0.44 * roll + 0.18 * pump) + club * 0.31 * turn),
        yaw,
      );
      rotate(
        spine,
        zAxis,
        weight * (0.18 * rock + 0.23 * roll + 0.08 * pump + 0.2 * club) * turn,
        yaw,
      );
      rotate(
        spine,
        xAxis,
        -weight * (drive * (0.07 + 0.15 * push) + 0.13 * roll * Math.sin(phase)),
        yaw,
      );
      rotate(
        head,
        xAxis,
        weight * (0.08 * drive - (0.14 + 0.08 * nod) * Math.cos(phase - 1.32)),
        yaw,
      );
      rotate(
        head,
        yAxis,
        -weight * (0.08 + 0.2 * roll + 0.11 * club) * Math.sin(phase / 4 + offset),
        yaw,
      );
      for (const { upper, lower, hand, sign, thigh, knee, foot } of limbs) {
        if (thigh && knee && foot) plant(thigh, knee, foot, yaw);
        if (!upper || !lower) continue;
        const alternate = sign * side * Math.cos(phase / 2);
        const reach = 0.5 + 0.5 * alternate;
        const raise = sign === side ? 1 : 0;
        const wave = 0.5 + 0.5 * Math.sin(phase / 4 + sign * 0.7);
        const swing =
          rock * (0.14 + 0.29 * alternate) +
          roll * (0.3 + 0.46 * turn * sign) +
          pump * (0.13 + raise * (2.25 + 0.56 * push)) +
          club * (0.46 + 1.42 * reach + 0.79 * wave);
        const spread =
          rock * 0.1 +
          roll * (0.36 + 0.22 * alternate) +
          pump * 0.17 +
          club * (0.21 + 0.34 * wave);
        rotate(upper, zAxis, sign * weight * spread, yaw);
        rotate(upper, xAxis, weight * swing, yaw);
        if (hand) {
          rotate(
            hand,
            zAxis,
            sign *
              weight *
              (0.31 * club + 0.23 * pump + 0.12 * roll) *
              Math.sin(phase / 2 - 0.93),
            yaw,
          );
        }
        rotate(
          lower,
          xAxis,
          weight *
            (0.08 * nod +
              0.52 * rock +
              roll * (1.07 - 0.32 * alternate) +
              pump * (0.84 - 0.62 * raise * push) +
              club * (0.89 - 0.59 * reach)),
          yaw,
        );
      }
    },
  };
}
