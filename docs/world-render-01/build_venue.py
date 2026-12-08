"""Graft original interior details and bake SUBLEVEL 01 without rewriting its room contract."""

from argparse import ArgumentParser
from collections import Counter
from copy import deepcopy
from hashlib import sha256
import json
from math import pi
from pathlib import Path
import sys
from tempfile import TemporaryDirectory

import bpy
from mathutils.bvhtree import BVHTree
from mathutils.geometry import barycentric_transform, closest_point_on_tri

HERE = Path(__file__).resolve().parent
ROOT = HERE.parents[1]
sys.dont_write_bytecode = True
sys.path[:0] = [str(HERE), *(str(HERE.parent / name) for name in ("world-visual-01", "world-blender-01", "world-polish-01", "world-opt-01", "world-art-03"))]

from bake_house import Glb, add_uv_attributes, assemble_receivers, bake_light, mix_irradiance, source_light_nodes, write_atlas
from bake_polish_house import POINT_NAMES, add_practicals, polish_receiver, set_up_import
from bake_visual_house import additional_practicals
from glb_candidate import GLB, assemble, compact
from lighting import area_light

MODEL_NAME = "underground_club_art_03.glb"
BASE_SHA = "16fd4ebf18989c70553ddc9278b3f823edc3aabdc5f55538024c64a6fe58775a"
PILOT = "AR2 WestSofa3"


def pilot_projection(source):
    mesh = source.data
    mesh.calc_loop_triangles()
    layer = mesh.uv_layers[1].uv
    vertices = [vertex.co.copy() for vertex in mesh.vertices]
    triangles = [tuple(tri.vertices) for tri in mesh.loop_triangles]
    texcoords = [tuple(layer[loop].vector.to_3d() for loop in tri.loops) for tri in mesh.loop_triangles]
    return BVHTree.FromPolygons(vertices, triangles, all_triangles=True), vertices, triangles, texcoords


def retain_pilot_atlas(mesh, projection):
    tree, vertices, triangles, texcoords = projection
    while len(mesh.uv_layers) > 1:
        mesh.uv_layers.remove(mesh.uv_layers[-1])
    uv = mesh.uv_layers.new(name="HouseAtlas").uv
    for face in mesh.polygons:
        _, _, index, _ = tree.find_nearest(face.center)
        points = [vertices[vertex] for vertex in triangles[index]]
        for loop in face.loop_indices:
            vertex = mesh.vertices[mesh.loops[loop].vertex_index].co
            nearest = closest_point_on_tri(vertex, *points)
            uv[loop].vector = barycentric_transform(nearest, *points, *texcoords[index]).xy


def flooring_finish(glb):
    # Retain the architectural UV0 charts and the existing three PBR maps.
    mats = glb.doc["materials"]
    floor = next(mat for mat in mats if mat["name"] == "ART | Honed charcoal slab")
    floor["pbrMetallicRoughness"].update(roughnessFactor=0.69, metallicFactor=0.58)
    floor["normalTexture"]["scale"] = 0.42
    source = next(node for node in glb.doc["nodes"] if node["name"] == "Ceiling_Slab")
    slot = glb.doc["meshes"][source["mesh"]]["primitives"][0]["material"]
    ceiling = deepcopy(mats[slot])
    ceiling["name"] = "SUB | Dark structural concrete"
    base = ceiling["pbrMetallicRoughness"]["baseColorFactor"]
    ceiling["pbrMetallicRoughness"]["baseColorFactor"] = [*(value * 0.81 for value in base[:3]), base[3]]
    for node in glb.doc["nodes"]:
        if node["name"].startswith("Ceiling_"):
            for primitive in glb.doc["meshes"][node["mesh"]]["primitives"]:
                if primitive["material"] == slot:
                    primitive["material"] = len(mats)
    mats.append(ceiling)


