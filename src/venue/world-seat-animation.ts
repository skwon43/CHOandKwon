import { Bone, Matrix4, type Object3D, Quaternion, Vector3 } from "three";

type Point = readonly [number, number, number];

export type WorldSeatPhase = "sitting" | "seated" | "standing";

export type WorldSeatAnimationAnchor = {
  seatType: "sofa" | "bar-stool";
  position: Point;
  rotation: number;
  approachPosition: Point;
  exitPosition: Point;
  supportHeight: number;
  footrestPosition?: Point;
};

type BindJoint = {
  bone: Bone;
  position: Vector3;
  rotation: Quaternion;
  localRotation: Quaternion;
};

const up = new Vector3(0, 1, 0);
const front = new Vector3(0, 0, -1);
const sideAxis = new Vector3(1, 0, 0);

function ease(value: number) {
  const time = Math.max(0, Math.min(value, 1));
  return time * time * (3 - 2 * time);
}

function directionBetween(from: BindJoint, to: BindJoint) {
  return to.position.clone().sub(from.position);
}

export function createWorldSeatAnimation(rig: Object3D) {
  const parent = rig.parent;
  if (!parent) return null;
  const frame = parent;
  rig.updateWorldMatrix(true, true);

  const frameInverse = new Matrix4().copy(frame.matrixWorld).invert();
  const restMatrix = new Matrix4();
  const jointScale = new Vector3();
  function bind(name: string): BindJoint | undefined {
    const bone = rig.getObjectByName(name);
    if (!(bone instanceof Bone)) return undefined;
    const position = new Vector3();
    const rotation = new Quaternion();
    restMatrix.multiplyMatrices(frameInverse, bone.matrixWorld);
    restMatrix.decompose(position, rotation, jointScale);
    return {
      bone,
      position,
      rotation,
      localRotation: bone.quaternion.clone(),
    };
  }

  function bindSide(side: "l" | "r", sign: number) {
    const thigh = bind(`thigh_${side}`);
    const calf = bind(`calf_${side}`);
    const foot = bind(`foot_${side}`);
    const toe = bind(`ball_${side}`);
    const arm = bind(`upperarm_${side}`);
    const forearm = bind(`lowerarm_${side}`);
    const hand = bind(`hand_${side}`);
    if (!thigh || !calf || !foot || !toe || !arm || !forearm || !hand) return undefined;
    return {
      sign,
      thigh,
      calf,
      foot,
      toe,
      arm,
      forearm,
      thighAxis: directionBetween(thigh, calf),
      calfAxis: directionBetween(calf, foot),
      armAxis: directionBetween(arm, forearm),
      forearmAxis: directionBetween(forearm, hand),
    };
  }

  const pelvis = bind("pelvis");
  const spine = bind("spine_02");
  const left = bindSide("l", 1);
  const right = bindSide("r", -1);
  if (!pelvis || !spine || !left || !right) return null;

  const sides = [left, right];
  const saved = [
    pelvis,
    spine,
    ...sides.flatMap(({ thigh, calf, foot, toe, arm, forearm }) => [
      thigh,
      calf,
      foot,
      toe,
      arm,
      forearm,
    ]),
  ].map(({ bone }) => ({
    bone,
    position: new Vector3(),
    rotation: new Quaternion(),
  }));
  const worldQuaternion = new Quaternion();
  const targetQuaternion = new Quaternion();
  const parentInverseQuaternion = new Quaternion();
  const parentInverse = new Matrix4();
  const normalizedAxis = new Vector3();
  const normalizedDirection = new Vector3();
  const worldPosition = new Vector3();
  const frameQuaternion = new Quaternion();
  const seatQuaternion = new Quaternion();
  const localSeatYaw = new Quaternion();
  const localForward = new Vector3();
  let overridden = false;

  function setPosition(joint: BindJoint, point: Vector3) {
    const { bone } = joint;
    if (!bone.parent) return;
    bone.parent.updateWorldMatrix(true, false);
    bone.position
      .copy(point)
      .applyMatrix4(frame.matrixWorld)
      .applyMatrix4(parentInverse.copy(bone.parent.matrixWorld).invert());
  }

  function setRotation(joint: BindJoint, rotation: Quaternion, weight = 1) {
    const { bone } = joint;
    if (!bone.parent) return;
    bone.parent.getWorldQuaternion(parentInverseQuaternion).invert();
    worldQuaternion.multiplyQuaternions(frameQuaternion, rotation);
    targetQuaternion.multiplyQuaternions(parentInverseQuaternion, worldQuaternion);
    bone.quaternion.slerp(targetQuaternion, weight);
  }

  function aim(joint: BindJoint, axis: Vector3, direction: Vector3, weight = 1) {
    const rest = joint.rotation.clone().premultiply(localSeatYaw);
    const from = normalizedAxis.copy(axis).applyQuaternion(localSeatYaw).normalize();
    const to = normalizedDirection.copy(direction).normalize();
    const turn = new Quaternion().setFromUnitVectors(from, to);
    setRotation(joint, rest.premultiply(turn), weight);
  }

  function placeLeg(
    side: NonNullable<ReturnType<typeof bindSide>>,
    targetAnkle: Vector3,
    weight: number,
  ) {
    const { thigh, calf, foot, toe, thighAxis, calfAxis } = side;
    const hip = thigh.bone
      .getWorldPosition(worldPosition)
      .clone()
      .applyMatrix4(frameInverse);
    const line = targetAnkle.clone().sub(hip);
    const upper = thighAxis.length();
    const lower = calfAxis.length();
    const measured = line.length();
    if (measured < 0.001) return;
    const reach = Math.max(
      Math.abs(upper - lower) + 0.001,
      Math.min(measured, upper + lower - 0.001),
    );
    line.multiplyScalar(1 / measured);
    const ankle = hip.clone().addScaledVector(line, reach);
    const along = (upper * upper - lower * lower + reach * reach) / (2 * reach);
    const kneeHeight = Math.sqrt(Math.max(0, upper * upper - along * along));
    const bend = localForward
      .clone()
      .addScaledVector(line, -localForward.dot(line))
      .normalize();
    const knee = hip
      .clone()
      .addScaledVector(line, along)
      .addScaledVector(bend, kneeHeight);
    aim(thigh, thighAxis, knee.clone().sub(hip));
    aim(calf, calfAxis, ankle.clone().sub(knee));
    setPosition(foot, ankle);
    setRotation(foot, foot.rotation.clone().premultiply(localSeatYaw));
    toe.bone.quaternion.slerp(toe.localRotation, weight);
  }

  return {
    reset() {
      if (!overridden) return;
      for (const { bone, position, rotation } of saved) {
        bone.position.copy(position);
        bone.quaternion.copy(rotation);
      }
      overridden = false;
    },

    apply(
      anchor: WorldSeatAnimationAnchor,
      phase: WorldSeatPhase,
      progress: number,
      standingOrigin?: Point,
    ) {
      if (overridden) this.reset();
      const travelTime = Math.max(0, Math.min(progress, 1));
      const seated = phase === "seated";
      const rising = phase === "standing";
      const weight = seated ? 1 : rising ? 1 - ease(travelTime) : ease(travelTime);
      if (weight <= 0) return;
      for (const { bone, position, rotation } of saved) {
        position.copy(bone.position);
        rotation.copy(bone.quaternion);
      }
      overridden = true;

      frame.updateWorldMatrix(true, false);
      frame.getWorldQuaternion(frameQuaternion);
      frameInverse.copy(frame.matrixWorld).invert();
      seatQuaternion.setFromAxisAngle(up, anchor.rotation + Math.PI);
      localSeatYaw
        .identity()
        .slerp(frameQuaternion.clone().invert().multiply(seatQuaternion), weight);
      localForward.copy(front).applyQuaternion(localSeatYaw);
      const seat = new Vector3(...anchor.position);
      const forward = front.clone().applyQuaternion(seatQuaternion);
      const stepOrigin = new Vector3(
        ...(standingOrigin ?? (rising ? anchor.exitPosition : anchor.approachPosition)),
      );
      const stool = anchor.seatType === "bar-stool";
      const seatedPelvis = seat.clone().addScaledVector(forward, stool ? 0.034 : -0.01);
      seatedPelvis.y += stool ? 0.139 : 0.136;
      const standingPelvis = pelvis.position
        .clone()
        .applyQuaternion(frameQuaternion)
        .add(stepOrigin);
      const mountTime = rising ? 1 - travelTime : travelTime;
      const mountArc =
        stool && !seated
          ? Math.min(ease((mountTime - 0.03) / 0.26), ease((0.96 - mountTime) / 0.22))
          : 0;
      // Approach the stool from its open side to clear the curved backrest and pedestal.
      const mountSide = new Vector3(-1, 0, 0).applyQuaternion(seatQuaternion);
      if (stepOrigin.clone().sub(seat).dot(mountSide) < 0) mountSide.negate();
      const shift = seated ? 0 : Math.sin(Math.PI * weight);
      const blendedPelvis = standingPelvis
        .lerp(seatedPelvis, weight)
        .addScaledVector(forward, shift * (stool ? 0.05 : 0.09))
        .addScaledVector(mountSide, mountArc * 0.43);
      blendedPelvis.y += mountArc * 0.12;
      setPosition(pelvis, blendedPelvis.applyMatrix4(frameInverse));
      const flex = new Quaternion().setFromAxisAngle(sideAxis, -0.24 * shift);
      spine.bone.quaternion.multiply(flex);

      for (const side of sides) {
        const { sign, foot, arm, forearm, armAxis, forearmAxis } = side;
        const grounded = foot.position
          .clone()
          .applyQuaternion(frameQuaternion)
          .add(stepOrigin);
        const flatHeel =
          stool && anchor.footrestPosition
            ? new Vector3(...anchor.footrestPosition).addScaledVector(forward, -0.039)
            : seat.clone().addScaledVector(forward, stool ? 0.179 : 0.475);
        flatHeel.add(new Vector3(-0.156 * sign, 0, 0).applyQuaternion(seatQuaternion));
        flatHeel.y = anchor.supportHeight + foot.position.y + 0.001;
        const timing = sign > 0 ? 0 : 0.07;
        const step = seated ? 1 : ease((travelTime - timing - 0.12) / (0.76 - timing));
        const transferred = rising ? 1 - step : step;
        const ankle = grounded
          .lerp(flatHeel, transferred)
          .addScaledVector(mountSide, mountArc * 0.47)
          .addScaledVector(forward, mountArc * 0.08);
        if (!seated) ankle.y += Math.sin(Math.PI * step) * (stool ? 0.09 : 0.025);
        placeLeg(side, ankle.applyMatrix4(frameInverse), weight);

        const upperArm = new Vector3(
          -0.17 * sign,
          -0.95,
          stool ? -0.19 : -0.25,
        ).applyQuaternion(localSeatYaw);
        const lowerArm = new Vector3(
          0.18 * sign,
          -0.38,
          stool ? -0.83 : -0.9,
        ).applyQuaternion(localSeatYaw);
        aim(arm, armAxis, upperArm, weight);
        aim(forearm, forearmAxis, lowerArm, weight);
      }
    },
  };
}
