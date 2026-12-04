"""Generate a 1.75 m skinned human with two in-place animation loops."""

import argparse
from hashlib import sha256
import json
from math import atan2, cos, hypot, pi, sin, sqrt
from pathlib import Path
import struct
import sys

import bpy
from mathutils import Quaternion, Vector


HEIGHT = 1.75
FPS = 30
SCENE_NAME = "WORLD-02-A Temporary Human"
SIDES = {"Left": -1, "Right": 1}
PALETTE = {
    "Muted teal jacket": (65, 105, 103),
    "Teal cuffs and trim": (41, 68, 71),
    "Muted teal upper panel": (81, 122, 117),
    "Slate trousers": (50, 53, 60),
    "Charcoal shoes": (37, 41, 44),
    "Rubber midsoles": (86, 90, 88),
    "Skin": (161, 111, 88),
    "Dark hair": (49, 36, 33),
    "Eyes": (50, 39, 36),
}


def linear(component):
    srgb = component / 255
    return srgb / 12.92 if srgb <= 0.04045 else ((srgb + 0.055) / 1.055) ** 2.4


def material(name, rgb):
    handle = bpy.data.materials.new(name)
    color = (*map(linear, rgb), 1)
    handle.diffuse_color = color
    handle.use_nodes = True
    surface = next(node for node in handle.node_tree.nodes if node.type == "BSDF_PRINCIPLED")
    surface.inputs["Base Color"].default_value = color
    surface.inputs["Roughness"].default_value = 0.82
    return handle


class MeshDraft:
    """Collect shaped polygon rings and their explicit joint weights."""

    def __init__(self):
        self.vertices = []
        self.weights = []
        self.surfaces = []

    def rings(self, sections, mats, *, sides=12, smooth=True, assign_weights=None):
        first = len(self.vertices)
        for z, cx, cy, rx, ry, joints in sections:
            for index in range(sides):
                angle = 2 * pi * index / sides
                vertex = (cx + rx * cos(angle), cy + ry * sin(angle), z)
                self.vertices.append(vertex)
                self.weights.append(assign_weights(vertex) if assign_weights is not None else joints)
        end = first + len(sections) * sides
        names = [mats] * (len(sections) - 1) if isinstance(mats, str) else mats
        self.surfaces.append((tuple(reversed(range(first, first + sides))), names[0], False))
        for section, mat in enumerate(names):
            base = first + section * sides
            for index in range(sides):
                following = (index + 1) % sides
                face = (base + index, base + following, base + following + sides, base + index + sides)
                self.surfaces.append((face, mat, smooth))
        self.surfaces.append((tuple(range(end - sides, end)), names[-1], False))

    def shape(self, sections, bone, mat, *, sides=12):
        self.rings([(*section, [(bone, 1)]) for section in sections], mat, sides=sides)

    def finish(self, rig, materials, scene):
        mesh = bpy.data.meshes.new("Human skinned surface")
        mesh.from_pydata(self.vertices, [], [surface[0] for surface in self.surfaces])
        mesh.update()
        indices = {}
        for face, (_, name, smooth) in zip(mesh.polygons, self.surfaces):
            if name not in indices:
                indices[name] = len(mesh.materials)
                mesh.materials.append(materials[name])
            face.material_index = indices[name]
            face.use_smooth = smooth
        obj = bpy.data.objects.new("Temporary human", mesh)
        scene.collection.objects.link(obj)
        obj.parent = rig
        groups = {bone.name: obj.vertex_groups.new(name=bone.name) for bone in rig.data.bones}
        for index, pairs in enumerate(self.weights):
            for name, strength in pairs:
                if strength > 0:
                    groups[name].add([index], strength, "REPLACE")
        deformer = obj.modifiers.new("Humanoid skin", "ARMATURE")
        deformer.object = rig
        obj["height_m"] = HEIGHT
        obj["forward_axis"] = "+Y Blender / -Z glTF"
        return obj