def graft(args, output):
    from interior import apply_interior

    scene = set_up_import(args.model)
    originals = {node["name"]: deepcopy(node) for node in GLB(args.model).doc["nodes"]}
    projection = pilot_projection(scene.objects[PILOT]) if args.pilot else None
    edited_names = apply_interior(pilot_only=args.pilot)
    edited = [scene.objects[name] for name in edited_names]
    if args.pilot:
        if PILOT not in edited_names:
            raise ValueError("The model-only comparison requires WestSofa3")
        edited = [scene.objects[PILOT]]
        retain_pilot_atlas(edited[0].data, projection)
    else:
        from stage_detail import apply_stage_detail
        edited.extend(apply_stage_detail(scene))
    names = {obj.name for obj in edited}
    if len(names) != len(edited):
        raise ValueError("Duplicate authored object name")
    bpy.ops.object.select_all(action="DESELECT")
    for obj in edited:
        obj.select_set(True)

    with TemporaryDirectory(dir=output.parent, prefix="mesh-splice-") as folder:
        delta = Path(folder) / "furniture-and-hardware.glb"
        status = bpy.ops.export_scene.gltf(filepath=str(delta), export_format="GLB", use_selection=True,
                                           export_extras=True, export_animations=False, export_cameras=False)
        if status != {"FINISHED"}:
            raise RuntimeError("Could not export the Blender mesh updates")
        asset, replaced = assemble(GLB(args.model), GLB(delta), {}, [], None)
    if replaced != names.intersection(originals):
        raise ValueError("Blender GLB graft replaced an unexpected venue object")
    for node in asset.doc["nodes"]:
        name = node["name"]
        if name in replaced:
            mesh = node["mesh"]
            node.update(originals[name])
            node["mesh"] = mesh
        if not args.pilot:
            node.get("extras", {}).pop("wb1_refined_lightmap", None)
    if not args.pilot:
        flooring_finish(asset)
    asset.doc["asset"]["generator"] = "SUBLEVEL 01 Blender originals and ART-03 room contract"
    asset.write(output)
    print("WORLD_RENDER_GRAFT", len(replaced), len(names - replaced), output, flush=True)


def receiver_zone(name):
    if (name.startswith(("AR2 EastSofa", "AR2 WestSofa", "AR2 EastTable", "AR2 WestTable", "AR2 Front", "AR2 Lamp "))
            or "Lounge" in name and "Sofa" in name):
        return "lounge-interior"
    if name in {"AR2 Bar | Curated shelf bottles and glasses", "AR2 Bar | Grouped counter service items and lamps"}:
        return "bar"
    if name.startswith(("Solid_", "Ceiling_")):
        return polish_receiver(name) or "architecture"
    return polish_receiver(name)


def finish_practicals(scene, asset, plan):
    entries = add_practicals(scene, asset, plan, additional_practicals)
    for entry in entries:
        name = entry["name"]
        gain = 1.0
        if name.endswith("bounce"):
            gain = 0.36
        elif name.endswith("shadowline"):
            gain = 1.30
        elif name.endswith("opal"):
            gain = 2.10
        elif "Back-bar shelf" in name or "toe-kick" in name:
            gain = 1.22
        elif "reveal" in name or "nosing" in name:
            gain = 1.28
        scene.objects[name].data.energy *= gain
        entry["powerWatts"] *= gain
    # Column fixtures cast a small vertical pool on the inward-facing face.
    for row in plan["collision_boxes"]:
        if "Column" not in row["id"] and "Pillar" not in row["id"]:
            continue
        lo, hi = row["min"], row["max"]
        side = 1 if lo[0] > 0 else -1
        x = lo[0] - 0.11 if side == 1 else hi[0] + 0.11
        position = (x, (lo[1] + hi[1]) / 2, 2.02)
        name = f"Bake | {row['id']} sconce spill"
        light = area_light(scene, name, position, (side * 0.73, 0, -0.65), (1.0, .56, .27), 8.0, (.11, .52))
        entries.append({"name": name, "type": "area", "position": list(light.location), "powerWatts": 8.0})
    return entries


