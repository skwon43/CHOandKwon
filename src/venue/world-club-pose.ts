import bank from "../../public/world/b03-motion.json";

// Local metres and radians. Reuse the same targets across beats and blend
// routines before solving the knees, so the supporting shoe stays planted.
export class ClubLimb {
  reach = 0;
  spread = 0;
  curl = 0;
  cross = 0;
  wrist = 0;
  wave = 0;
  lateral = 0;
  height = 0;
  depth = 0;
  toe = 0;
  reset() {
    this.reach = this.spread = this.curl = this.cross = this.wrist = this.wave = 0;
    this.lateral = this.height = this.depth = this.toe = 0;
  }
  arm(
    w: number,
    reach: number,
    spread: number,
    curl: number,
    cross: number,
    wrist = 0,
  ) {
    this.reach += w * reach;
    this.spread += w * spread;
    this.curl += w * curl;
    this.cross += w * cross;
    this.wrist += w * wrist;
  }
  foot(w: number, lateral: number, height: number, depth: number, toe: number) {
    this.lateral += w * lateral;
    this.height += w * height;
    this.depth += w * depth;
    this.toe += w * toe;
  }
}
const tau = 2 * Math.PI;
function ramp(t: number, from: number, to: number) {
  const x = Math.max(0, Math.min(1, (t - from) / (to - from)));
  return x * x * (3 - 2 * x);
}
// Timed wind-up, hold and release. Clock wraps in a neutral pose.
function hold(t: number, a: number, b: number, c: number, d: number) {
  return ramp(t, a, b) * (1 - ramp(t, c, d));
}
export class ClubPose {
  x = 0;
  drop = 0;
  z = 0;
  pitch = 0;
  twist = 0;
  lean = 0;
  chest = 0;
  nod = 0;
  look = 0;
  readonly limbs = [new ClubLimb(), new ClubLimb()];
  reset() {
    this.x = this.drop = this.z = this.pitch = this.twist = this.lean = 0;
    this.chest = this.nod = this.look = 0;
    for (const limb of this.limbs) limb.reset();
  }
  private body(
    w: number,
    x: number,
    drop: number,
    z: number,
    pitch: number,
    twist: number,
    lean: number,
    chest: number,
    nod: number,
    look: number,
  ) {
    this.x += w * x;
    this.drop += w * drop;
    this.z += w * z;
    this.pitch += w * pitch;
    this.twist += w * twist;
    this.lean += w * lean;
    this.chest += w * chest;
    this.nod += w * nod;
    this.look += w * look;
  }

