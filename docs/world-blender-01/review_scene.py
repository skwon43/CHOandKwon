"""Prepare an editable Cycles review of the exact Blender 01 pilot GLB."""

import argparse
from hashlib import sha256
import json
from math import radians, tan
from pathlib import Path
import sys

import bpy
from mathutils import Vector

HERE = Path(__file__).resolve().parent
ROOT = HERE.parents[1]
WORLD = ROOT / "public/world"
ART = WORLD / "art-03"
sys.dont_write_bytecode = True
sys.path[:0] = [str(HERE), str(HERE.parent / "world-art-03")]

from render_review import blender, make_pose
from lighting import configure_lighting, set_lighting_level


def read(path):
    return json.loads(path.read_text(encoding="utf-8"))


def collection(name):
    group = bpy.data.collections.new(name)
    bpy.context.scene.collection.children.link(group)
    return group


def move(obj, group):
    group.objects.link(obj)
    for parent in tuple(obj.users_collection):
        if parent != group:
            parent.objects.unlink(obj)


def classify(obj):
    name = obj.name
    if obj.type == "CAMERA":
        return "REVIEW_CAMERAS"
    if obj.type == "LIGHT":
        return "LIGHTING_STATIC"
    if name.startswith("Collider_"):
        return "COLLISION"
    if name.startswith("Walk_"):
        return "WALK_SURFACES"
    if name.startswith(("Marker_", "Plant_")) or any(word in name for word in ("Plant", "Planter", "Decor")):
        return "DECORATION"
    if any(word in name for word in ("Moving Head", "MovingHead", "Fixture", "StageBeam")):
        return "LIGHTING_DYNAMIC_FIXTURES"
    if name.startswith(("AR2 Bar", "Visual | Counter", "Visual | Three brass")):
        return "BAR_FURNITURE"
    if any(word in name for word in ("Sofa", "Table", "Lounge", "LoungePilot")):
        return "LOUNGE_FURNITURE"
    if any(word in name for word in ("Stage", "DJ", "LED", "Line Array", "Speaker")):
        return "STAGE_AND_DJ"
    if any(word in name for word in ("Floor", "ground", "Nosing")):
        return "FLOOR_AND_SURFACES"
    return "ARCHITECTURE"


def create_camera(definition, group):
    label = definition["id"] + " | " + definition["view"]
    data = bpy.data.cameras.new(label)
    data.sensor_fit = "VERTICAL"
    data.lens = data.sensor_height / (2 * tan(radians(definition["fov"]) / 2))
    data.clip_start = 0.07
    data.clip_end = 90
    obj = bpy.data.objects.new(label, data)
    group.objects.link(obj)
    obj.location = blender(definition["position"])
    forward = blender(definition["target"]) - obj.location
    obj.rotation_euler = forward.to_track_quat("-Z", "Y").to_euler()
    obj["reviewId"] = definition["id"]
    obj["verticalFovDegrees"] = definition["fov"]
    return obj


def create_anchors(seats, group):
    for seat in seats:
        for key, scale in (("position", 0.10), ("approachPosition", 0.06), ("exitPosition", 0.05)):
            obj = bpy.data.objects.new(f"{seat['seatId']} | {key}", None)
            obj.empty_display_type = "ARROWS" if key == "position" else "CIRCLE"
            obj.empty_display_size = scale
            obj.location = blender(seat[key])
            obj.rotation_euler.z = seat["rotation"]
            obj["seatId"] = seat["seatId"]
            obj["collisionId"] = seat["collisionId"]
            group.objects.link(obj)


def set_ceiling_albedo(scene, gain):
    if not 0 < gain <= 1:
        raise ValueError("Ceiling albedo must be between zero and one")
    if gain == 1:
        return
    materials = {}
    for name in ("Ceiling_Slab", "Ceiling_Service_ribs"):
        obj = scene.objects[name]
        for slot in obj.material_slots:
            original = slot.material
            if original not in materials:
                material = original.copy()
                tree = material.node_tree
                base = next(node for node in tree.nodes if node.type == "BSDF_PRINCIPLED").inputs["Base Color"]
                tint = tree.nodes.new("ShaderNodeMixRGB")
                tint.label = "Ceiling finish · neutral linear albedo"
                tint.blend_type = "MULTIPLY"
                tint.inputs[0].default_value = 1.0
                tint.inputs[2].default_value = (gain, gain, gain, 1)
                if base.is_linked:
                    tree.links.new(base.links[0].from_socket, tint.inputs[1])
                else:
                    tint.inputs[1].default_value = base.default_value
                tree.links.new(tint.outputs["Color"], base)
                materials[original] = material
            slot.material = materials[original]


