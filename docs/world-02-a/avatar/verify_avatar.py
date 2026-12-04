"""Verify source rig, GLB skinning and loop endpoints, then reimport the GLB."""

import argparse
from hashlib import sha256
import json
from pathlib import Path
import struct
import sys

import bpy


EXPECTED = {"Idle": 3.0, "Walk": 1.2}
EXPECTED_BONES = {"Hips", "Spine", "Spine1", "Spine2", "Neck", "Head"} | {
    side + part
    for side in ("Left", "Right")
    for part in ("Shoulder", "Arm", "ForeArm", "Hand", "UpLeg", "Leg", "Foot", "ToeBase")
}


def evaluated_bounds(mesh):
    evaluator = mesh.evaluated_get(bpy.context.evaluated_depsgraph_get())
    current = evaluator.to_mesh()
    try:
        return [tuple(vertex.co) for vertex in current.vertices]
    finally:
        evaluator.to_mesh_clear()


def source_checks():
    scene = bpy.context.scene
    rig = scene.objects["Humanoid"]
    mesh = scene.objects["Temporary human"]
    assert {bone.name for bone in rig.data.bones} == EXPECTED_BONES
    assert rig.data.bones["Hips"].parent is None
    assert mesh.parent == rig and any(mod.object == rig for mod in mesh.modifiers if mod.type == "ARMATURE")
    assert all(abs(sum(group.weight for group in vertex.groups) - 1) < 1e-5
               for vertex in mesh.data.vertices)
    heights = [vertex.co.z for vertex in mesh.data.vertices]
    assert abs(min(heights)) < 1e-6 and abs(max(heights) - 1.75) < 1e-6
    active = rig.animation_data
    gait = {}
    for name in EXPECTED:
        action = bpy.data.actions[name]
        active.action = action
        active.action_slot = action.slots[0]
        start, end = map(round, action.frame_range)
        endpoints = []
        lowest = 0.0
        greatest_motion = 0.0
        for frame in range(start, end + 1):
            scene.frame_set(frame)
            vertices = evaluated_bounds(mesh)
            if frame in {start, end}:
                endpoints.append(vertices)
            lowest = min(lowest, min(point[2] for point in vertices))
            greatest_motion = max(greatest_motion, max(
                sum((a - b) ** 2 for a, b in zip(before, after)) ** 0.5
                for before, after in zip(endpoints[0], vertices)
            ))
        assert endpoints[0] == endpoints[-1], name
        assert greatest_motion > (0.08 if name == "Walk" else 0.005), name
        assert lowest > -0.015, (name, lowest)
        gait[name] = {"start_frame": start, "end_frame": end,
                      "minimum_mesh_z_m": round(lowest, 6),
                      "largest_vertex_displacement_m": round(greatest_motion, 6)}
    return {"rest_height_m": round(max(heights) - min(heights), 6),
            "rest_origin_z": min(heights), "weighted_vertices": len(mesh.data.vertices),
            "bone_count": len(rig.data.bones), "gait": gait}


def read_glb(data):
    length, tag = struct.unpack_from("<I4s", data, 12)
    assert tag == b"JSON"
    return json.loads(data[20:20 + length]), data[28 + length:]


def accessor(doc, buf, index):
    spec = doc["accessors"][index]
    view = doc["bufferViews"][spec["bufferView"]]
    width = {"SCALAR": 1, "VEC3": 3, "VEC4": 4}[spec["type"]]
    code = {5123: "H", 5125: "I", 5126: "f"}[spec["componentType"]]
    fmt = "<" + code * width
    start = view.get("byteOffset", 0) + spec.get("byteOffset", 0)
    stride = view.get("byteStride", struct.calcsize(fmt))
    return [struct.unpack_from(fmt, buf, start + offset * stride) for offset in range(spec["count"])]


def glb_checks(path):
    data = path.read_bytes()
    doc, buf = read_glb(data)
    assert len(doc["skins"]) == 1
    names = {doc["nodes"][index]["name"] for index in doc["skins"][0]["joints"]}
    assert names == EXPECTED_BONES
    primitives = [primitive for mesh in doc["meshes"] for primitive in mesh["primitives"]]
    positions = [doc["accessors"][primitive["attributes"]["POSITION"]] for primitive in primitives]
    assert abs(min(entry["min"][1] for entry in positions)) < 1e-6
    assert abs(max(entry["max"][1] for entry in positions) - 1.75) < 1e-6
    for primitive in primitives:
        attributes = primitive["attributes"]
        assert "JOINTS_0" in attributes and "WEIGHTS_0" in attributes
        assert all(abs(sum(row) - 1) < 1e-5 for row in accessor(doc, buf, attributes["WEIGHTS_0"]))
    clips = {}
    for animation in doc["animations"]:
        duration = 0.0
        for channel in animation["channels"]:
            sampler = animation["samplers"][channel["sampler"]]
            times = accessor(doc, buf, sampler["input"])
            values = accessor(doc, buf, sampler["output"])
            if channel["target"]["path"] == "rotation":
                difference = min(max(abs(a - sign * b) for a, b in zip(values[0], values[-1]))
                                 for sign in (1, -1))
            else:
                difference = max(abs(a - b) for a, b in zip(values[0], values[-1]))
            assert difference < 1e-5, animation["name"]
            assert abs(times[0][0]) < 1e-6, animation["name"]
            duration = max(times[-1][0], duration)
            if (doc["nodes"][channel["target"]["node"]]["name"] == "Hips"
                    and channel["target"]["path"] == "translation"):
                assert max(row[2] for row in values) - min(row[2] for row in values) < 1e-6
        clips[animation["name"]] = round(duration, 5)
    assert clips == EXPECTED, clips
    return {"bytes": len(data), "sha256": sha256(data).hexdigest(), "skin_count": len(doc["skins"]),
            "primitive_count": len(primitives), "triangle_count": sum(
                doc["accessors"][primitive["indices"]]["count"] // 3 for primitive in primitives),
            "bone_count": len(names), "clip_durations_s": clips,
            "zero_based_seamless_in_place_clips": True,
            "forward_axis": "-Z", "up_axis": "+Y"}


def reimport(path):
    bpy.ops.wm.read_factory_settings(use_empty=True)
    assert bpy.ops.import_scene.gltf(filepath=str(path)) == {"FINISHED"}
    rig = next(obj for obj in bpy.context.scene.objects if obj.type == "ARMATURE")
    skin = next(obj for obj in bpy.context.scene.objects if obj.type == "MESH")
    assert sum(mod.type == "ARMATURE" and mod.object == rig for mod in skin.modifiers) == 1
    assert {bone.name for bone in rig.data.bones} == EXPECTED_BONES
    assert {action.name for action in bpy.data.actions} == set(EXPECTED)
    return {"bones": len(rig.data.bones), "actions": sorted(action.name for action in bpy.data.actions)}


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("glb", type=Path)
    parser.add_argument("output", type=Path)
    args = parser.parse_args(sys.argv[sys.argv.index("--") + 1:])
    assert bpy.app.background, "Use an isolated Blender --background process"
    source = Path(bpy.data.filepath)
    result = {
        "blender_version": bpy.app.version_string,
        "source_blend": {"bytes": source.stat().st_size,
                         "sha256": sha256(source.read_bytes()).hexdigest(), **source_checks()},
        "glb": glb_checks(args.glb),
        "reimport": reimport(args.glb),
    }
    args.output.write_text(json.dumps(result, ensure_ascii=False, indent=2) + "\n", encoding="utf-8")
    print("AVATAR_VERIFIED", json.dumps(result), flush=True)


if __name__ == "__main__":
    main()
