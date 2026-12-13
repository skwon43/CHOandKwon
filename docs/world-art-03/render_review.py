"""Render matched review cameras and B-03 posed on the actual candidate seats."""

import json
import sys
from math import cos, sin, sqrt, tan, radians
from pathlib import Path

import bpy
from mathutils import Matrix, Vector
from mathutils.bvhtree import BVHTree

HERE = Path(__file__).resolve().parent
ROOT = HERE.parents[1]
WORLD = ROOT / "public" / "world"
OUTPUT = HERE / "images"
VIEWS = {
    "venue": ((0.05, -10.8, 2.48), (0, 7.7, 2.28), 81),
    "lounge": ((-5.64, -11.38, 1.88), (-8.85, -14.07, 0.72), 71),
    "bar": ((7.66, -15.0, 1.92), (10.78, -12.71, 1.16), 65),
    "dj-stage": ((3.95, 8.34, 2.77), (0, 10.28, 2.18), 73),
    "dj-console": ((1.76, 11.46, 2.48), (-0.20, 9.73, 1.67), 60),
}


def load_json(path):
    return json.loads(path.read_text(encoding="utf-8"))


def blender(point):
    x, y, z = point
    return Vector((x, -z, y))


def load_venue(version):
    bpy.ops.wm.read_factory_settings(use_empty=True)
    filename = "underground_club_baked.glb" if version == "baseline" else "underground_club_art_03.glb"
    bpy.ops.import_scene.gltf(filepath=str(WORLD / filename))
    for obj in bpy.context.scene.objects:
        if obj.name.startswith(("Collider_", "Marker_")) or obj.type == "LIGHT":
            obj.hide_render = True
    scene = bpy.context.scene
    scene.render.engine = "CYCLES"
    scene.cycles.samples = 12
    scene.cycles.use_denoising = True
    scene.cycles.max_bounces = 4
    scene.render.resolution_x = 840
    scene.render.resolution_y = 490
    scene.render.resolution_percentage = 100
    scene.view_settings.view_transform = "AgX"
    scene.view_settings.exposure = 0.85
    world = bpy.data.worlds.new("Review neutral bounce")
    scene.world = world
    world.use_nodes = True
    background = next(n for n in world.node_tree.nodes if n.type == "BACKGROUND")
    background.inputs["Color"].default_value = (0.29, 0.27, 0.36, 1)
    background.inputs["Strength"].default_value = 0.28
    # Matched area sources make the visual A/B readable offline. The browser uses the baked house rig.
    for name, pos, target, energy, color, size in (
        ("Amber lounge", (-7, -11.7, 3.4), (-8.6, -14, 0.5), 580, (1, 0.54, 0.26), 3.2),
        ("Amber bar", (8.8, -13.3, 3.1), (10.7, -13.0, 0.8), 440, (1, 0.58, 0.32), 2.8),
        ("Lounge lift", (-9.2, -10.2, 2.96), (-9.4, -14.4, 0.5), 150, (0.72, 0.64, 0.57), 2.0),
        ("House soft key", (0, -3.0, 4.3), (0, 9.0, 1.2), 1700, (0.53, 0.56, 0.68), 6.0),
        ("Violet stage", (-4.4, 8.6, 4.4), (0, 10, 1.6), 490, (0.53, 0.22, 1), 3.4),
        ("Aqua stage", (4.7, 8.3, 4.5), (0, 10, 1.6), 470, (0.19, 0.77, 1), 3.2),
        ("DJ technical fill", (0.2, 11.6, 4.35), (0, 9.81, 1.8), 125, (0.58, 0.73, 0.86), 2.35),
    ):
        lamp = bpy.data.lights.new(name, "AREA")
        lamp.energy, lamp.color, lamp.shape, lamp.size = energy, color, "DISK", size
        obj = bpy.data.objects.new(name, lamp)
        scene.collection.objects.link(obj)
        obj.location = pos
        obj.rotation_euler = (Vector(target) - obj.location).to_track_quat("-Z", "Y").to_euler()
    return scene


def render(scene, name, view):
    eye, target, hfov = view
    data = bpy.data.cameras.new(name)
    data.sensor_fit = "HORIZONTAL"
    data.lens = data.sensor_width / (2 * tan(radians(hfov) / 2))
    data.clip_start = 0.06
    obj = bpy.data.objects.new(name, data)
    obj.location = eye
    obj.rotation_euler = (Vector(target) - obj.location).to_track_quat("-Z", "Y").to_euler()
    scene.collection.objects.link(obj)
    scene.camera = obj
    scene.render.filepath = str(OUTPUT / f"{name}.png")
    bpy.ops.render.render(write_still=True)
    bpy.data.objects.remove(obj, do_unlink=True)


def aim(rest, origin, old_direction, new_direction):
    turn = old_direction.normalized().rotation_difference(new_direction.normalized()).to_matrix()
    result = (turn @ rest.to_3x3()).to_4x4()
    result.translation = origin
    return result


