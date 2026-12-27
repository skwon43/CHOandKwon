import {
  CylinderGeometry,
  Mesh,
  MeshStandardMaterial,
  type Object3D,
  Quaternion,
  SphereGeometry,
  Vector3,
} from "three";

// Aim a two-link arm at the mouth after the current animation has been evaluated.
export function headReference(root: Object3D) {
  // Cache the rig's neutral head basis before the mixer or dance affects it.
  const neutral = new Quaternion();
  root.getObjectByName("head")?.getWorldQuaternion(neutral);
  return neutral.invert().multiply(root.getWorldQuaternion(new Quaternion()));
}
export function createStageMic(root: Object3D, reference = headReference(root)) {
  const facing = new Quaternion();
  const upper = root.getObjectByName("upperarm_r"),
    lower = root.getObjectByName("lowerarm_r"),
    wrist = root.getObjectByName("hand_r"),
    head = root.getObjectByName("head");
  const handle = new Mesh(
    new CylinderGeometry(0.023, 0.016, 0.22, 8),
    new MeshStandardMaterial({
      color: 0x39383a,
      metalness: 0.58,
      roughness: 0.36,
      emissive: 0x241f20,
    }),
  );
  const grille = new Mesh(
    new SphereGeometry(0.038, 12, 8),
    new MeshStandardMaterial({ color: 0x808080, roughness: 0.48, metalness: 0.62 }),
  );
  grille.position.y = 0.11;
  handle.add(grille);
  const fingers = ["index", "middle", "ring", "pinky"].flatMap((name) =>
    [1, 2, 3].map((joint) => ({
      bone: root.getObjectByName(`${name}_0${joint}_r`),
      q: new Quaternion(),
      angle: joint === 2 ? 1.12 : 0.72,
    })),
  );
  const knuckle = root.getObjectByName("middle_01_r");
  const localHand = new Quaternion();
  handle.visible = false;
  root.add(handle);
  const a = new Vector3(),
    b = new Vector3(),
    c = new Vector3(),
    mouth = new Vector3(),
    goal = new Vector3(),
    bend = new Vector3(),
    axis = new Vector3(),
    elbow = new Vector3(),
    before = new Vector3(),
    after = new Vector3(),
    up = new Vector3(0, 1, 0);
  const localA = new Quaternion(),
    localB = new Quaternion(),
    rotation = new Quaternion(),
    parent = new Quaternion();
  function aim(joint: Object3D, base: Vector3, tip: Vector3, to: Vector3) {
    joint.parent?.getWorldQuaternion(parent);
    rotation
      .setFromUnitVectors(
        before.subVectors(tip, base).normalize(),
        after.subVectors(to, base).normalize(),
      )
      .multiply(parent)
      .multiply(joint.quaternion);
    joint.quaternion.copy(parent.invert()).multiply(rotation);
  }
  return {
    reset() {
      if (handle.visible) {
        upper?.quaternion.copy(localA);
        lower?.quaternion.copy(localB);
        wrist?.quaternion.copy(localHand);
        for (const { bone, q } of fingers) bone?.quaternion.copy(q);
        handle.visible = false;
      }
    },
    perform(reach = 0) {
      if (!upper || !lower || !wrist || !head) return;
      localA.copy(upper.quaternion);
      localB.copy(lower.quaternion);
      localHand.copy(wrist.quaternion);
      upper.getWorldPosition(a);
      lower.getWorldPosition(b);
      wrist.getWorldPosition(c);
      head.getWorldQuaternion(facing).multiply(reference);
      head
        .getWorldPosition(mouth)
        .add(
          before
            .set(0.09 * reach, -0.017 - 0.16 * reach, -0.103 - 0.37 * reach)
            .applyQuaternion(facing),
        );
      goal
        .copy(mouth)
        .add(
          before
            .set(0.129 - 0.05 * reach, -0.145 + 0.05 * reach, -0.105 + 0.25 * reach)
            .applyQuaternion(facing),
        );
      const l = a.distanceTo(b),
        r = b.distanceTo(c);
      axis.subVectors(goal, a);
      const d = Math.min(
        l + r - 0.0001,
        Math.max(Math.abs(l - r) + 0.0001, axis.length()),
      );
      axis.normalize();
      const x = (l * l - r * r + d * d) / (2 * d);
      bend.set(0.58, -1, -0.36).applyQuaternion(facing);
      bend.addScaledVector(axis, -bend.dot(axis)).normalize();
      elbow
        .copy(a)
        .addScaledVector(axis, x)
        .addScaledVector(bend, Math.sqrt(Math.max(0, l * l - x * x)));
      aim(upper, a, b, elbow);
      lower.getWorldPosition(b);
      wrist.getWorldPosition(c);
      aim(lower, b, c, goal);
      wrist.getWorldPosition(c);
      if (knuckle) {
        knuckle.getWorldPosition(b);
        goal.copy(mouth).add(before.set(0.056, -0.046, -0.106).applyQuaternion(facing));
        aim(wrist, c, b, goal);
        knuckle.getWorldPosition(b);
        c.lerp(b, 0.84);
      }
      for (const { bone, q, angle } of fingers)
        if (bone) {
          q.copy(bone.quaternion);
          bone.rotateX(angle);
        }
      root.worldToLocal(c);
      root.worldToLocal(mouth);
      axis.subVectors(mouth, c).normalize();
      handle.position.copy(mouth).addScaledVector(axis, -0.11);
      handle.quaternion.setFromUnitVectors(up, axis);
      handle.visible = true;
    },
    dispose() {
      handle.removeFromParent();
      grille.geometry.dispose();
      grille.material.dispose();
      handle.geometry.dispose();
      handle.material.dispose();
    },
  };
}
