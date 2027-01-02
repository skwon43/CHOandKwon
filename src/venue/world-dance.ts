import { type Object3D, Quaternion, Vector3 } from "three";
import { ClubPose, pivotAngle } from "./world-club-pose";
import { addCapture } from "./world-motion";
import type { MusicLevels } from "./world-music";

export type Groove = { beat: number; energy: number; period: number; accent: number };
const tau = Math.PI * 2;
const captureMix = [0.43, 0.42, 0, 0, 0.26, 0, 0, 0, 0];

// Track bass attacks using a refractory interval and bounded phase corrections.
// Do not jump the animation when a sync sample or a kick arrives late.
export function createGroove() {
  const frame: Groove = { beat: 0, energy: 0, period: 0.6, accent: 0 };
  // Reuse one fallback frame for every dancer, independent of the audio analyser.
  const manual: Groove = { ...frame };
  const crowd: Groove = { ...frame };
  let sharedBeat: number | undefined;
  let sharedPeriod = 0.6;
  let drive = 1;
  let previous = -1,
    last = -1,
    delay = 0,
    armed = true;
  return {
    frame,
    // Keep choreography on a four-beat phrase shared by late arrivals.
    // Audio analysis only controls dynamics when there is no published tempo.
    syncShow(
      elapsed: number | undefined,
      grid: { bpm: number; offset: number } | undefined,
      strength: number,
    ) {
      sharedPeriod = grid?.bpm ? 60 / grid.bpm : 0.6;
      sharedBeat =
        elapsed === undefined
          ? undefined
          : elapsed / sharedPeriod - (grid?.offset ?? 0);
      drive = strength;
    },
    forMove(
      move: number | undefined,
      automatic: boolean,
      live: boolean,
      roomMs: number,
    ) {
      if (move === 0) return;
      if (move === undefined) {
        if (!automatic || !live) return;
        if (sharedBeat === undefined) return frame;
        crowd.energy = Math.min(1, frame.energy * drive);
        crowd.accent = frame.accent;
        crowd.period = sharedPeriod;
        crowd.beat = sharedBeat;
        return crowd;
      }
      manual.period =
        sharedBeat !== undefined ? sharedPeriod : live ? frame.period : 0.6;
      manual.beat = sharedBeat ?? (live ? frame.beat : roomMs / 600);
      manual.energy = live ? Math.min(1, Math.max(0.6, frame.energy) * drive) : 0.85;
      manual.accent = live ? frame.accent : 0;
      return manual;
    },
    update(
      t: number,
      levels: MusicLevels,
      enabled: boolean,
      grid?: { bpm: number; offset: number },
    ) {
      sharedBeat = undefined;
      drive = 1;
      if (!enabled || previous < 0 || t < previous || t - previous > 0.75) {
        last = -1;
        delay = 0;
        armed = true;
        frame.period = grid?.bpm ? 60 / grid.bpm : 0.6;
        frame.beat = t / frame.period - (grid?.offset ?? 0);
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
        frame.beat = phase;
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
const footOffset = new Vector3();
const ankleWorld = new Quaternion(),
  parent = new Quaternion(),
  next = new Quaternion();

function rotate(joint: Object3D, direction: Vector3, angle: number, yaw: Quaternion) {
  if (!joint.parent) return;
  joint.parent.getWorldQuaternion(basis).invert().multiply(yaw);
  axis.copy(direction).applyQuaternion(basis);
  joint.quaternion.premultiply(quat.setFromAxisAngle(axis, angle));
}

// Solve the hip/knee triangle for the planted or lifted ankle in world space.
function plant(thigh: Object3D, knee: Object3D, foot: Object3D, yaw: Quaternion) {
  thigh.getWorldPosition(hipPos);
  knee.getWorldPosition(kneePos);
  foot.getWorldPosition(footPos);
  foot.getWorldQuaternion(ankleWorld);
  const a = hipPos.distanceTo(kneePos),
    b = kneePos.distanceTo(footPos);
  footPos.sub(delta).add(footOffset);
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
    lead(age: number, wave: boolean) {
      const [head, left, fore] = bones;
      const palm = palms[0];
      if (!left || !fore || !palm || age < 0 || age >= 2.4) return;
      active = true;
      for (let i = 0; i < bones.length; i++) {
        const joint = bones[i];
        if (joint) saved[i].copy(joint.quaternion);
      }
      const w = Math.min(1, age * 4, (2.4 - age) * 3);
      const rhythm = Math.sin(age * Math.PI * (wave ? 3 : 2));
      if (head) rotate(head, yAxis, -0.19 * w, root.quaternion);
      left.getWorldPosition(center);
      point(
        left,
        fore,
        target
          .set(-0.24, wave ? 0.16 : 0.08 + rhythm * 0.15, -0.1)
          .applyQuaternion(root.quaternion)
          .add(center),
        w,
      );
      fore.getWorldPosition(center);
      point(
        fore,
        palm,
        target
          .set(wave ? rhythm * 0.22 : -0.02, 0.32, wave ? -0.05 : -0.16)
          .applyQuaternion(root.quaternion)
          .add(center),
        w,
      );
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
    chest = find("spine_03"),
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
  const canStep = limbs.every(({ thigh, knee, foot }) => thigh && knee && foot);
  const original = new Vector3();
  // Keep the final dance pose separate from the clean mixer pose. Decay into
  // walking or idle over a short interval without ever moving the network root.
  const exitRotations = saved.map(() => new Quaternion());
  const exitPosition = new Vector3();
  let trailing = 0;
  let air = 0;
  let exitAir = 0;
  let lastBeat = 0;
  const style = ((seed >>> 12) % 97) / 96;
  const accentBias = 0.8 + style * 0.2;
  const offset = ((seed % 101) / 101 - 0.5) * 0.22;
  const defaultMove = 1 + ((seed >>> 8) % 5);
  let move = defaultMove;
  const mix = new Float32Array(9);
  const pose = new ClubPose();
  let spin = 0;
  let pivotReady = false;
  const pivot = new Vector3();
  mix[move - 1] = 1;
  const side = seed & 1 ? 1 : -1;
  let active = false;
  let walking = false;
  let weight = 0;
  function save() {
    for (const item of saved) item.rotation.copy(item.bone.quaternion);
    if (pelvis) original.copy(pelvis.position);
  }
  return {
    get lift() {
      return air;
    },
    get beat() {
      return lastBeat;
    },
    finishFrame(dt: number, enabled: boolean) {
      if (!enabled || !pelvis || dt <= 0) {
        trailing = 0;
        return;
      }
      if (active) {
        trailing = 1;
        exitPosition.copy(pelvis.position);
        exitAir = air;
        for (let i = 0; i < saved.length; i++)
          exitRotations[i].copy(saved[i].bone.quaternion);
      } else if (trailing > 0) {
        trailing = Math.max(0, trailing - dt / (exitAir > 0.03 ? 0.24 : 0.18));
        const blend = trailing * trailing * (3 - 2 * trailing);
        if (!walking) {
          save();
          walking = true;
        }
        pelvis.position.lerp(exitPosition, blend);
        air = exitAir * blend;
        for (let i = 0; i < saved.length; i++)
          saved[i].bone.quaternion.slerp(exitRotations[i], blend);
      }
    },
    get move() {
      return move;
    },
    get active() {
      return active;
    },
    restore() {
      air = 0;
      if (!active && !walking) return;
      walking = false;
      for (const { bone, rotation } of saved) bone.quaternion.copy(rotation);
      pelvis?.position.copy(original);
      active = false;
    },
    // A slow weight shift and two short, offset shoulder rolls between songs.
    idle(seconds: number) {
      if (!pelvis?.parent || !spine || !head || !canStep || trailing > 0) return;
      save();
      walking = true;
      const t = seconds + (seed % 181) * 0.076;
      const weightShift = Math.sin(1.02 * t) * 0.028;
      const roll = Math.max(0, Math.cos(t * 0.68)) ** 10;
      const yaw = root.quaternion;
      delta
        .set(weightShift, -0.009 - 0.006 * Math.sin(t * 1.74), 0)
        .applyQuaternion(yaw);
      pelvis.position.add(
        axis
          .copy(delta)
          .applyQuaternion(pelvis.parent.getWorldQuaternion(basis).invert()),
      );
      rotate(spine, zAxis, -weightShift * 1.4, yaw);
      rotate(spine, xAxis, 0.024 * Math.sin(t * 1.74) - 0.044 * roll, yaw);
      rotate(head, yAxis, 0.15 * Math.sin(t * 0.61) + 0.17 * roll * side, yaw);
      footOffset.set(0, 0, 0);
      for (const l of limbs) {
        if (l.thigh && l.knee && l.foot) plant(l.thigh, l.knee, l.foot, yaw);
        if (l.upper) {
          rotate(l.upper, zAxis, l.sign * (0.035 + 0.105 * roll), yaw);
          rotate(l.upper, xAxis, 0.078 * roll * l.sign + weightShift, yaw);
        }
      }
    },
    // Add a small turn and head lead without disturbing the captured footfall.
    walk(cycle: number, blend: number, turn: number) {
      if (!spine || !head || blend <= 0) return;
      save();
      walking = true;
      const yaw = root.quaternion;
      const stride = Math.cos(tau * cycle);
      const settle = Math.sin(2 * tau * cycle - 0.45);
      rotate(spine, xAxis, -blend * (0.085 + 0.035 * settle), yaw);
      rotate(spine, yAxis, blend * 0.16 * stride, yaw);
      rotate(spine, zAxis, blend * (0.075 * Math.sin(tau * cycle) + turn * 0.12), yaw);
      rotate(head, xAxis, blend * (0.048 - 0.054 * settle), yaw);
      rotate(head, yAxis, blend * (0.26 * turn - 0.13 * stride), yaw);
      for (const { upper, lower, sign } of limbs) {
        if (!upper || !lower) continue;
        rotate(lower, xAxis, blend * (0.24 + 0.09 * sign * stride), yaw);
        rotate(
          upper,
          xAxis,
          blend * (0.12 * sign * stride - 0.095 + 0.17 * turn * sign),
          yaw,
        );
      }
    },
    apply(
      groove: Groove,
      dt: number,
      allowed: boolean,
      requested?: number,
      atDecks = false,
      reduced = false,
    ) {
      air = 0;
      move =
        requested &&
        Number.isInteger(requested) &&
        requested >= 1 &&
        requested <= mix.length
          ? requested
          : defaultMove;
      for (let i = 0; i < mix.length; i++)
        mix[i] +=
          ((move === i + 1 ? 1 : 0) - mix[i]) *
          (weight > 0 ? 1 - Math.exp(-dt * 12) : 1);
      if (!allowed || !pelvis?.parent || !spine || !head || dt === 0) {
        weight = spin = 0;
        pivotReady = false;
        return;
      }
      const intensity = requested
        ? 0.48 + 0.52 * groove.energy
        : groove.energy * accentBias;
      weight +=
        ((reduced ? intensity * 0.58 : intensity) - weight) * (1 - Math.exp(-dt * 9));
      if (weight < 0.015) return;
      active = true;
      save();
      const beat = groove.beat + offset;
      lastBeat = beat;
      const phase = tau * beat;
      const sway = side * Math.sin(phase / 2 - 0.35);
      const push = 0.5 + 0.5 * Math.cos(phase - 0.65);
      const turn = side * Math.sin(phase / 2 - 1.12);
      const yaw = root.quaternion;
      // Keep the performer planted behind the mixer. Alternate hands over
      // four beats and let the head settle a fraction after the shoulders.
      if (atDecks && requested === undefined) {
        pivotReady = false;
        spin = 0;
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
      pose.reset();
      for (let i = 0; i < mix.length; i++) {
        if (i === 7 || mix[i] <= 0.001) continue;
        const contribution = weight * mix[i];
        let mocap = reduced ? 0 : captureMix[i];
        // Give the raised hand on the last count its full extension.
        if (i === 4) {
          const count = ((beat % 4) + 4) % 4;
          mocap *= Math.min(1, Math.max(0, (Math.abs(count - 3.4) - 0.18) / 0.36));
        }
        pose.add(
          i + 1,
          contribution * (1 - mocap),
          beat,
          side,
          groove.accent,
          groove.period,
        );
        if (mocap) addCapture(pose, i + 1, contribution * mocap, beat, side);
      }
      pose.ground();
      if (mix[7] > 0.001)
        pose.add(8, weight * mix[7], beat, side, groove.accent, groove.period);
      air = Math.min(pose.limbs[0].height, pose.limbs[1].height);
      const personal = weight * (style - 0.5);
      pose.lean += 0.09 * personal * sway;
      pose.look += 0.22 * personal * turn;
      for (const limb of pose.limbs) limb.wrist += 0.32 * personal * push;
      delta.set(pose.x, -pose.drop, pose.z).applyQuaternion(yaw);
      pelvis.position.add(
        axis
          .copy(delta)
          .applyQuaternion(pelvis.parent.getWorldQuaternion(basis).invert()),
      );
      rotate(spine, xAxis, pose.pitch, yaw);
      rotate(spine, yAxis, pose.twist, yaw);
      rotate(spine, zAxis, pose.lean, yaw);
      if (chest) rotate(chest, xAxis, pose.chest, yaw);
      rotate(head, xAxis, pose.nod, yaw);
      rotate(head, yAxis, pose.look, yaw);
      for (let i = 0; i < 2; i++) {
        const { upper, lower, hand, sign, thigh, knee, foot } = limbs[i];
        const target = pose.limbs[i];
        if (thigh && knee && foot) {
          if (canStep)
            footOffset
              .set(sign * target.lateral, target.height, target.depth)
              .applyQuaternion(yaw);
          else footOffset.set(0, 0, 0);
          plant(thigh, knee, foot, yaw);
          if (target.height > 0 && canStep) {
            rotate(foot, yAxis, -sign * target.toe, yaw);
            rotate(foot, xAxis, -Math.min(0.32, target.height * 1.3), yaw);
          }
        }
        if (!upper || !lower) continue;
        rotate(lower, xAxis, target.curl, yaw);
        rotate(lower, yAxis, sign * target.cross, yaw);
        if (target.wave) rotate(lower, zAxis, sign * target.wave, yaw);
        rotate(upper, zAxis, sign * target.spread, yaw);
        rotate(upper, xAxis, target.reach, yaw);
        if (hand) rotate(hand, zAxis, sign * target.wrist, yaw);
      }
      // Spin about the supporting ankle, never the network root. Enter only
      // during a wind-up so pressing 9 mid-turn cannot flip the avatar.
      const anchor = limbs[side === 1 ? 1 : 0].foot;
      if (canStep && anchor) {
        const turnAngle = pivotAngle(beat, side);
        if (move !== 9 || reduced) pivotReady = false;
        else if (turnAngle === 0 || Math.abs(turnAngle) === tau) pivotReady = true;
        if (pivotReady) spin = Math.abs(turnAngle) === tau ? 0 : turnAngle;
        else if (spin)
          spin =
            Math.abs(spin) < 0.0001
              ? 0
              : Math.atan2(Math.sin(spin), Math.cos(spin)) * Math.exp(-dt * 13);
        if (Math.abs(spin) > 0.0001) {
          anchor.getWorldPosition(pivot);
          rotate(pelvis, yAxis, spin, yaw);
          anchor.getWorldPosition(axis);
          pelvis.position.add(
            pivot
              .sub(axis)
              .applyQuaternion(pelvis.parent.getWorldQuaternion(basis).invert()),
          );
        }
      }
    },
  };
}