def apply_pose(bones, rest, overrides):
    poses = {}
    def hierarchy(parent):
        yield parent
        for child in parent.children:
            yield from hierarchy(child)

    ordered = (bone for root in bones if root.parent is None for bone in hierarchy(root))
    for bone in ordered:
        name = bone.name
        parent = bone.parent
        if parent:
            parent_pose = poses[parent.name]
            parent_rest = rest[parent.name]
            natural = parent_pose @ parent_rest.inverted() @ rest[name]
            pose = overrides.get(name, natural)
            bone.matrix_basis = bone.bone.convert_local_to_pose(
                pose, rest[name], parent_matrix=parent_pose, parent_matrix_local=parent_rest, invert=True
            )
        else:
            pose = overrides.get(name, rest[name])
            bone.matrix_basis = bone.bone.convert_local_to_pose(pose, rest[name], invert=True)
        poses[name] = pose
    bpy.context.view_layer.update()


def mesh_points(obj):
    evaluated = obj.evaluated_get(bpy.context.evaluated_depsgraph_get())
    return [evaluated.matrix_world @ vertex.co for vertex in evaluated.data.vertices]


def rounded(point):
    return [round(v, 5) for v in point]


def world_bvh(objects):
    vertices, polygons = [], []
    for obj in objects:
        evaluated = obj.evaluated_get(bpy.context.evaluated_depsgraph_get())
        start = len(vertices)
        vertices.extend(evaluated.matrix_world @ vertex.co for vertex in evaluated.data.vertices)
        polygons.extend(tuple(start + i for i in face.vertices) for face in evaluated.data.polygons)
    return BVHTree.FromPolygons(vertices, polygons)


def make_pose(record):
    previous = set(bpy.context.scene.objects)
    bpy.ops.import_scene.gltf(filepath=str(WORLD / "b03.glb"))
    imported = [obj for obj in bpy.context.scene.objects if obj not in previous]
    rig = next(obj for obj in imported if obj.type == "ARMATURE")
    rig.animation_data_clear()
    bones = rig.pose.bones
    rest = {bone.name: bone.bone.matrix_local.copy() for bone in bones}
    shoes = next(obj for obj in imported if obj.name.startswith("B03_Shoes"))
    pants = next(obj for obj in imported if obj.name.startswith("B03_Bottom"))
    rig_scale = 1.75 / 1.76142
    # B-03 faces Blender -Y in bind pose; the seat manifest uses +Z as zero yaw.
    seat = blender(record["position"])
    yaw = record["rotation"]
    forward = Vector((sin(yaw), -cos(yaw), 0))
    right = Vector((cos(yaw), sin(yaw), 0))
    is_stool = record["seatType"] == "bar-stool"
    rig.scale = (rig_scale,) * 3
    rig.rotation_mode = "XYZ"
    rig.rotation_euler.z = yaw
    rig.location = seat
    bpy.context.view_layer.update()
    inverse = rig.matrix_world.inverted()
    seat_to_hip = 0.113 if is_stool else 0.121
    hip_world = seat - forward * (0.093 if is_stool else 0.108) + Vector((0, 0, seat_to_hip))
    hip = rest["pelvis"].copy()
    hip.translation = inverse @ hip_world
    pelvis_move = hip @ rest["pelvis"].inverted()
    overrides = {"pelvis": hip}
    support = record["supportHeight"]
    foot_distance = 0.144 if is_stool else 0.365
    knee_positions = []
    for side, sign in (("l", 1), ("r", -1)):
        thigh, calf, foot = (f"{joint}_{side}" for joint in ("thigh", "calf", "foot"))
        heel = seat + forward * foot_distance + right * sign * 0.145
        heel.z = support + 0.0746 * rig_scale
        ankle = inverse @ heel
        hip_joint = pelvis_move @ rest[thigh].translation
        thigh_vector = rest[calf].translation - rest[thigh].translation
        calf_vector = rest[foot].translation - rest[calf].translation
        leg = ankle - hip_joint
        d = leg.length
        length_a = thigh_vector.length
        length_b = calf_vector.length
        along = (length_a ** 2 - length_b ** 2 + d ** 2) / (2 * d)
        delta = sqrt(max(0.0, length_a ** 2 - along ** 2))
        line = leg.normalized()
        front = Vector((0, -1, 0))
        bend = (front - front.dot(line) * line).normalized()
        knee = hip_joint + along * line + delta * bend
        overrides[thigh] = aim(rest[thigh], hip_joint, thigh_vector, knee - hip_joint)
        overrides[calf] = aim(rest[calf], knee, calf_vector, ankle - knee)
        flat_foot = rest[foot].copy()
        flat_foot.translation = ankle
        overrides[foot] = flat_foot
        knee_positions.append(rig.matrix_world @ knee)
        arm, forearm, hand = (f"{joint}_{side}" for joint in ("upperarm", "lowerarm", "hand"))
        shoulder = pelvis_move @ rest[arm].translation
        upper_vector = rest[forearm].translation - rest[arm].translation
        lower_vector = rest[hand].translation - rest[forearm].translation
        upper_direction = Vector((0.17 * sign, -0.25, -0.95))
        elbow = shoulder + upper_vector.length * upper_direction.normalized()
        overrides[arm] = aim(rest[arm], shoulder, upper_vector, upper_direction)
        overrides[forearm] = aim(rest[forearm], elbow, lower_vector, Vector((-0.18 * sign, -0.90, -0.38)))
    apply_pose(bones, rest, overrides)
    actual_shoes = mesh_points(shoes)
    cushion = next(obj for obj in previous if obj.get("related_collision_id") == record["collisionId"]
                   and not obj.name.startswith("Collider_"))
    obstacles = world_bvh([cushion])
    foot_support = []
    for sign in (-1, 1):
        near = [p for p in actual_shoes if sign * (p - seat).dot(right) > 0.05
                and (not is_stool or abs((p - seat).dot(forward) - 0.218) < 0.016)]
        contact = min((p.z for p in near), default=None)
        if not near:
            print("NO SUPPORT VERTICES", record["seatId"], sign, "rig location", rounded(rig.location),
                  "shoe x/y/z bounds", [(min(p[i] for p in actual_shoes), max(p[i] for p in actual_shoes))
                                         for i in range(3)], "shoe parent", shoes.parent)
        if is_stool:
            point = seat + forward * 0.218 + right * sign * 0.145
            point.z = 0.49
            hit = obstacles.ray_cast(point, Vector((0, 0, -1)), 0.24)[0]
            support_value = hit.z if hit else None
        else:
            support_value = support
        foot_support.append({"lowestSoleAtSupportM": round(contact, 5) if contact is not None else None,
                             "surfaceM": round(support_value, 5) if support_value is not None else None,
                             "gapM": round(contact - support_value, 5)
                             if support_value is not None and contact is not None else None})
    hip_contact = [p.z for p in mesh_points(pants)
                   if abs((p - seat).dot(right)) < 0.19 and abs((p - hip_world).dot(forward)) < 0.11]
    body_cushion = world_bvh([pants])
    contacts = len(body_cushion.overlap(obstacles))
    nearby_table = ("AR2 Bar | Counter cabinet and stone worktop" if is_stool else
                    "AR2 Front Oval Coffee Table" if record["collisionId"].startswith("Front") else
                    f"AR2 {record['collisionId'].replace('Sofa', 'Table')}")
    obstacle = bpy.context.scene.objects.get(nearby_table)
    secondary_contacts = len(world_bvh([pants, shoes]).overlap(world_bvh([obstacle]))) if obstacle else None
    return imported, {
        "seatId": record["seatId"], "seatTopM": round(seat.z, 5),
        "hipRegionPantsMinimumM": round(min(hip_contact), 5), "hips": rounded(hip_world),
        "knees": [rounded(pos) for pos in knee_positions], "footSupport": foot_support,
        "pantsSeatIntersectingTrianglePairs": contacts,
        "legsOrShoesTableOrCounterIntersectingTrianglePairs": secondary_contacts,
    }