def render(args):
    args.model = args.model.resolve(strict=True)
    args.output = args.output.resolve()
    bpy.ops.wm.read_factory_settings(use_empty=True)
    result = bpy.ops.import_scene.gltf(filepath=str(args.model))
    if result != {"FINISHED"}:
        raise RuntimeError("Unable to load the pilot GLB")
    scene = bpy.context.scene
    scene.name = "SUBLEVEL 01 | WEST LOUNGE PILOT"
    scene.unit_settings.system = "METRIC"
    scene.render.engine = "CYCLES"
    scene.cycles.samples = args.samples
    scene.cycles.use_denoising = True
    scene.cycles.max_bounces = 5
    scene.cycles.diffuse_bounces = 3
    scene.render.threads_mode = "FIXED"
    scene.render.threads = args.threads
    scene.render.resolution_x = args.width
    scene.render.resolution_y = args.width * 9 // 16
    scene.render.resolution_percentage = 100
    scene.render.image_settings.file_format = "PNG"
    scene.view_settings.view_transform = "AgX"
    scene.view_settings.exposure = 0.0
    set_ceiling_albedo(scene, args.ceiling_albedo)

    rig = configure_lighting(scene, args.model, ART / "club_plan.json", pilot=args.pilot)
    set_lighting_level(rig, args.environment, amber=args.amber, stage=args.stage)
    groups = {name: collection(name) for name in (
        "ARCHITECTURE", "FLOOR_AND_SURFACES", "LOUNGE_FURNITURE", "BAR_FURNITURE",
        "STAGE_AND_DJ", "LIGHTING_STATIC", "LIGHTING_DYNAMIC_FIXTURES", "DECORATION",
        "COLLISION", "WALK_SURFACES", "SEAT_ANCHORS", "REVIEW_CAMERAS", "B03_FIT_REVIEW",
    )}
    for obj in tuple(scene.objects):
        key = classify(obj)
        move(obj, groups[key])
        if key == "COLLISION" or obj.name.startswith("Marker_") or obj.get("art_static_bounce"):
            obj.hide_render = True

    master = read(HERE.parent / "world-visual-01/cameras.json")["cameras"]
    close = read(args.camera_pack)["cameras"]
    if "Lounge-Seated-POV" in args.views and not any(item["id"] == "Lounge-Seated-POV" for item in close):
        seated_camera = next(item for item in master if item["id"] == "REF-06")
        close.append({**seated_camera, "id": "Lounge-Seated-POV", "view": "WestSofa3-01 seated eye level"})
    cameras = {item["id"]: create_camera(item, groups["REVIEW_CAMERAS"]) for item in master + close}
    seats = read(ART / "seat-anchors.json")["seats"]
    create_anchors(seats, groups["SEAT_ANCHORS"])
    groups["SEAT_ANCHORS"].hide_viewport = True
    groups["COLLISION"].hide_viewport = True
    objects, seat_fit = make_pose(next(seat for seat in seats if seat["seatId"] == "WestSofa3-01"))
    for obj in objects:
        move(obj, groups["B03_FIT_REVIEW"])

    args.output.mkdir(parents=True, exist_ok=True)
    scene.camera = cameras["Lounge-Seated"]
    if args.save:
        bpy.ops.file.pack_all()
        bpy.context.preferences.filepaths.save_version = 0
        bpy.ops.wm.save_as_mainfile(filepath=str(args.output / "sublevel-01-lounge-pilot.blend"), compress=True)
    rendered = []
    for item in args.views:
        groups["B03_FIT_REVIEW"].hide_render = item not in ("Lounge-Seated",)
        scene.camera = cameras[item]
        path = args.output / (item + ".png")
        if not (args.reuse_existing and path.is_file()):
            scene.render.filepath = str(path)
            bpy.ops.render.render(write_still=True)
        rendered.append(item)
    (args.output / "review-scene.json").write_text(json.dumps({
        "collections": {name: len(group.objects) for name, group in groups.items()},
        "model": args.model.name, "views": rendered, "masterCameras": [item["id"] for item in master],
        "modelSha256": sha256(args.model.read_bytes()).hexdigest(),
        "environment": args.environment, "amber": args.amber, "stage": args.stage,
        "ceilingAlbedo": args.ceiling_albedo,
        "engine": scene.render.engine, "viewTransform": scene.view_settings.view_transform,
        "samples": args.samples, "resolution": [scene.render.resolution_x, scene.render.resolution_y],
        "seatFit": seat_fit,
    }, indent=2) + "\n", encoding="utf-8")


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--model", type=Path, required=True)
    parser.add_argument("--output", type=Path, required=True)
    parser.add_argument("--camera-pack", type=Path, default=HERE / "pilot-cameras.json")
    parser.add_argument("--samples", type=int, default=16)
    parser.add_argument("--width", type=int, default=1536)
    parser.add_argument("--threads", type=int, default=8)
    parser.add_argument("--environment", type=float, default=0.65)
    parser.add_argument("--amber", type=float, default=1.0)
    parser.add_argument("--stage", type=float, default=1.0)
    parser.add_argument("--ceiling-albedo", type=float, default=1.0)
    parser.add_argument("--pilot", action="store_true")
    parser.add_argument("--save", action="store_true")
    parser.add_argument("--reuse-existing", action="store_true", help="Keep already rendered frames from this exact setup.")
    parser.add_argument("--views", nargs="*", default=[])
    render(parser.parse_args(sys.argv[sys.argv.index("--") + 1:]))
