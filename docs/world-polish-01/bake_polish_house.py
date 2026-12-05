"""Rebake the current SUBLEVEL 01 model with the production atlas conventions."""

import argparse
from collections import Counter
import json
from math import atan2, pi
from pathlib import Path
import sys

import bpy
from mathutils import Quaternion, Vector

HERE = Path(__file__).resolve().parent
ROOT = HERE.parents[1]
MODEL = ROOT / "public/world/underground_club_art_03.glb"
ATLAS = "house-lightmap.png"
sys.dont_write_bytecode = True
sys.path[:0] = [str(HERE)] + [str(HERE.parent / name) for name in ("world-art-03", "world-opt-01")]

from bake_house import (
    POINT_NAMES, Glb, add_uv_attributes, assemble_receivers, bake_light, digest,
    mix_irradiance, receiver_zone, source_light_nodes, world_nodes, write_atlas,
)
from glb_candidate import GLB, compact
from polish_layout import blender_point, lounge_sofas


UNIQUE_RECEIVERS = {
    "AR2 Bar | Framed back-bar cabinets and shelves": "bar",
    "AR2 Bar | Counter cabinet and stone worktop": "bar",
    "ART DJ Booth": "stage",
    "ART Stage Service Fascia": "stage",
    "Ceiling_Slab": "ceiling",
    "Ceiling_Service_ribs": "ceiling",
    "Solid_BackstageScreenWall": "stage",
    "Solid_OuterRear": "walls",
}


def polish_receiver(name):
    if name.startswith("AR2 Bar | Stool "):  # Shared meshes stay available for instancing.
        return None
    if name.startswith("Walk_Stage"):
        return "stage"
    if name.startswith(("Walk_East", "Walk_West")) and name.endswith("HallRamp"):
        return "lounge-ramp"
    return UNIQUE_RECEIVERS.get(name, receiver_zone(name))


def set_up_import(model_path):
    bpy.ops.wm.read_factory_settings(use_empty=True)
    result = bpy.ops.import_scene.gltf(filepath=str(model_path))
    if result != {"FINISHED"}:
        raise RuntimeError("Could not import the current venue for baking")
    scene = bpy.context.scene
    if scene.world is None:
        scene.world = bpy.data.worlds.new("SUBLEVEL 01 bake environment")
    # Runtime-hidden collider proxies and older emissive bounce cards must
    # not occlude the Cycles receivers.
    for obj in scene.objects:
        if obj.name.startswith("Collider_") or obj.get("art_static_bounce") or obj.name == "AR2 Interior | Shared bounce cards":
            obj.hide_render = True
    return scene


def add_practicals(scene, model, plan, supplemental=None):
    warm = (1.0, 0.47, 0.16)
    honey = (1.0, 0.61, 0.30)
    entries = []

    def area(name, position, direction, color, power, width, depth, roll=0):
        source = bpy.data.lights.new(name, "AREA")
        source.shape = "RECTANGLE"
        source.color = color
        source.energy = power
        source.size = width
        source.size_y = depth
        obj = bpy.data.objects.new(name, source)
        scene.collection.objects.link(obj)
        obj.location = position
        obj.rotation_mode = "QUATERNION"
        obj.rotation_quaternion = (Vector(direction).to_track_quat("-Z", "Y") @
                                   Quaternion((0, 0, 1), roll))
        entries.append({"name": name, "type": "area", "powerWatts": power,
                        "position": list(obj.location), "color": color, "size": [width, depth]})
        return obj

    for name, pose, width, front in lounge_sofas(model):
        location = blender_point(pose @ Vector((0, 0.065, front - 0.024)))
        across = blender_point(pose.col[0].xyz)
        area(f"Bake | {name} shadowline", location, (0, 0, -1), warm,
             width * 3.1, width * 0.58, 0.032, atan2(across.y, across.x))

    for _, node, pose in world_nodes(model):
        name = node["name"]
        if name.startswith("AR2 Lamp ") and "Table" in name:
            location = blender_point(pose @ Vector((0, 0.19, -0.102)))
            area(f"Bake | {name} opal", location, (0, 0.25, -1), honey, 5.1, 0.093, 0.068)

    area("Bake | Bar toe-kick", (10.662, -13.055, 0.076), (-0.44, 0, -1), warm, 12.0, 4.02, 0.029, pi / 2)
    for level, height in enumerate((1.54, 2.03, 2.58), 1):
        area(f"Bake | Back-bar shelf {level}", (11.57, -13.06, height), (-0.72, 0, -1), honey, 16.0, 3.88, 0.046, pi / 2)

    for step in plan["walk_surfaces"]:
        if step["id"] not in ("WestStep1", "WestStep2", "WestStep3", "EastStep1", "EastStep2", "EastStep3"):
            continue
        min_x, min_y, max_x, max_y = step["bounds"]
        east = step["id"].startswith("East")
        x = min_x - 0.026 if east else max_x + 0.026
        area(f"Bake | {step['id']} nosing", (x, (min_y + max_y) / 2, step["z0"] - 0.015),
                      (-0.22 if east else 0.22, 0, -1), honey, 2.8, max_y - min_y - 0.18, 0.045, pi / 2)

    area("Bake | Main room ceiling bounce", (0, -1.9, 3.82), (0, 0, 1), (0.36, 0.39, 0.67), 78, 8.3, 6.2)
    area("Bake | Entry ceiling bounce", (0, -11.3, 3.62), (0, 0, 1), (0.76, 0.48, 0.27), 53, 7.6, 3.8)
    for side in (-1, 1):
        area(f"Bake | Side wall wash {side}", (side * 10.35, 1.0, 3.42), (side, 0, -0.19),
             (0.64, 0.45, 0.29), 49, 9.3, 0.19)
    area("Bake | DJ console teal line", (0, 9.46, 1.48), (0, -0.28, -1), (0.11, 0.62, 0.65), 9.2, 3.33, 0.043)
    area("Bake | Stage ceiling edge", (0, 8.3, 3.81), (0, 0, 1), (0.42, 0.22, 0.69), 48, 9.0, 2.0)
    if supplemental is not None:
        supplemental(area, plan)
    return entries