def build_rig(scene):
    data = bpy.data.armatures.new("Humanoid skeleton")
    rig = bpy.data.objects.new("Humanoid", data)
    scene.collection.objects.link(rig)
    bpy.context.view_layer.objects.active = rig
    rig.select_set(True)
    bpy.ops.object.mode_set(mode="EDIT")

    def joint(name, start, end, parent=None):
        bone = data.edit_bones.new(name)
        bone.head, bone.tail = start, end
        if parent:
            bone.parent = data.edit_bones[parent]
            bone.use_connect = (bone.head - bone.parent.tail).length < 1e-5
        return bone

    joint("Hips", (0, 0, 0.92), (0, 0, 1.02))
    joint("Spine", (0, 0, 1.02), (0, 0, 1.16), "Hips")
    joint("Spine1", (0, 0, 1.16), (0, 0, 1.29), "Spine")
    joint("Spine2", (0, 0, 1.29), (0, 0, 1.42), "Spine1")
    joint("Neck", (0, 0, 1.42), (0, 0, 1.52), "Spine2")
    joint("Head", (0, 0, 1.52), (0, 0, HEIGHT), "Neck")
    for side, sign in SIDES.items():
        shoulder = (sign * 0.179, 0, 1.40)
        elbow = (sign * 0.239, 0.018, 1.16)
        wrist = (sign * 0.283, 0.011, 0.943)
        hip = (sign * 0.105, 0.004, 0.92)
        knee = (sign * 0.105, 0.017, 0.51)
        ankle = (sign * 0.105, -0.014, 0.10)
        toe = (sign * 0.105, 0.119, 0.040)
        joint(side + "Shoulder", (sign * 0.050, 0, 1.39), shoulder, "Spine2")
        joint(side + "Arm", shoulder, elbow, side + "Shoulder")
        joint(side + "ForeArm", elbow, wrist, side + "Arm")
        joint(side + "Hand", wrist, (sign * 0.298, 0.022, 0.825), side + "ForeArm")
        joint(side + "UpLeg", hip, knee, "Hips")
        joint(side + "Leg", knee, ankle, side + "UpLeg")
        joint(side + "Foot", ankle, toe, side + "Leg")
        joint(side + "ToeBase", toe, (sign * 0.105, 0.177, 0.030), side + "Foot")
    bpy.ops.object.mode_set(mode="OBJECT")
    rig.show_in_front = True
    rig["semantic_rig"] = "Humanoid with Mixamo-style joint names"
    rig["height_m"] = HEIGHT
    return rig


