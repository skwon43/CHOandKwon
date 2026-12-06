"""Build a matched Cycles lighting rig and render the four Gate C environment levels."""

import argparse
from dataclasses import dataclass
import json
from math import isfinite, pi, radians, tan
from pathlib import Path
import sys

import bpy
from mathutils import Quaternion, Vector
import numpy as np

HERE = Path(__file__).resolve().parent
ROOT = HERE.parents[1]
MODEL = ROOT / "public/world/underground_club_art_03.glb"
PLAN = ROOT / "public/world/art-03/club_plan.json"
CAMERAS = ROOT / "docs/world-visual-01/cameras.json"
OUTPUT = ROOT / ".data/world-blender-01/gate-c/blender"
LEVELS = {"A": 1.00, "B": 0.80, "B-C": 0.725, "C": 0.65, "D": 0.50}
ENVIRONMENT_WORLD_STRENGTH = 0.28
sys.dont_write_bytecode = True
sys.path[:0] = [
    str(HERE.parent / name)
    for name in ("world-visual-01", "world-polish-01", "world-opt-01")
]

from bake_house import Glb, digest, image_values
from bake_polish_house import add_practicals, set_up_import
from bake_visual_house import additional_practicals

ENVIRONMENT_NAMES = {"Bake | Main room ceiling bounce"}
STAGE_NAMES = {
    "ART LED cyan spill",
    "ART LED violet spill",
    "Bake | DJ console teal line",
    "Bake | Stage ceiling edge",
    "Bake | Booth violet facade inset",
}

PILOT_LIGHTS = (
    {
        "name": "Pilot | WestSofa3 shadowline",
        "position": (-10.937, -0.50, 0.520),
        "direction": (0.23, 0.0, -1.0),
        "color": (1.0, 0.48, 0.17),
        "temperatureKelvin": 2500,
        "powerWatts": 2.45,
        "size": (1.42, 0.031),
        "roll": pi / 2,
    },
    {
        "name": "Pilot | WestTable3 dome pool",
        "position": (-10.39, 0.94, 1.014),
        "direction": (0.16, -0.10, -1.0),
        "color": (1.0, 0.60, 0.28),
        "temperatureKelvin": 2750,
        "powerWatts": 2.70,
        "size": (0.10, 0.085),
        "roll": 0,
    },
)
REFINED_PILOT_LIGHTS = (
    {
        **PILOT_LIGHTS[0],
        "position": (-10.925, -0.50, 0.532),
        "direction": (0.36, 0.0, -1.0),
        "powerWatts": 3.25,
        "size": (1.64, 0.042),
    },
    {
        **PILOT_LIGHTS[1],
        "position": (-10.428, 0.952, 1.017),
        "powerWatts": 3.45,
        "size": (0.105, 0.086),
    },
    {
        **PILOT_LIGHTS[1],
        "name": "Pilot | WestTable3 diffuse rim scatter",
        "position": (-10.529, 0.938, 1.037),
        "direction": (-0.93, 0.10, -0.18),
        "powerWatts": 1.45,
        "size": (0.084, 0.057),
    },
    {
        **PILOT_LIGHTS[1],
        "name": "Pilot | WestTable3 rear shade wash",
        "position": (-10.557, 1.004, 1.061),
        "direction": (-0.88, 0.16, 0.45),
        "powerWatts": 2.35,
        "size": (0.102, 0.067),
    },
)


@dataclass(frozen=True)
class LightingRig:
    background: object
    environment: tuple
    amber: tuple
    stage: tuple


def blender_point(point):
    x, height, z = point
    return Vector((x, -z, height))


def area_light(scene, name, position, direction, color, watts, size, roll=0):
    source = bpy.data.lights.new(name, "AREA")
    source.shape = "RECTANGLE"
    source.energy = watts
    source.color = color
    source.size, source.size_y = size
    source_obj = bpy.data.objects.new(name, source)
    scene.collection.objects.link(source_obj)
    source_obj.location = position
    source_obj.rotation_mode = "QUATERNION"
    source_obj.rotation_quaternion = (
        Vector(direction).to_track_quat("-Z", "Y") @ Quaternion((0, 0, 1), roll)
    )
    return source_obj