  // Two grounded moves can have opposite free feet. Remove the shared
  // lift during a crossfade before adding any intentional airborne motion.
  ground() {
    const overlap = Math.min(this.limbs[0].height, this.limbs[1].height);
    if (!overlap) return;
    for (const limb of this.limbs) {
      const factor = (limb.height - overlap) / limb.height;
      limb.lateral *= factor;
      limb.depth *= factor;
      limb.toe *= factor;
      limb.height -= overlap;
    }
  }
  add(
    move: number,
    w: number,
    beat: number,
    side: number,
    accent: number,
    period: number,
  ) {
    const t = ((beat % 4) + 4) % 4;
    const p = t * tau;
    const down = 0.5 + 0.5 * Math.cos(p - 0.5);
    const step = side * Math.sin(p / 2);
    const drag = side * Math.sin(p / 2 - 0.78);
    const hit = down ** 3;
    const lead = side === 1 ? 1 : 0;
    const a = this.limbs[lead],
      b = this.limbs[1 - lead];
    switch (move) {
      case 1: {
        // Pocket: double nod, one hand by the collar, other hand riding low.
        const nod = Math.sin(p - 0.45);
        const check = hold(t, 1.3, 1.8, 2.3, 2.85);
        this.body(
          w,
          0.061 * drag,
          0.046 + 0.075 * down,
          0.044 * down,
          -0.21 - 0.13 * down,
          0.22 * step,
          0.13 * drag,
          0.09 * nod,
          -0.3 * nod + 0.09,
          -0.34 * step,
        );
        a.arm(w, 0.21 + 0.43 * check, 0.02, 1.55 + 0.39 * down, 0.8, -0.24 * nod);
        b.arm(w, -0.17 + 0.32 * down, 0.04, 0.23, 0.17);
        break;
      }
      case 2: {
        // Skate: travel over the planted side while the trailing toe grazes out.
        const glide = Math.tanh(1.7 * step);
        this.body(
          w,
          0.19 * glide,
          0.095 + 0.061 * down,
          0.048,
          -0.29,
          0.46 * drag,
          0.32 * glide,
          0.08,
          -0.09 * down,
          -0.29 * drag,
        );
        for (let i = 0; i < 2; i++) {
          const sign = 2 * i - 1,
            l = this.limbs[i],
            swing = Math.max(0, -sign * step);
          l.foot(
            w * swing * swing,
            0.225,
            0.097,
            0.21 * Math.cos(p / 2) * sign * side,
            0.45,
          );
          l.arm(
            w,
            0.19 + 0.68 * sign * drag,
            0.11 + 0.53 * swing,
            0.58 + 0.4 * sign * drag,
            0.53,
          );
        }
        break;
      }
      case 3: {
        // Half-time wave: pelvis leads ribs, neck and hands by a quarter beat.
        const q = p / 4,
          arc = Math.sin(q),
          sway = Math.sin(q - 1.15);
        this.body(
          w,
          0.124 * side * arc,
          0.108 + 0.075 * Math.sin(q * 2 - 0.9),
          0.095 * Math.cos(q * 2),
          -0.16 - 0.54 * Math.sin(q * 2),
          side * 0.46 * sway,
          side * 0.38 * sway,
          0.47 * Math.sin(q * 2 - 1.32),
          0.27 * Math.sin(q * 2 - 2.3),
          -side * 0.26 * arc,
        );
        a.arm(w, 1.67 + 0.75 * arc, 0.34, 0.98 - 0.38 * sway, 0.35, 0.48 * sway);
        b.arm(w, 0.37 - 0.36 * arc, 0.21, 1.05 + 0.35 * sway, 0.98, -0.38 * sway);
        for (let i = 0; i < 2; i++)
          this.limbs[i].foot(
            w * Math.max(0, (1 - 2 * i) * side * arc) ** 2,
            0.05,
            0.047,
            0.09,
            0.21,
          );
        break;
      }
      case 4: {
        // Lock: alternating diagonal punches, a deliberate freeze, then a double hit.
        const lock = hold(t, 0, 0.18, 0.71, 0.98) + hold(t, 2, 2.16, 2.31, 2.5);
        const back = hold(t, 1, 1.18, 1.71, 1.98) + hold(t, 2.5, 2.66, 2.81, 3);
        const open = hold(t, 3, 3.16, 3.68, 4);
        const snap = lock - back;
        this.body(
          w,
          side * 0.127 * snap,
          0.18 - 0.093 * (lock + back) + 0.075 * open,
          0.075,
          -0.41 + 0.28 * (lock + back),
          side * 0.57 * snap,
          -side * 0.29 * snap,
          0.14 * open,
          0.13 - 0.26 * open,
          -side * 0.46 * snap,
        );
        a.arm(
          w,
          0.12 + 2.07 * lock,
          0.08 + 0.38 * lock + 1.12 * open,
          1.45 - 1.34 * lock - 1.15 * open,
          0.73 * (1 - lock - open),
        );
        b.arm(
          w,
          0.12 + 2.07 * back,
          0.08 + 0.38 * back + 1.12 * open,
          1.45 - 1.34 * back - 1.15 * open,
          0.73 * (1 - back - open),
        );
        a.foot(w * back, 0.055, 0.145, -0.17, 0.31);
        b.foot(w * lock, 0.055, 0.145, -0.17, 0.31);
        break;
      }
      case 5: {
        // Running man: knee up, flick forward, pull back. Arms counter the legs.
        const run = side * Math.sin(p);
        const swing = side * Math.sin(p - 0.44);
        this.body(
          w,
          0.091 * run,
          0.065 + 0.064 * (1 - run * run),
          0.037,
          -0.23 + 0.12 * run * run,
          0.38 * swing,
          0.18 * run,
          0.12 * down,
          -0.16 * hit,
          -0.24 * swing,
        );
        for (let i = 0; i < 2; i++) {
          const sign = 2 * i - 1,
            l = this.limbs[i],
            knee = Math.max(0, -sign * run);
          const flick = sign * side * Math.cos(p);
          l.foot(w * knee * knee, -0.046, 0.226, 0.53 * flick - 0.051, 0.16);
          const salute = hold(t, 2.9, 3.18, 3.42, 3.92);
          const reach = 0.49 + 1.04 * sign * swing;
          l.arm(
            w,
            reach + (2.74 - reach) * salute,
            0.14 + 0.17 * salute,
            (0.89 - 0.28 * sign * swing) * (1 - 0.8 * salute),
            0.28,
          );
        }
        break;
      }
      case 6: {
        // Drop: full squat, two low pulses, spring into a wide overhead V.
        const low = hold(t, 0.05, 0.72, 2.32, 2.87);
        const up = hold(t, 2.48, 2.98, 3.43, 3.98);
        this.body(
          w,
          0.12 * step * low,
          0.045 + low * (0.335 + 0.072 * down),
          0.17 * low,
          -0.08 - 0.63 * low,
          0.34 * drag * low,
          0.18 * step,
          0.17 * low,
          0.39 * low + 0.14 * up,
          -0.23 * drag,
        );
        for (const l of this.limbs)
          l.arm(
            w,
            0.44 - 0.28 * low + 2.36 * up,
            0.26 + 0.52 * low + 0.12 * up,
            1.18 - 0.85 * low - 1.07 * up,
            0.6 * (1 - up),
          );
        break;
      }
      case 7: {
        // Liquid: the wave crosses the entire span wrist → elbow → chest → wrist.
        const wave = p / 2;
        this.body(
          w,
          0.096 * step,
          0.083 + 0.041 * down,
          0.03,
          -0.15,
          0.18 * drag,
          0.29 * step,
          0.14 * Math.sin(wave),
          -0.11 * down,
          0.55 * drag,
        );
        for (let i = 0; i < 2; i++) {
          const sign = (2 * i - 1) * side,
            l = this.limbs[i];
          l.arm(
            w,
            0.16,
            1.24 + 0.59 * Math.sin(wave - sign * 0.85),
            0.21,
            0,
            0.74 * Math.sin(wave - sign * 2.65),
          );
          l.wave += w * 0.97 * Math.sin(wave - sign * 1.96);
        }
        break;
      }
      case 8: {
        // One jump per two beats. Bound flight time in seconds and derive
        // peak height from gravity. Tuck on takeoff, compress on landing.
        const tick = t % 2;
        const flight = Math.min(0.48, period * 0.88);
        const air = Math.min(1, Math.max(0, ((tick - 0.55) * period) / flight));
        const arc = 4 * air * (1 - air);
        const height = ((9.81 * flight * flight) / 8) * arc;
        const land = 0.55 + flight / period;
        const load =
          hold(tick, 0, 0.29, 0.31, 0.55) +
          0.8 * hold(tick, land, land + 0.17, land + 0.19, 2);
        // Absorb impact in the hips first. Let the chest and shoulders settle later.
        const impact = hold(tick, land, land + 0.1, land + 0.12, land + 0.4);
        const follow = hold(tick, land + 0.08, land + 0.2, land + 0.24, land + 0.51);
        const lift = hold(tick, 0.22, 0.68, land - 0.08, 1.96);
        this.body(
          w,
          0,
          0.028 + 0.22 * load - height,
          0.089 * load,
          -0.08 - 0.47 * load,
          0.1 * drag,
          0,
          0.08 * arc - 0.14 * impact + 0.09 * follow,
          0.14 * load + 0.11 * arc + 0.13 * follow,
          0.07 * step,
        );
        for (const l of this.limbs) {
          l.foot(w, 0.086 * arc, height + 0.11 * arc, 0.16 * arc, 0.18 * arc);
          l.arm(
            w,
            -0.34 + 3.18 * lift - 0.31 * follow,
            0.18 + 0.18 * lift + 0.12 * impact,
            0.42 - 0.27 * lift + 0.24 * follow,
            0.14,
          );
        }
        break;
      }
      case 9: {
        // Wind up, pull the arms in for the pivot and hit a long diagonal.
        const tuck = hold(t, 0.52, 0.98, 2.04, 2.52);
        const finish = hold(t, 2.05, 2.44, 3.48, 3.98);
        this.body(
          w,
          side * (0.117 * tuck - 0.083 * finish),
          0.082 + 0.088 * finish,
          0.036,
          -0.14 - 0.18 * finish,
          side * (-0.46 * (1 - tuck) + 0.84 * finish),
          side * 0.36 * finish,
          0.09,
          0.07,
          side * 0.41 * finish,
        );
        a.arm(
          w,
          0.32 + 1.83 * finish,
          1.02 * (1 - tuck) - 0.54 * finish,
          0.4 + 1.07 * tuck,
          1.05 * tuck,
        );
        b.arm(
          w,
          0.24 - 0.72 * finish,
          0.95 * (1 - tuck),
          0.33 + 1.12 * tuck,
          0.98 * tuck,
        );
        b.foot(w * tuck, -0.051, 0.223, 0.14, 0.18);
        break;
      }
    }
    this.drop += w * accent * 0.02 * hit;
  }
}
export function pivotAngle(beat: number, side: number) {
  const t = ((beat % 4) + 4) % 4;
  if (t <= 0.94) return 0;
  if (t >= 2.16) return side * tau;
  // Ease into and out of the captured rotation. Keep both exact endpoints
  // for the ankle lock and for late arrivals on a different dance.
  const pos = ramp(t, 0.94, 2.16) * (bank.turn.length - 1);
  const i = Math.min(Math.floor(pos), bank.turn.length - 2);
  const turn = bank.turn[i] + (bank.turn[i + 1] - bank.turn[i]) * (pos - i);
  return side * tau * turn * 0.0001;
}