def clothing(mesh):
    mesh.rings([
        (0.923, 0, 0, 0.152, 0.104, [("Hips", 0.70), ("Spine", 0.30)]),
        (0.963, 0, 0, 0.154, 0.109, [("Hips", 0.67), ("Spine", 0.33)]),
        (1.033, 0, 0, 0.144, 0.099, [("Hips", 0.30), ("Spine", 0.70)]),
        (1.139, 0, 0, 0.142, 0.102, [("Spine", 0.54), ("Spine1", 0.46)]),
        (1.246, 0, 0.003, 0.161, 0.114, [("Spine1", 0.62), ("Spine2", 0.38)]),
        (1.337, 0, 0.002, 0.178, 0.110, [("Spine1", 0.19), ("Spine2", 0.81)]),
        (1.410, 0, 0, 0.172, 0.092, [("Spine2", 1)]),
        (1.446, 0, 0, 0.064, 0.064, [("Spine2", 0.85), ("Neck", 0.15)]),
        (1.462, 0, 0, 0.052, 0.050, [("Spine2", 0.67), ("Neck", 0.33)]),
    ], ["Teal cuffs and trim"] + ["Muted teal jacket"] * 4 + ["Muted teal upper panel"] * 2
       + ["Teal cuffs and trim"], sides=16)

    mesh.rings([
        (0.815, 0, -0.006, 0.139, 0.082, [("Hips", 1)]),
        (0.881, 0, -0.007, 0.157, 0.098, [("Hips", 1)]),
        (0.950, 0, -0.005, 0.153, 0.098, [("Hips", 1)]),
        (0.982, 0, -0.004, 0.145, 0.090, [("Hips", 1)]),
    ], "Slate trousers", sides=14)

    for side, sign in SIDES.items():
        upper, fore, hand = (side + name for name in ("Arm", "ForeArm", "Hand"))
        mesh.rings([
            (0.938, sign * 0.283, 0.011, 0.030, 0.033, [(fore, 0.81), (hand, 0.19)]),
            (0.977, sign * 0.277, 0.010, 0.032, 0.035, [(fore, 1)]),
            (1.057, sign * 0.261, 0.011, 0.042, 0.046, [(fore, 1)]),
            (1.127, sign * 0.246, 0.018, 0.046, 0.049, [(upper, 0.28), (fore, 0.72)]),
            (1.177, sign * 0.235, 0.018, 0.048, 0.051, [(upper, 0.60), (fore, 0.40)]),
            (1.285, sign * 0.207, 0.009, 0.056, 0.059, [(upper, 1)]),
            (1.365, sign * 0.184, 0.002, 0.064, 0.066, [(upper, 0.90), (side + "Shoulder", 0.10)]),
            (1.413, sign * 0.170, 0.003, 0.043, 0.051, [(upper, 0.51), (side + "Shoulder", 0.49)]),
            (1.431, sign * 0.165, 0.003, 0.022, 0.029, [(side + "Shoulder", 0.65), ("Spine2", 0.35)]),
        ], ["Teal cuffs and trim"] + ["Muted teal jacket"] * 5 + ["Muted teal upper panel"] * 2)
        mesh.shape([
            (0.839, sign * 0.294, 0.031, 0.016, 0.020),
            (0.856, sign * 0.296, 0.027, 0.018, 0.026),
            (0.901, sign * 0.293, 0.021, 0.027, 0.034),
            (0.938, sign * 0.283, 0.012, 0.022, 0.025),
            (0.955, sign * 0.283, 0.010, 0.019, 0.021),
        ], hand, "Skin", sides=10)
        mesh.shape([
            (0.865, sign * 0.269, 0.043, 0.009, 0.009),
            (0.906, sign * 0.268, 0.036, 0.010, 0.012),
        ], hand, "Skin", sides=8)

        thigh, shin, shoe = (side + name for name in ("UpLeg", "Leg", "Foot"))
        mesh.rings([
            (0.090, sign * 0.105, -0.018, 0.047, 0.047, [(shin, 0.79), (shoe, 0.21)]),
            (0.154, sign * 0.105, -0.017, 0.047, 0.048, [(shin, 1)]),
            (0.304, sign * 0.105, -0.009, 0.052, 0.057, [(shin, 1)]),
            (0.437, sign * 0.105, 0.011, 0.058, 0.060, [(shin, 0.85), (thigh, 0.15)]),
            (0.501, sign * 0.105, 0.016, 0.055, 0.063, [(shin, 0.53), (thigh, 0.47)]),
            (0.559, sign * 0.105, 0.012, 0.062, 0.067, [(thigh, 0.84), (shin, 0.16)]),
            (0.692, sign * 0.104, 0.001, 0.076, 0.075, [(thigh, 1)]),
            (0.826, sign * 0.094, -0.005, 0.084, 0.083, [(thigh, 0.76), ("Hips", 0.24)]),
            (0.909, sign * 0.086, -0.009, 0.077, 0.078, [(thigh, 0.48), ("Hips", 0.52)]),
        ], "Slate trousers", sides=14)

        def foot_weights(vertex):
            toe = max(0, min(1, (vertex[1] - 0.087) / 0.057))
            return [(shoe, 1 - toe), (side + "ToeBase", toe)]

        mesh.rings([
            (0.000, sign * 0.105, 0.050, 0.047, 0.113, []),
            (0.015, sign * 0.105, 0.051, 0.053, 0.121, []),
            (0.028, sign * 0.105, 0.051, 0.053, 0.120, []),
            (0.048, sign * 0.105, 0.050, 0.050, 0.115, []),
            (0.064, sign * 0.105, 0.035, 0.049, 0.096, []),
            (0.094, sign * 0.105, -0.012, 0.043, 0.056, []),
            (0.110, sign * 0.105, -0.016, 0.041, 0.048, []),
        ], ["Charcoal shoes", "Rubber midsoles"] + ["Charcoal shoes"] * 4,
            sides=14, assign_weights=foot_weights)


