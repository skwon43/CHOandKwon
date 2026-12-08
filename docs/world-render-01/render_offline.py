"""Render editable Cycles review cameras and local Three.js reflection panoramas."""

from argparse import ArgumentParser
import json
from pathlib import Path
import sys

import bpy
from mathutils import Vector
import numpy as np

HERE = Path(__file__).resolve().parent
sys.dont_write_bytecode = True
sys.path.insert(0, str(HERE))

from build_venue import ROOT, Glb, finish_practicals, set_up_import
from bake_house import digest, image_values
from review_scene import blender, classify, collection, create_anchors, create_camera, make_pose, move, read

ART = ROOT / "public/world/art-03"
CANONICAL_CAMERAS = HERE.parent / "world-visual-01/cameras.json"
DETAIL_CAMERAS = HERE.parent / "world-blender-01/finishing-cameras.json"
PROBES = {
    "stage": (0.0, 2.04, -9.50),
    "hall": (0.0, 1.85, 1.60),
    "lounge": (-9.50, 1.42, -0.76),
    "bar": (9.25, 1.85, 12.28),
}
DETAIL_VIEWS = ("Lounge-Cushions", "Lounge-Table", "Lounge-Seated", "Bar-Detail", "Ceiling-Fixture", "Floor-Highlights")
PROBE_EXPOSURE = -0.8


def write_json(path, data):
    path.write_text(json.dumps(data, indent=2) + "\n", encoding="utf-8")


def configure_render(scene, threads):
    scene.render.engine = "CYCLES"
    scene.cycles.device = "CPU"
    scene.cycles.use_denoising = True
    scene.cycles.max_bounces = 5
    scene.cycles.diffuse_bounces = 3
    scene.cycles.caustics_reflective = False
    scene.cycles.caustics_refractive = False
    scene.render.threads_mode = "FIXED"
    scene.render.threads = threads
    scene.render.use_persistent_data = True
    scene.render.resolution_percentage = 100
    scene.render.image_settings.file_format = "PNG"
    scene.render.image_settings.color_mode = "RGB"
    scene.render.image_settings.color_depth = "8"
    scene.view_settings.look = "None"
    scene.view_settings.gamma = 1.0


def render_png(scene, camera, path):
    scene.camera = camera
    scene.render.filepath = str(path)
    if bpy.ops.render.render(write_still=True) != {"FINISHED"}:
        raise RuntimeError(f"Cycles did not render {path.name}")


def probe_camera(name, point, group):
    data = bpy.data.cameras.new(name)
    data.type = "PANO"
    data.panorama_type = "EQUIRECTANGULAR"
    data.clip_start = 0.02
    data.clip_end = 90
    camera = bpy.data.objects.new(name, data)
    group.objects.link(camera)
    camera.location = blender(point)
    # Cycles centres the forward ray. This gives Three equirectUv +X at u=.5,
    # +Z at u=.75, and +Y at the top of the PNG.
    camera.rotation_euler = Vector((1, 0, 0)).to_track_quat("-Z", "Y").to_euler()
    return camera


def set_probe_render(scene, samples):
    scene.render.resolution_x = 256
    scene.render.resolution_y = 128
    scene.cycles.samples = samples
    scene.view_settings.view_transform = "Standard"
    scene.view_settings.exposure = PROBE_EXPOSURE


def png_samples(path):
    image = bpy.data.images.load(str(path), check_existing=False)
    image.colorspace_settings.name = "Non-Color"
    try:
        return image_values(image)[:, :, :3].copy()
    finally:
        bpy.data.images.remove(image)


def load_room(args):
    scene = set_up_import(args.model)
    scene.name = "SUBLEVEL 01 | CYCLES REVIEW"
    scene.unit_settings.system = "METRIC"
    configure_render(scene, args.threads)
    scene.world.use_nodes = True
    background = next(node for node in scene.world.node_tree.nodes if node.type == "BACKGROUND")
    background.inputs["Color"].default_value = (0.29, 0.27, 0.36, 1.0)
    background.inputs["Strength"].default_value = 0.025
    entries = finish_practicals(scene, Glb(args.model).model, read(args.plan))
    for obj in scene.objects:
        if obj.type == "LIGHT" and obj.data.type == "SPOT":
            obj.hide_render = True
        if obj.name.startswith("Marker_") or obj.get("art_blender_only") or obj.get("ar2_web_only"):
            obj.hide_render = True
    return scene, entries


def arrange_room(scene):
    groups = {name: collection(name) for name in (
        "ARCHITECTURE", "FLOOR_AND_SURFACES", "LOUNGE_FURNITURE", "BAR_FURNITURE",
        "STAGE_AND_DJ", "LIGHTING_STATIC", "LIGHTING_DYNAMIC_FIXTURES", "DECORATION",
        "COLLISION", "WALK_SURFACES", "SEAT_ANCHORS", "REVIEW_CAMERAS", "B03_FIT_REVIEW",
    )}
    for obj in tuple(scene.objects):
        if obj.type != "CAMERA" or obj.data.type != "PANO":
            move(obj, groups[classify(obj)])
    groups["COLLISION"].hide_viewport = True
    groups["SEAT_ANCHORS"].hide_viewport = True
    return groups


def add_probe_cameras():
    group = collection("LOCAL_REFLECTION_PROBES")
    return {key: probe_camera(f"Local reflection | {key}", point, group) for key, point in PROBES.items()}