def run(args, *, supplemental=None, zone_for=polish_receiver):
    if args.resolution < 512 or args.samples < 4:
        raise ValueError("Use at least a 512px atlas and four Cycles samples")
    args.output_dir.mkdir(parents=True, exist_ok=True)
    model = Glb(args.model)
    source_hash = digest(args.model)
    plan = json.loads(args.plan.read_bytes())
    scene = set_up_import(args.model)
    practicals = add_practicals(scene, model.model, plan, supplemental)
    old_lights = source_light_nodes(model.model)
    replaced = [light for light in old_lights if light["name"] not in POINT_NAMES]
    retained = [light for light in old_lights if light["name"] in POINT_NAMES]
    receiver, primitives, zones = assemble_receivers(model, scene, zone_for=zone_for)
    for primitive, *_ in primitives:
        primitive["attributes"].pop("TEXCOORD_1", None)
    duplicates = add_uv_attributes(model, receiver, primitives)
    house = bake_light(scene, receiver, replaced + practicals, args.resolution, args.samples, args.threads)
    indirect = bake_light(scene, receiver, retained, args.resolution, args.samples, args.threads, direct=False)
    indirect_weight = 0.6
    combined = mix_irradiance(house, indirect, indirect_weight)
    scale, stats = write_atlas(combined, args.output_dir / ATLAS)
    packed = GLB(args.model)
    packed.doc, packed.data = model.model, model.data
    compact(packed)
    output_model = args.output_dir / MODEL.name
    packed.write(output_model)
    metadata = {
        "atlas": f"art-03/{ATLAS}", "optimizedGlb": output_model.name,
        "atlasIntensity": pi * scale, "receiverNodes": sorted(zones),
        "replacedLights": sorted(light["name"] for light in replaced),
        "indirectRealtimeLights": sorted(POINT_NAMES), "indirectRealtimeLightWeight": indirect_weight,
        "receiverZones": dict(Counter(zones.values())), "lightDetails": old_lights + practicals,
        "sourceSha256": source_hash, "atlasSize": [args.resolution] * 2, "samples": args.samples,
        "primitiveCount": len(primitives), "receiverTriangles": len(receiver.data.polygons),
        "duplicatedSeamVertices": duplicates, "linearRadianceScale": scale,
        "staticOnlyDiffuse": "Cycles direct and indirect, material color excluded",
        **stats,
    }
    (args.output_dir / "house-bake.json").write_text(json.dumps(metadata, indent=2) + "\n",
                                                     encoding="utf-8", newline="\n")
    print("WORLD_POLISH_ATLAS_READY", json.dumps({"receivers": len(zones), **stats}), flush=True)


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--model", type=Path, default=MODEL)
    parser.add_argument("--plan", type=Path, default=MODEL.parent / "art-03/club_plan.json")
    parser.add_argument("--output-dir", type=Path, required=True)
    parser.add_argument("--resolution", type=int, default=1024)
    parser.add_argument("--samples", type=int, default=24)
    parser.add_argument("--threads", type=int, default=8)
    run(parser.parse_args(sys.argv[sys.argv.index("--") + 1:]))