def bake(args, source, output):
    asset = Glb(source)
    scene = set_up_import(source)
    plan = json.loads(args.plan.read_bytes())
    practicals = finish_practicals(scene, asset.model, plan)
    lights = source_light_nodes(asset.model)
    replaced = [light for light in lights if light["name"] not in POINT_NAMES]
    retained = [light for light in lights if light["name"] in POINT_NAMES]
    usages = Counter(node.get("mesh") for node in asset.model["nodes"])
    meshes = asset.model["meshes"]
    # Receivers need unique UV1. Nonreceivers retain shared meshes for runtime instancing.
    for node in asset.model["nodes"]:
        mesh = node.get("mesh")
        if mesh is not None and usages[mesh] > 1 and receiver_zone(node["name"]):
            node["mesh"] = len(meshes)
            meshes.append(deepcopy(meshes[mesh]))
    receiver, primitives, zones = assemble_receivers(asset, scene, zone_for=receiver_zone)
    for primitive, *_ in primitives:
        primitive["attributes"].pop("TEXCOORD_1", None)
    seams = add_uv_attributes(asset, receiver, primitives)
    house = bake_light(scene, receiver, replaced + practicals, args.size, args.samples, args.threads)
    bounce = bake_light(scene, receiver, retained, args.size, args.samples, args.threads, direct=False)
    weight = 0.6
    combined = mix_irradiance(house, bounce, weight)
    scale, stats = write_atlas(combined, output / "house-lightmap.png", keep_exr=True)
    packed = GLB(source)
    packed.doc, packed.data = asset.model, asset.data
    compact(packed)
    packed.write(output / MODEL_NAME)
    meta = {
        "atlas": "art-03/house-lightmap.png", "optimizedGlb": MODEL_NAME,
        "atlasIntensity": pi * scale, "receiverNodes": sorted(zones),
        "replacedLights": sorted(light["name"] for light in replaced), "receiverZones": dict(Counter(zones.values())),
        "sourceSha256": sha256((output / MODEL_NAME).read_bytes()).hexdigest(),
        "atlasSize": [args.size] * 2, "linearRadianceScale": scale, "primitiveCount": len(primitives),
        "samples": args.samples, "receiverTriangles": len(receiver.data.polygons), "duplicatedSeamVertices": seams,
        "indirectRealtimeLightWeight": weight, "lightDetails": lights + practicals,
        "hdrAtlas": "art-03/house-lightmap-source.exr", "finish": "sublevel-cycles-zones",
        **stats,
    }
    (output / "house-bake.json").write_text(json.dumps(meta, indent=2) + "\n", encoding="utf-8")
    print("WORLD_RENDER_BAKE", len(zones), stats, flush=True)


if __name__ == "__main__":
    parser = ArgumentParser(description=__doc__)
    parser.add_argument("--model", type=Path, required=True)
    parser.add_argument("--plan", type=Path, default=ROOT / "public/world/art-03/club_plan.json")
    parser.add_argument("--output", type=Path, required=True)
    parser.add_argument("--samples", type=int, default=16)
    parser.add_argument("--size", type=int, default=1024)
    parser.add_argument("--threads", type=int, default=6)
    parser.add_argument("--pilot", action="store_true")
    parser.add_argument("--rebake", type=Path, help="Use an already prepared scene splice")
    args = parser.parse_args(sys.argv[sys.argv.index("--") + 1:])
    args.output = args.output.resolve()
    if sha256(args.model.read_bytes()).hexdigest() != BASE_SHA:
        raise ValueError("Expected the verified Gate C GLB")
    args.output.mkdir(parents=True, exist_ok=True)
    if args.pilot:
        graft(args, args.output / MODEL_NAME)
    else:
        unbaked = args.output / "authored.glb"
        if args.rebake is None:
            graft(args, unbaked)
        bake(args, args.rebake or unbaked, args.output)