def render_probes(scene, args, cameras, source_hash, practicals):
    set_probe_render(scene, args.probe_samples)
    results = {}
    for key, point in PROBES.items():
        path = args.output / f"probe-{key}.png"
        render_png(scene, cameras[key], path)
        pixels = png_samples(path)
        if pixels.shape != (128, 256, 3) or np.max(pixels) <= 0.07:
            raise ValueError(f"Invalid {key} reflection panorama")
        luma = pixels @ np.array((0.2126, 0.7152, 0.0722), dtype=np.float32)
        results[key] = {
            "file": path.name, "sha256": digest(path), "gltfPositionMetres": point,
            "meanSrgbLuma": float(luma.mean()), "p95SrgbLuma": float(np.percentile(luma, 95)),
            "nearWhitePixelShare": float((np.min(pixels, axis=2) >= 0.96).mean()),
        }
    write_json(args.output / "probes.json", {
        "modelSha256": source_hash, "staticPracticalCount": len(practicals),
        "engine": scene.render.engine, "samples": args.probe_samples, "resolution": [256, 128],
        "format": "8-bit sRGB PNG", "viewTransform": "Standard", "exposureStops": PROBE_EXPOSURE,
        "mapping": "Three.js EquirectangularReflectionMapping, +X centre, +Z right of centre, +Y north",
        "lighting": "Static authored room, practicals, and material emission",
        "probes": results,
    })


def render_views(scene, args, source_hash, practicals):
    groups = arrange_room(scene)
    cameras = read(CANONICAL_CAMERAS)["cameras"]
    canonical_ids = [record["id"] for record in cameras]
    cameras.extend(read(DETAIL_CAMERAS)["cameras"])
    requested = args.views or [*canonical_ids, *DETAIL_VIEWS]
    definitions = {record["id"]: record for record in cameras}
    unknown = sorted(set(requested).difference(definitions))
    if unknown:
        raise ValueError(f"Unknown review views: {', '.join(unknown)}")
    poses = {key: create_camera(record, groups["REVIEW_CAMERAS"]) for key, record in definitions.items()}
    seats = read(ART / "seat-anchors.json")["seats"]
    create_anchors(seats, groups["SEAT_ANCHORS"])
    seat = next(row for row in seats if row["seatId"] == "WestSofa3-01")
    objects, seat_fit = make_pose(seat)
    avatar = groups["B03_FIT_REVIEW"]
    for obj in objects:
        move(obj, avatar)

    scene.cycles.samples = args.samples
    scene.view_settings.view_transform = "AgX"
    scene.view_settings.exposure = 0.0
    scene.render.resolution_x = args.width
    scene.render.resolution_y = args.width * 9 // 16
    scene.render.filepath = "//review-frames/"
    scene.camera = poses[requested[0]]
    avatar.hide_render = requested[0] != "Lounge-Seated"
    bpy.ops.file.pack_all()
    bpy.context.preferences.filepaths.save_version = 0
    bpy.ops.wm.save_as_mainfile(filepath=str(args.output / "sublevel-01-cycles-review.blend"), compress=True)

    rendered = {}
    for key in dict.fromkeys(requested):
        avatar.hide_render = key != "Lounge-Seated"
        path = args.output / f"{key}.png"
        render_png(scene, poses[key], path)
        rendered[key] = {"file": path.name, "sha256": digest(path), "camera": definitions[key]}
    write_json(args.output / "review-scene.json", {
        "model": args.model.name, "modelSha256": source_hash, "engine": scene.render.engine,
        "samples": args.samples, "resolution": [scene.render.resolution_x, scene.render.resolution_y],
        "viewTransform": "AgX", "lighting": "Static house and stage practicals",
        "staticPracticalCount": len(practicals), "canonicalCameras": canonical_ids,
        "views": rendered, "collections": {name: len(group.objects) for name, group in groups.items()},
        "seatFit": seat_fit,
    })


def main():
    parser = ArgumentParser(description=__doc__)
    parser.add_argument("--model", type=Path, required=True)
    parser.add_argument("--plan", type=Path, default=ART / "club_plan.json")
    parser.add_argument("--output", type=Path, required=True)
    parser.add_argument("--views", nargs="+")
    parser.add_argument("--width", type=int, default=768)
    parser.add_argument("--samples", type=int, default=8)
    parser.add_argument("--probe-samples", type=int, default=12)
    parser.add_argument("--threads", type=int, default=4)
    mode = parser.add_mutually_exclusive_group()
    mode.add_argument("--probes-only", action="store_true")
    mode.add_argument("--views-only", action="store_true")
    args = parser.parse_args(sys.argv[sys.argv.index("--") + 1:])
    if args.width < 16 or min(args.samples, args.probe_samples, args.threads) < 1:
        parser.error("Rendering width must be at least 16 px, with positive sample and thread counts")
    args.model = args.model.resolve(strict=True)
    args.output = args.output.resolve()
    args.output.mkdir(parents=True, exist_ok=True)
    scene, practicals = load_room(args)
    source_hash = digest(args.model)
    probe_cameras = add_probe_cameras()
    if not args.views_only:
        render_probes(scene, args, probe_cameras, source_hash, practicals)
    if not args.probes_only:
        render_views(scene, args, source_hash, practicals)


if __name__ == "__main__":
    main()
