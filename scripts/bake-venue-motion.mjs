// Offline only. See docs/VENUE_MOTION_KO.md for the pinned BVH files.
import { readFileSync, writeFileSync } from "node:fs";
import { AnimationMixer, Quaternion, Vector3, Texture } from "three";
import { BVHLoader } from "three/addons/loaders/BVHLoader.js";
import { GLTFLoader } from "three/addons/loaders/GLTFLoader.js";

const sides = ["Left", "Right"];
const up = new Vector3(0, 1, 0);
const pitch = new Vector3(1, 0, 0);
const forward = new Vector3(0, 0, -1);
const clamp = (x, a, b) => Math.max(a, Math.min(b, x));
const pos = (b) => b.getWorldPosition(new Vector3());
const rotation = (b) => b.getWorldQuaternion(new Quaternion());
const pack = (values, scale) =>
  values.map((v) => {
    if (!Number.isFinite(v)) throw Error("Invalid capture");
    return Math.round(v * scale);
  });

// Skip the reference T-pose. Normalize to the B-03 leg length. The
// actor faces local -Z and their anatomical left is local -X.
function motionSource(id, heading) {
  const { skeleton, clip } = new BVHLoader().parse(
    readFileSync(`.data/motion-input/${id}.bvh`, "utf8"),
  );
  const root = skeleton.bones[0],
    mixer = new AnimationMixer(root);
  mixer.clipAction(clip).play();
  const bone = (name) => skeleton.getBoneByName(name);
  const scale =
    0.85 / (bone("LeftLeg").position.length() + bone("LeftFoot").position.length());
  const points = [
    "Hips",
    "Neck",
    "Head",
    ...sides.flatMap((side) =>
      ["UpLeg", "Foot", "ToeBase", "Arm", "ForeArm", "Hand"].map((part) => side + part),
    ),
  ];
  function sample(t) {
    mixer.setTime(t / 120);
    root.updateMatrixWorld(true);
    return Object.fromEntries(
      points.map((key) => [
        key,
        pos(bone(key))
          .multiplyScalar(scale)
          .applyAxisAngle(up, Math.PI - heading),
      ]),
    );
  }
  return sample;
}

function capture(id, start, period, count, heading) {
  const sample = motionSource(id, heading);
  const first = sample(start),
    end = sample(start + period);
  // Remove global travel and the slow floor drift of the source. Ease
  // the overlap using samples from both sides of the cycle boundary.
  const frames = [];
  const points = Object.keys(first);
  for (let i = 0; i < count; i++) {
    const phase = i / count;
    const t = start + phase * period;
    const pose = sample(t);
    if (phase > 0.9) {
      const f = (phase - 0.9) * 10;
      const previous = sample(t - period);
      for (const key of points)
        pose[key].lerp(
          previous[key].add(end.Hips).sub(first.Hips),
          f * f * (3 - 2 * f),
        );
    }
    for (const key of points) pose[key].sub(first.Hips.clone().lerp(end.Hips, phase));
    frames.push(pose);
  }
  const floor = Math.min(...frames.flatMap((p) => [p.LeftFoot.y, p.RightFoot.y]));
  for (const frame of frames) for (const v of Object.values(frame)) v.y -= floor;
  return frames;
}
function yawOf(left, right) {
  const span = right.clone().sub(left);
  return Math.atan2(-span.z, span.x);
}
const loader = new GLTFLoader();
loader.register(() => ({ name: "rig-only", loadTexture: async () => new Texture() }));
const { scene } = await loader.parseAsync(
  Uint8Array.from(readFileSync("public/world/b03.glb")).buffer,
  "",
);
scene.rotation.y = Math.PI;
const bones = [
  "pelvis",
  "spine_02",
  "spine_03",
  "head",
  ...["l", "r"].flatMap((s) =>
    ["upperarm", "lowerarm", "thigh", "calf", "foot"].map((b) => `${b}_${s}`),
  ),
];
const joint = (key) => scene.getObjectByName(key);
const rest = bones.map((key) => joint(key).quaternion.clone());
const pelvis = joint("pelvis");
const flat = ["l", "r"].map((s) => rotation(joint(`foot_${s}`)));
function turn(bone, axis, radians) {
  const basis = rotation(bone.parent).invert();
  bone.quaternion.premultiply(
    new Quaternion().setFromAxisAngle(axis.clone().applyQuaternion(basis), radians),
  );
}
function aim(bone, tip, direction) {
  const initial = pos(tip).sub(pos(bone)).normalize();
  const align = new Quaternion().setFromUnitVectors(
    initial,
    direction.clone().normalize(),
  );
  const parent = rotation(bone.parent);
  bone.quaternion.premultiply(parent.clone().invert().multiply(align).multiply(parent));
}