def add_pilot_lights(scene, *, refined=False):
    """Create the scoped physical emitters for offline lighting or atlas baking."""
    result = []
    for row in REFINED_PILOT_LIGHTS if refined else PILOT_LIGHTS:
        obj = area_light(
            scene,
            row["name"],
            row["position"],
            row["direction"],
            row["color"],
            row["powerWatts"],
            row["size"],
            row["roll"],
        )
        obj["pilot_color_reference_K"] = row["temperatureKelvin"]
        obj["pilot_bake_only_web"] = True
        result.append(obj)
    return result


def configure_lighting(scene, model_path, plan_path=PLAN, *, pilot=False):
    """Reconstruct the authored house practicals, then split three independent controls."""
    asset = Glb(Path(model_path))
    plan = json.loads(Path(plan_path).read_bytes())
    add_practicals(scene, asset.model, plan, additional_practicals)
    if pilot:
        refined = any(node.get("extras", {}).get("wb1_refined_lightmap") for node in asset.model["nodes"])
        add_pilot_lights(scene, refined=refined)
    for name, position, direction, power, color, size in (
        ("Gate C | Neutral hall ceiling fill", (0, -1.8, 4.72), (0, 0, -1),
         105, (0.59, 0.64, 0.79), (10.5, 11.5)),
        ("Gate C | Neutral house return", (0, -9.0, 3.5), (0, 0.35, -1),
         56, (0.71, 0.72, 0.77), (8.6, 4.4)),
    ):
        area_light(scene, name, position, direction, color, power, size)
        ENVIRONMENT_NAMES.add(name)

    if scene.world is None:
        scene.world = bpy.data.worlds.new("SUBLEVEL Gate C neutral environment")
    scene.world.use_nodes = True
    background = next(node for node in scene.world.node_tree.nodes if node.type == "BACKGROUND")
    background.inputs["Color"].default_value = (0.29, 0.27, 0.36, 1)
    background.inputs["Strength"].default_value = ENVIRONMENT_WORLD_STRENGTH
    groups = {"environment": [], "amber": [], "stage": []}
    for obj in scene.objects:
        if obj.type != "LIGHT":
            continue
        if obj.type == "LIGHT" and (obj.data.type == "SPOT" or obj.get("art_blender_only")):
            obj.hide_render = True
            continue
        family = (
            "environment" if obj.name in ENVIRONMENT_NAMES
            else "stage" if obj.name in STAGE_NAMES
            else "amber"
        )
        obj["gate_c_lighting_family"] = family
        groups[family].append((obj, float(obj.data.energy)))
    return LightingRig(background, *(tuple(groups[key]) for key in ("environment", "amber", "stage")))


def set_lighting_level(rig, factor, *, amber=1.0, stage=1.0):
    if any(not isfinite(value) or value < 0 for value in (factor, amber, stage)):
        raise ValueError("Lighting factors must be finite and nonnegative")
    rig.background.inputs["Strength"].default_value = ENVIRONMENT_WORLD_STRENGTH * factor
    for sources, gain in ((rig.environment, factor), (rig.amber, amber), (rig.stage, stage)):
        for obj, original in sources:
            obj.data.energy = original * gain


def build_camera(scene, record):
    data = bpy.data.cameras.new(record["id"])
    data.sensor_fit = "VERTICAL"
    data.lens = data.sensor_height / (2 * tan(radians(record["fov"]) / 2))
    data.clip_start = 0.07
    data.clip_end = 90
    camera = bpy.data.objects.new(data.name, data)
    scene.collection.objects.link(camera)
    camera.location = blender_point(record["position"])
    camera.rotation_euler = (blender_point(record["target"]) - camera.location).to_track_quat(
        "-Z", "Y"
    ).to_euler()
    return camera


def encoded_to_linear(value):
    return np.where(value <= 0.04045, value / 12.92, ((value + 0.055) / 1.055) ** 2.4)