def main():
    args = set(sys.argv[sys.argv.index("--") + 1:]) if "--" in sys.argv else set()
    OUTPUT.mkdir(exist_ok=True)
    if "baseline" in args or not args:
        scene = load_venue("baseline")
        for key in ("venue", "lounge", "bar"):
            render(scene, f"baseline-{key}", VIEWS[key])
    if "candidate" in args or not args:
        scene = load_venue("candidate")
        selected = args & set(VIEWS)
        for key, view in VIEWS.items():
            if not selected or key in selected:
                render(scene, f"candidate-{key}", view)
    if "poses" in args or "pose-check" in args or not args:
        scene = load_venue("candidate")
        scene.render.resolution_percentage = 86
        scene.cycles.samples = 8
        seats = {row["seatId"]: row for row in load_json(WORLD / "art-03" / "seat-anchors.json")["seats"]}
        checks = []
        selected = args & {"sofa", "side-sofa", "bar-stool"}
        for key, label, eye, target, fov in (
            ("FrontLoungeRear-03", "sofa", (-6.55, -12.97, 1.24), (-8.38, -14.64, 0.70), 65),
            ("EastSofa3-01", "side-sofa", (8.59, -1.64, 1.40), (11.02, -0.85, 1.11), 65),
            ("BarStool2-01", "bar-stool", (9.20, -15.34, 1.15), (10.30, -13.68, 0.99), 67),
        ):
            imported, metrics = make_pose(seats[key])
            checks.append(metrics)
            if "pose-check" not in args and (not selected or label in selected):
                render(scene, f"pose-{label}", (eye, target, fov))
            for obj in imported:
                bpy.data.objects.remove(obj, do_unlink=True)
        (HERE / "pose-verification.json").write_text(json.dumps(checks, indent=2) + "\n", encoding="utf-8")


if __name__ == "__main__":
    main()