// Preserve the recorded ankle trajectory and solve the target leg with
// the actual B-03 segment lengths. Do not transfer source bone scales.
function gait(frames, jog) {
  const avg = frames.reduce((n, p) => n + p.Hips.y, 0) / frames.length;
  const base = sides.map((side) => Math.min(...frames.map((p) => p[`${side}Foot`].y)));
  return frames.map((p) => {
    bones.forEach((key, i) => {
      joint(key).quaternion.copy(rest[i]);
    });
    const height = (jog ? 0.861 : 0.897) + p.Hips.y - avg;
    const center = new Vector3(
      clamp(p.Hips.x, -0.045, 0.045),
      height,
      clamp(p.Hips.z, -0.025, 0.025),
    );
    const targets = sides.map((side, i) => {
      const f = p[`${side}Foot`];
      const lift = Math.max(0, f.y - base[i] - 0.013);
      const x = clamp((i ? 1 : -1) * f.x, 0.045, 0.155) * (i ? 1 : -1);
      const z = clamp(f.z, -0.38, 0.47);
      const foot = new Vector3(x, 0.075 + lift, z);
      const reach = Math.sqrt(
        0.848 ** 2 - (x - center.x - (i ? 0.109 : -0.109)) ** 2 - (z - center.z) ** 2,
      );
      center.y = Math.min(center.y, foot.y + reach);
      return foot;
    });
    pelvis.position.copy(pelvis.parent.worldToLocal(center));
    const twist = yawOf(p.LeftUpLeg, p.RightUpLeg);
    turn(pelvis, up, twist * 0.68);
    const torso = p.Neck.clone().sub(p.Hips);
    const lean = clamp(Math.atan2(torso.z, torso.y), -0.38, 0.03);
    turn(joint("spine_02"), pitch, 0.7 * lean);
    turn(joint("spine_03"), up, yawOf(p.LeftArm, p.RightArm) - twist * 0.68);
    turn(joint("head"), pitch, -lean * 0.68);
    for (const [i, side] of sides.entries()) {
      const s = i ? "r" : "l";
      const arm = joint(`upperarm_${s}`),
        lower = joint(`lowerarm_${s}`);
      const swing = p[`${side}ForeArm`].clone().sub(p[`${side}Arm`]);
      swing.x = (i ? 1 : -1) * Math.max(0.06, Math.abs(swing.x));
      aim(arm, lower, swing);
      const curl = p[`${side}Hand`].clone().sub(p[`${side}ForeArm`]);
      aim(lower, joint(`hand_${s}`), curl);
      const thigh = joint(`thigh_${s}`),
        calf = joint(`calf_${s}`),
        ankle = joint(`foot_${s}`);
      const hip = pos(thigh),
        leg = targets[i].clone().sub(hip);
      const a = hip.distanceTo(pos(calf)),
        b = pos(calf).distanceTo(pos(ankle));
      const d = leg.length(),
        r = (a * a - b * b + d * d) / (2 * d);
      const knee = forward
        .clone()
        .addScaledVector(leg, -forward.dot(leg) / (d * d))
        .normalize()
        .multiplyScalar(Math.sqrt(Math.max(0, a * a - r * r)))
        .addScaledVector(leg, r / d);
      aim(thigh, calf, knee);
      aim(calf, ankle, targets[i].clone().sub(pos(calf)));
      ankle.quaternion.copy(rotation(calf).invert()).multiply(flat[i]);
      const toe = p[`${side}ToeBase`].clone().sub(p[`${side}Foot`]);
      const roll = clamp(
        Math.atan2(toe.y, Math.hypot(toe.x, toe.z)) + 0.37,
        -0.73,
        0.24,
      );
      turn(ankle, pitch, Math.max(roll, -(targets[i].y - 0.075) * 5));
    }
    return pack(
      [
        ...pelvis.position.toArray(),
        ...bones.flatMap((key) => joint(key).quaternion.toArray()),
      ],
      10000,
    );
  });
}