def face(mesh):
    mesh.rings([
        (1.433, 0, 0, 0.047, 0.043, [("Spine2", 0.80), ("Neck", 0.20)]),
        (1.479, 0, 0, 0.042, 0.040, [("Neck", 1)]),
        (1.532, 0, 0.003, 0.048, 0.046, [("Neck", 0.48), ("Head", 0.52)]),
    ], "Skin", sides=14)
    mesh.shape([
        (1.495, 0, 0.019, 0.027, 0.034),
        (1.515, 0, 0.017, 0.049, 0.055),
        (1.546, 0, 0.010, 0.065, 0.063),
        (1.583, 0, 0.005, 0.077, 0.074),
        (1.623, 0, 0.001, 0.080, 0.073),
        (1.665, 0, -0.004, 0.078, 0.072),
        (1.704, 0, -0.010, 0.060, 0.058),
        (1.728, 0, -0.009, 0.031, 0.032),
    ], "Head", "Skin", sides=18)
    mesh.shape([
        (1.623, 0, -0.022, 0.076, 0.060),
        (1.653, 0, -0.012, 0.082, 0.076),
        (1.688, 0, -0.009, 0.081, 0.077),
        (1.723, 0, -0.009, 0.066, 0.066),
        (1.743, 0, -0.006, 0.043, 0.048),
        (HEIGHT, 0, -0.005, 0.018, 0.023),
    ], "Head", "Dark hair", sides=16)
    for side in (-1, 1):
        mesh.shape([
            (1.576, side * 0.076, -0.012, 0.007, 0.010),
            (1.596, side * 0.083, -0.010, 0.011, 0.015),
            (1.621, side * 0.082, -0.012, 0.009, 0.012),
        ], "Head", "Skin", sides=8)
        mesh.shape([
            (1.612, side * 0.032, 0.065, 0.009, 0.002),
            (1.618, side * 0.032, 0.065, 0.010, 0.004),
            (1.622, side * 0.032, 0.064, 0.009, 0.003),
        ], "Head", "Eyes", sides=8)
    mesh.shape([
        (1.574, 0, 0.072, 0.015, 0.007),
        (1.591, 0, 0.081, 0.016, 0.013),
        (1.618, 0, 0.074, 0.010, 0.007),
    ], "Head", "Skin", sides=10)


def absolute_swing(bone, axis, angle):
    space = bone.bone.matrix_local.to_quaternion()
    bone.rotation_quaternion = space.inverted() @ Quaternion(axis, angle) @ space


def hips_offset(rig, side, up):
    root = rig.pose.bones["Hips"]
    root.location = root.bone.matrix_local.to_quaternion().inverted() @ Vector((side, 0, up))


def planar_joint(angle):
    return (cos(angle), sin(angle))


def walk_angles(phase, hip_offset):
    """Solve two sagittal leg joints so planted soles stay at floor level."""
    hip_y, hip_z = 0.004, 0.92 + hip_offset
    bend_y, bend_z = 0.017, 0.51
    ankle_y, ankle_z = -0.014, 0.10
    first = (bend_y - hip_y, bend_z - 0.92)
    second = (ankle_y - bend_y, ankle_z - bend_z)
    upper, lower = hypot(*first), hypot(*second)
    stance = 0.58
    stride = 0.26
    travel = phase / stance
    lift = 0.0
    pitch = 0.0
    if phase > stance:
        flight = (phase - stance) / (1 - stance)
        blend = (1 - cos(pi * flight)) / 2
        travel = 1 - blend
        lift = 0.13 * sin(pi * flight) ** 2
        pitch = -0.11 * sin(pi * flight) ** 2 * cos(pi * flight)
    dy = ankle_y + stride * (1 - 2 * travel) - hip_y
    dz = ankle_z + lift - hip_z
    distance = min(hypot(dy, dz), upper + lower - 0.0004)
    uy, uz = planar_joint(atan2(dz, dy))
    reach = (upper ** 2 - lower ** 2 + distance ** 2) / (2 * distance)
    rise = sqrt(max(0, upper ** 2 - reach ** 2))
    knee_y = reach * uy - rise * uz
    knee_z = reach * uz + rise * uy
    angle_first = atan2(knee_z, knee_y) - atan2(first[1], first[0])
    angle_second = atan2(distance * uz - knee_z, distance * uy - knee_y) - atan2(second[1], second[0])
    return angle_first, angle_second - angle_first, pitch - angle_second