def summarize_still(path):
    image = bpy.data.images.load(str(path), check_existing=False)
    try:
        image.colorspace_settings.name = "Non-Color"
        linear = encoded_to_linear(image_values(image)[..., :3])
        luminance = linear @ np.array((0.2126, 0.7152, 0.0722), dtype=np.float32)
        height, width = luminance.shape
        upper = luminance[height * 3 // 4:, width // 4:width * 3 // 4]
        return {
            "sha256": digest(path),
            "linearLumaMedian": float(np.median(luminance)),
            "linearLumaP95": float(np.percentile(luminance, 95)),
            "topCenterLinearLumaMedian": float(np.median(upper)),
            "nearWhitePixelFraction": float((luminance >= 0.96).mean()),
        }
    finally:
        bpy.data.images.remove(image)


def source_summary(sources):
    return [{"name": obj.name, "baselineWatts": watts} for obj, watts in sources]


def render_gate_c(args):
    if args.width < 320 or args.samples < 4 or args.threads < 1:
        raise ValueError("Use a 320px or larger width, at least four samples, and positive threads")
    args.model = args.model.resolve()
    args.output_dir = args.output_dir.resolve()
    args.output_dir.mkdir(parents=True, exist_ok=True)
    scene = set_up_import(args.model)
    rig = configure_lighting(scene, args.model, args.plan, pilot=args.pilot)
    records = json.loads(args.camera_pack.read_bytes())
    views = {record["id"]: build_camera(scene, record) for record in records["cameras"]
             if record["id"] in args.cameras}
    if len(views) != len(args.cameras):
        raise ValueError("A requested Gate C camera does not exist or was repeated")
    viewport = records.get("viewport", {"width": 1536, "height": 864})
    aspect = viewport["width"] / viewport["height"]
    scene.render.engine = "CYCLES"
    scene.cycles.device = "CPU"
    scene.cycles.samples = args.samples
    scene.cycles.seed = 17
    scene.cycles.use_denoising = True
    scene.cycles.max_bounces = 6
    scene.cycles.diffuse_bounces = 3
    scene.cycles.glossy_bounces = 3
    scene.cycles.transmission_bounces = 3
    scene.render.threads_mode = "FIXED"
    scene.render.threads = args.threads
    scene.render.image_settings.file_format = "PNG"
    scene.render.image_settings.color_mode = "RGB"
    scene.render.resolution_x = args.width
    scene.render.resolution_y = round(args.width / aspect)
    scene.render.resolution_percentage = 100
    scene.view_settings.view_transform = "AgX"
    scene.view_settings.exposure = 0
    scene.view_settings.gamma = 1
    evidence = {
        "method": "Independent Cycles review rig reconstructed with authored static practical positions",
        "modelSha256": digest(args.model),
        "cameraPackSha256": digest(args.camera_pack),
        "viewport": [scene.render.resolution_x, scene.render.resolution_y],
        "state": "STANDBY practicals; no animated moving spots baked or rendered",
        "toneMapping": scene.view_settings.view_transform,
        "exposure": scene.view_settings.exposure,
        "samples": args.samples,
        "pilot": args.pilot,
        "controls": {
            "baselineWorldStrength": ENVIRONMENT_WORLD_STRENGTH,
            "environment": source_summary(rig.environment),
            "amber": source_summary(rig.amber),
            "stage": source_summary(rig.stage),
        },
        "candidates": [],
    }
    for label in args.only:
        factor = LEVELS[label]
        set_lighting_level(rig, factor, amber=args.amber, stage=args.stage)
        candidate = {
            "id": label, "environmentFactor": factor, "amberFactor": args.amber,
            "stageFactor": args.stage, "renders": [],
        }
        evidence["candidates"].append(candidate)
        for name, camera in views.items():
            scene.camera = camera
            target = args.output_dir / f"{label}-{name}.png"
            scene.render.filepath = str(target)
            bpy.ops.render.render(write_still=True)
            candidate["renders"].append({"camera": name, "file": target.name, **summarize_still(target)})
            (args.output_dir / "lighting.json").write_text(json.dumps(evidence, indent=2) + "\n",
                                                           encoding="utf-8")


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--model", type=Path, default=MODEL)
    parser.add_argument("--plan", type=Path, default=PLAN)
    parser.add_argument("--camera-pack", type=Path, default=CAMERAS)
    parser.add_argument("--output-dir", type=Path, default=OUTPUT)
    parser.add_argument("--cameras", nargs="+", default=["REF-02", "REF-04", "REF-06"])
    parser.add_argument("--only", nargs="+", choices=tuple(LEVELS), default=["A", "B", "C", "D"])
    parser.add_argument("--width", type=int, default=768)
    parser.add_argument("--samples", type=int, default=12)
    parser.add_argument("--threads", type=int, default=4)
    parser.add_argument("--pilot", action="store_true")
    parser.add_argument("--amber", type=float, default=1.0)
    parser.add_argument("--stage", type=float, default=1.0)
    render_gate_c(parser.parse_args(sys.argv[sys.argv.index("--") + 1:]))