// Beat-domain targets for ClubPose. Keep the planted shoe at the origin
// of its stance. Choreography controls accents and the free ankle.
function phrase(frames) {
  const avg = frames
    .reduce((v, p) => v.add(p.Hips), new Vector3())
    .divideScalar(frames.length);
  return frames.map((p) => {
    const body = p.Neck.clone().sub(p.Hips);
    const shoulder = p.RightArm.clone().sub(p.LeftArm);
    const sway = clamp(p.Hips.x - avg.x, -0.19, 0.19);
    const dip = clamp(0.069 + avg.y - p.Hips.y, 0.02, 0.16);
    const twist = clamp(yawOf(p.LeftArm, p.RightArm), -0.76, 0.76);
    const lean = clamp(
      Math.atan2(shoulder.y, Math.hypot(shoulder.x, shoulder.z)),
      -0.38,
      0.38,
    );
    const bend = clamp(Math.atan2(body.z, body.y), -0.56, 0.25);
    const limbs = sides.flatMap((side, i) => {
      const upper = p[`${side}ForeArm`].clone().sub(p[`${side}Arm`]);
      const lower = p[`${side}Hand`].clone().sub(p[`${side}ForeArm`]);
      const foot = p[`${side}Foot`].clone().sub(p.Hips);
      const rise = Math.max(0, p[`${side}Foot`].y - p[`${sides[1 - i]}Foot`].y - 0.018);
      return [
        clamp(Math.atan2(-upper.z, -upper.y), -1.1, 2.4),
        clamp(Math.asin(upper.normalize().x * (i ? 1 : -1)), 0, 1.3),
        clamp(upper.angleTo(lower), 0, 2.45),
        clamp(-foot.x * (i ? -1 : 1) - 0.1, -0.1, 0.24),
        clamp(rise, 0, 0.3),
        clamp(foot.z, -0.36, 0.32),
      ];
    });
    return pack([sway, dip, bend, twist, lean, ...limbs], 1000);
  });
}