def add_animation(rig, name, frame_count):
    action = bpy.data.actions.new(name)
    action.use_fake_user = True
    animation = rig.animation_data_create()
    animation.action = action

    axis_x, axis_y, axis_z = (1, 0, 0), (0, 1, 0), (0, 0, 1)
    pose = rig.pose.bones
    for index in range(frame_count + 1):
        frame = 1 + index
        phase = 0.0 if index == frame_count else index / frame_count
        t = 2 * pi * phase
        for bone in pose:
            bone.rotation_mode = "QUATERNION"
            bone.rotation_quaternion = (1, 0, 0, 0)

        if name == "Walk":
            up = -0.041 + 0.013 * (1 - cos(2 * t))
            hips_offset(rig, 0.012 * sin(t), up)
            absolute_swing(pose["Spine"], axis_z, 0.052 * cos(t))
            absolute_swing(pose["Spine1"], axis_x, -0.032 - 0.017 * sin(2 * t))
            absolute_swing(pose["Head"], axis_x, 0.014 * sin(2 * t))
            for side, sign in SIDES.items():
                leg_phase = (phase + (0.5 if sign > 0 else 0.0)) % 1
                upper, lower, foot = walk_angles(leg_phase, up)
                for part, angle in (("UpLeg", upper), ("Leg", lower), ("Foot", foot)):
                    absolute_swing(pose[side + part], axis_x, angle)
                arm = -sign * 0.29 * cos(t + 0.34)
                absolute_swing(pose[side + "Arm"], axis_x, arm)
                absolute_swing(pose[side + "ForeArm"], axis_x, 0.118 + max(0, arm) * 0.32)
        else:
            hips_offset(rig, 0, 0)
            absolute_swing(pose["Spine"], axis_y, 0.010 * sin(t))
            absolute_swing(pose["Spine2"], axis_x, 0.020 * sin(t))
            absolute_swing(pose["Head"], axis_z, 0.028 * sin(t))
            for side, sign in SIDES.items():
                absolute_swing(pose[side + "Arm"], axis_x, sign * 0.025 * sin(t))
                absolute_swing(pose[side + "ForeArm"], axis_x, 0.095 + sign * 0.02 * sin(t))

        pose["Hips"].keyframe_insert(data_path="location", frame=frame, group="Hips")
        for bone in pose:
            bone.keyframe_insert(data_path="rotation_quaternion", frame=frame, group=bone.name)

    slot = animation.action_slot
    channel_bag = action.layers[0].strips[0].channelbag(slot)
    for curve in channel_bag.fcurves:
        for point in curve.keyframe_points:
            point.interpolation = "LINEAR"
    animation.action = None
    track = animation.nla_tracks.new()
    track.name = name
    strip = track.strips.new(name, 1, action)
    strip.action_slot = slot
    track.mute = True
    return action, slot


def build_avatar(scene):
    """Build inside the provided active scene of an isolated Blender process."""
    scene.unit_settings.system = "METRIC"
    scene.unit_settings.scale_length = 1.0
    scene.render.fps = FPS
    scene.frame_start, scene.frame_end = 1, 91
    materials = {name: material(name, rgb) for name, rgb in PALETTE.items()}
    rig = build_rig(scene)
    mesh = MeshDraft()
    clothing(mesh)
    face(mesh)
    skin = mesh.finish(rig, materials, scene)
    idle, slot = add_animation(rig, "Idle", 90)
    add_animation(rig, "Walk", 36)
    rig.animation_data.action = idle
    rig.animation_data.action_slot = slot
    scene.frame_set(1)
    return rig, skin


def parse_glb(path):
    data = path.read_bytes()
    size, kind = struct.unpack_from("<I4s", data, 12)
    if kind != b"JSON":
        raise RuntimeError("Missing GLB JSON")
    return json.loads(data[20:20 + size])


def configure_viewport():
    direction = Vector((-2.2, -4.5, -0.44))
    for screen in bpy.data.screens:
        for area in screen.areas:
            if area.type != "VIEW_3D":
                continue
            space = area.spaces.active
            space.overlay.show_overlays = False
            space.shading.color_type = "MATERIAL"
            space.shading.show_cavity = True
            region = space.region_3d
            region.view_location = (0, 0, 0.88)
            region.view_distance = 3.0
            region.view_rotation = direction.to_track_quat("-Z", "Y")