// Each row maps equal parts of a phrase to landmarks in the original take.
// Repeated frames keep the stops in the lock sharp. The jump uses two real
// takeoffs. The spin keeps a single support foot and discards root travel.
function accents(id, cues, count = 48) {
  const sample = motionSource(id, 0);
  function read(frame) {
    const p = sample(frame);
    const hips = yawOf(p.LeftUpLeg, p.RightUpLeg);
    const across = p.RightArm.clone().sub(p.LeftArm);
    const shoulders = yawOf(p.LeftArm, p.RightArm);
    const delta = shoulders - hips;
    // Measure in the dancer's facing direction, even during a full turn.
    for (const v of Object.values(p)) v.applyAxisAngle(up, -hips);
    const stance = (p.LeftFoot.x + p.RightFoot.x) / 2;
    const body = p.Neck.clone().sub(p.Hips);
    const arm = (side) => {
      const hand = p[`${side}Hand`].clone().sub(p[`${side}Arm`]);
      return [hand.y, -hand.z, p[`${side}ForeArm`].y - p[`${side}Arm`].y];
    };
    return [
      p.Hips.x - stance,
      p.Hips.y,
      Math.atan2(body.z, body.y),
      Math.asin(clamp(across.y / across.length(), -1, 1)),
      Math.atan2(Math.sin(delta), Math.cos(delta)),
      ...arm("Left"),
      ...arm("Right"),
    ];
  }
  const values = [];
  for (let i = 0; i <= count; i++) {
    const t = (i * (cues.length - 1)) / count;
    const k = Math.min(Math.floor(t), cues.length - 2);
    const row = read(cues[k] + (cues[k + 1] - cues[k]) * (t - k));
    values.push(row);
  }
  // Blend the last few samples back to the opening stance, then normalize
  // each channel with a noise floor so near-static arms do not jitter.
  const fade = Math.round(count / 8);
  for (let i = 1; i <= fade; i++) {
    const u = i / fade;
    const row = values[count - fade + i];
    for (let j = 0; j < row.length; j++)
      row[j] += (values[0][j] - row[j]) * u * u * (3 - 2 * u);
  }
  const limits = values[0].map((_, c) => {
    const channel = values.map((v) => v[c]);
    const lo = Math.min(...channel),
      hi = Math.max(...channel);
    const threshold = [0.06, 0.05, 0.13, 0.1, 0.16][c] ?? 0.14;
    return [(lo + hi) / 2, Math.max(threshold, (hi - lo) / 2)];
  });
  return values.slice(0, -1).map((row, i) =>
    pack(
      row.map((value, c) => {
        const prev = values[(i + count - 1) % count][c],
          next = values[i + 1][c];
        const filtered = (prev + 6 * value + next) / 8;
        return (filtered - limits[c][0]) / limits[c][1];
      }),
      1000,
    ),
  );
}

function turnProgress() {
  const sample = motionSource("05_11", 0);
  let prior = 0,
    total = 0;
  const yaw = [];
  for (let f = 149; f <= 226; f++) {
    const p = sample(f);
    const angle = yawOf(p.LeftUpLeg, p.RightUpLeg);
    const diff = prior - angle;
    if (f > 149) total += Math.max(0, Math.atan2(Math.sin(diff), Math.cos(diff)));
    yaw.push(total);
    prior = angle;
  }
  if (Math.abs(total - 2 * Math.PI) > 0.06) throw Error("Not a single pivot");
  return pack(
    yaw.map((angle) => angle / total),
    10000,
  );
}

const data = {
  bones,
  roll: accents("55_02", [1230, 1262, 1294, 1326, 1358, 1390, 1422, 1454, 1486]),
  lock: accents(
    "14_01",
    [
      266, 291, 291, 291, 315, 335, 335, 335, 315, 291, 315, 335, 356, 365, 373, 380,
      386,
    ],
    64,
  ),
  drop: accents(
    "90_30",
    [
      480, 495, 511, 530, 551, 570, 589, 607, 622, 638, 652, 671, 677, 687, 697, 704,
      714,
    ],
  ),
  liquid: accents("05_02", [334, 369, 405, 441, 474, 495, 515, 550, 588]),
  jump: accents(
    "49_02",
    [
      118, 146, 168, 182, 199, 214, 228, 237, 242, 247, 265, 281, 293, 305, 320, 329,
      336,
    ],
    64,
  ),
  spin: accents(
    "05_11",
    [
      113, 126, 139, 147, 154, 169, 185, 201, 217, 226, 237, 243, 251, 263, 276, 289,
      302,
    ],
  ),
  turn: turnProgress(),
  walk: gait(capture("07_01", 22, 126, 32, 0), false),
  jog: gait(capture("02_03", 16, 95, 28, -0.055), true),
  salsa: phrase(capture("60_01", 149, 256, 56, 1.56)),
  moon: phrase(capture("90_32", 345, 240, 56, -2.98)),
  charleston: phrase(capture("93_03", 64, 289, 64, -1.56)),
};
writeFileSync("public/world/b03-motion.json", `${JSON.stringify(data)}\n`);