def export(output, scene, rig, skin):
    scene.render.image_settings.file_format = "PNG"
    bpy.context.preferences.filepaths.save_version = 0
    blend = output / "avatar.blend"
    glb = output / "avatar.glb"
    result = bpy.ops.wm.save_as_mainfile(filepath=str(blend), compress=True)
    if result != {"FINISHED"} or not blend.is_file():
        raise RuntimeError(f"Blender save failed: {result}")
    result = bpy.ops.export_scene.gltf(
        filepath=str(glb), export_format="GLB", use_active_scene=True,
        export_cameras=False, export_lights=False, export_animations=True,
        export_animation_mode="ACTIONS", export_force_sampling=True, export_extras=True,
        export_anim_slide_to_zero=True,
    )
    if result != {"FINISHED"} or not glb.is_file():
        raise RuntimeError(f"GLB export failed: {result}")
    doc = parse_glb(glb)
    animations = sorted(animation["name"] for animation in doc.get("animations", []))
    if animations != ["Idle", "Walk"] or len(doc.get("skins", [])) != 1:
        raise RuntimeError(f"GLB missing skin or animations: {animations}")
    joints = doc["skins"][0]["joints"]
    if len(joints) != len(rig.data.bones):
        raise RuntimeError(f"GLB has {len(joints)} exported joints for {len(rig.data.bones)} bones")
    heights = [vertex.co.z for vertex in skin.data.vertices]
    if abs(min(heights)) > 1e-6 or abs(max(heights) - HEIGHT) > 1e-6:
        raise RuntimeError("Avatar foot origin or rest height invalid")
    print("AVATAR_BUILT", json.dumps({
        "height_m": round(max(heights) - min(heights), 6),
        "origin_z": min(heights), "bones": len(rig.data.bones),
        "vertices": len(skin.data.vertices), "animations": animations,
        "glb_bytes": glb.stat().st_size, "glb_sha256": sha256(glb.read_bytes()).hexdigest(),
    }), flush=True)


def render_preview(scene, target):
    camera_data = bpy.data.cameras.new("Preview camera")
    camera = bpy.data.objects.new("Preview camera", camera_data)
    scene.collection.objects.link(camera)
    camera.location = (2.3, 4.4, 1.72)
    camera.rotation_euler = (Vector((0, 0, 0.88)) - camera.location).to_track_quat("-Z", "Y").to_euler()
    camera_data.type = "ORTHO"
    camera_data.ortho_scale = 2.10
    scene.camera = camera
    scene.render.engine = "BLENDER_WORKBENCH"
    scene.render.resolution_x, scene.render.resolution_y = (660, 860)
    scene.render.resolution_percentage = 100
    scene.render.filepath = str(target)
    if scene.world is None:
        scene.world = bpy.data.worlds.new("Preview backdrop")
    scene.world.color = (0.028, 0.037, 0.048)
    shading = scene.display.shading
    shading.light = "STUDIO"
    shading.color_type = "MATERIAL"
    shading.background_type = "WORLD"
    shading.show_cavity = True
    shading.cavity_type = "BOTH"
    scene.view_settings.view_transform = "Standard"
    result = bpy.ops.render.render(write_still=True, scene=scene.name)
    if result != {"FINISHED"} or not target.is_file():
        raise RuntimeError(f"Avatar preview render failed: {result}")


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--output", type=Path, default=Path(__file__).resolve().parent)
    parser.add_argument("--preview", action="store_true")
    args = parser.parse_args(sys.argv[sys.argv.index("--") + 1:] if "--" in sys.argv else [])
    if not bpy.app.background:
        raise RuntimeError("Run in an independent background Blender process")
    output = args.output.resolve()
    output.mkdir(parents=True, exist_ok=True)
    bpy.ops.wm.read_factory_settings(use_empty=True)
    scene = bpy.context.scene
    scene.name = SCENE_NAME
    rig, skin = build_avatar(scene)
    configure_viewport()
    export(output, scene, rig, skin)
    if args.preview:
        render_preview(scene, output / "avatar_preview.png")


if __name__ == "__main__":
    main()
