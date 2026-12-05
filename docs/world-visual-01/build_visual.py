"""Build the reference-directed finishes and static fixtures on the existing venue GLB."""

from argparse import ArgumentParser
from copy import deepcopy
import json
from math import ceil, cos, pi, sin
from pathlib import Path
import struct
import sys
from tempfile import TemporaryDirectory

import bpy
from mathutils import Vector

HERE = Path(__file__).resolve().parent
ROOT = HERE.parents[1]
WORLD = ROOT / "public/world"
MODEL = WORLD / "underground_club_art_03.glb"
sys.dont_write_bytecode = True
sys.path[:0] = [str(HERE.parent / name) for name in (
    "world-art-01", "world-art-03", "world-art-02", "world-polish-01",
)]

from build_traversal import DECK_EDGE, HEIGHT, RAMP_START, add_accessor
from glb_candidate import GLB, assemble, compact
from lounge_assets import Furnish, mesh_from
from stage_assets import Batch, pbr

PENDANT_X = 10.72
PENDANT_Y = (-14.54, -13.055, -11.58)
PENDANT_LIP = 2.81
DISPLAY_Y = 11.965  # Blender +Y points toward the stage; GLB uses -Z.
DISPLAY_STRIPS = ((4.59, 1.45, 4.32), (4.84, 1.30, 3.98), (5.09, 1.45, 4.12))
BOOTH_FRONT_Y = 9.535

FINISHES = {
    "ART | Honed charcoal slab": ((0.81, 0.80, 0.82), 0.83, None, 0.35),
    "ART | Board-formed concrete": ((0.90, 0.87, 0.82), 0.93, None, 0.74),
    "ART | Powder-coated structural steel": ((0.66, 0.69, 0.74), 0.88, None, 0.64),
    "ART | Burnished stair nosing": ((0.07, 0.068, 0.064), 0.39, 0.39, None),
    "AR3 | Espresso aniline leather": ((0.21, 0.25, 0.31), 0.42, 0, 0.43),
    "AR3 | Saddle welt": ((0.077, 0.063, 0.056), 0.58, 0, None),
    "AR3 | Honed ash-colored stone": ((0.037, 0.043, 0.049), 0.31, 0.13, None),
    "AR3 | Smoked walnut": ((0.085, 0.051, 0.031), 0.46, None, None),
    "AR3 | Satin champagne bronze": ((0.30, 0.173, 0.077), 0.36, 0.52, None),
    "AR3 | Graphite powdercoat": ((0.034, 0.040, 0.048), 0.59, 0.18, None),
    "AR2 Bar | Polished flamed basalt": ((0.73, 0.71, 0.68), 0.27, 0.05, 0.45),
    "AR2 Bar | Smoked oak cabinetry": ((0.045, 0.028, 0.017), 0.58, None, None),
    "AR2 Bar | Warm unbranded stock": ((0.52, 0.40, 0.27), 0.76, None, None),
    "AR2 Bar | Graphite powder-coated steel": ((0.024, 0.028, 0.034), 0.51, 0.23, None),
    "Stage Brushed Alloy": ((0.087, 0.104, 0.124), 0.42, 0.52, None),
    "Stage Machined Edge": ((0.20, 0.22, 0.24), 0.38, 0.50, None),
    "Stage Cabinet": ((0.026, 0.032, 0.040), 0.63, 0.08, None),
    "Stage Microperforated Grille": ((0.65, 0.68, 0.73), 0.69, 0.27, 0.64),
    "Stage Display Glass": ((0.018, 0.030, 0.046), 0.26, 0.16, None),
}


def node_mesh(glb, name):
    node = next(entry for entry in glb.doc["nodes"] if entry["name"] == name)
    return glb.doc["meshes"][node["mesh"]]


def positions(glb, index):
    accessor = glb.doc["accessors"][index]
    view = glb.doc["bufferViews"][accessor["bufferView"]]
    if accessor["type"] != "VEC3" or accessor["componentType"] != 5126:
        raise ValueError("Expected float positions for authored venue geometry")
    start = view.get("byteOffset", 0) + accessor.get("byteOffset", 0)
    stride = view.get("byteStride", 12)
    return [struct.unpack_from("<3f", glb.data, start + vertex * stride)
            for vertex in range(accessor["count"])]


def narrow_display(glb):
    # Keep the authoritative control node transform and each normalized LED
    # UV; only reduce screen/frame width to clear the six side strips.
    display = node_mesh(glb, "ART LED Display")["primitives"]
    bounds = glb.doc["accessors"][display[0]["attributes"]["POSITION"]]
    ratio = 4.39 / bounds["max"][0]
    if abs(ratio - 1) < 0.00001:
        return
    for name in ("ART LED Display", "ART LED Wall Frame"):
        for primitive in node_mesh(glb, name)["primitives"]:
            attributes = primitive["attributes"]
            vertices = positions(glb, attributes["POSITION"])
            coords = [value for x, y, z in vertices for value in (x * ratio, y, z)]
            attributes["POSITION"] = add_accessor(glb, coords, "VEC3", "f", 5126, 34962)


def finish_materials(glb):
    materials = glb.doc["materials"]
    indexed = {entry["name"]: index for index, entry in enumerate(materials)}
    for name, (color, roughness, metal, normal) in FINISHES.items():
        material = materials[indexed[name]]
        pbr_fields = material["pbrMetallicRoughness"]
        alpha = pbr_fields.get("baseColorFactor", [1, 1, 1, 1])[3]
        pbr_fields["baseColorFactor"] = [*color, alpha]
        pbr_fields["roughnessFactor"] = roughness
        if metal is not None:
            pbr_fields["metallicFactor"] = metal
        if normal is not None and "normalTexture" in material:
            material["normalTexture"]["scale"] = normal
    shelf = materials[indexed["AR2 Bar | Amber shelf backplate"]]
    shelf["emissiveFactor"] = [0.46, 0.41, 0.33]
    materials[indexed["AR2 Bar | Amber under-shelf diffuser"]]["emissiveFactor"] = [1.0, 0.58, 0.28]
    materials[indexed["AR3 | Recessed aqua lens"]]["emissiveFactor"] = [0.67, 0.28, 1.0]

    # Reuse the existing flamed basalt maps on the counter top and lounge
    # tables, including a metric UV on the untextured counter top.
    basalt = indexed["AR2 Bar | Polished flamed basalt"]
    stone = indexed["AR3 | Honed ash-colored stone"]
    targets = {"AR2 Bar | Counter cabinet and stone worktop", "AR2 Front Oval Coffee Table"}
    targets.update(node["name"] for node in glb.doc["nodes"] if node["name"].startswith(("AR2 EastTable", "AR2 WestTable")))
    for name in sorted(targets):
        for primitive in node_mesh(glb, name)["primitives"]:
            if primitive["material"] != stone:
                continue
            attrs = primitive["attributes"]
            if "TEXCOORD_0" not in attrs:
                vertices = positions(glb, attrs["POSITION"])
                coords = [value for x, y, z in vertices for value in (x / 1.73, z / 1.73)]
                attrs["TEXCOORD_0"] = add_accessor(glb, coords, "VEC2", "f", 5126, 34962)
            primitive["material"] = basalt


def palette(glb):
    original = next(m for m in glb.doc["materials"] if m["name"] == "AR3 | Espresso aniline leather")
    leather = pbr("Visual | Graphite aniline", tuple(original["pbrMetallicRoughness"]["baseColorFactor"][:3]), 0, .44)
    leather.diffuse_color = (.062, .058, .054, 1)
    return {
        "Steel": pbr("Visual | Blackened steel", (.034, .040, .049), .43, .43),
        "Brass": pbr("Visual | Brass fittings", (.34, .205, .103), .54, .32),
        "Amber": pbr("Visual | Warm recessed opal", (.98, .57, .23), 0, .49, 1.24),
        "Black": pbr("Visual | Black stage panels", (.027, .030, .039), .14, .56),
        "Violet": pbr("Visual | Violet stage inset", (.57, .23, 1), 0, .52, 1.1),
        "Ice": pbr("Visual | Cyan stage diode", (.12, .66, .79), 0, .50, .90),
        "Leather": leather,
        "Stone": pbr("Visual | Stone layout", (.044, .044, .050), .06, .28),
        "Plant": pbr("Visual | Palm leaves", (.081, .134, .036), 0, .72),
        "Soil": pbr("Visual | Dark soil", (.048, .034, .021), 0, .85),
    }


def guard_tile(guard, glow, item):
    low, high = item["min"], item["max"]
    axis = max(range(2), key=lambda index: high[index] - low[index])
    length = high[axis] - low[axis]
    bottom = low[2]

    def point(distance, height):
        sample = [(low[i] + high[i]) / 2 for i in range(2)]
        sample[axis] = low[axis] + distance
        return Vector((*sample, height))

    def profile(distance):
        if "HallRamp" in item["id"]:
            x = abs(point(distance, 0).x)
            drop = (DECK_EDGE - x) / (DECK_EDGE - RAMP_START) * HEIGHT
            return max(0, HEIGHT - drop), high[2] - drop * .98
        return bottom, high[2]

    first, last = .025, length - .025
    guard.beam(point(first, profile(first)[1] - .023), point(last, profile(last)[1] - .023), .044, "Steel")
    supports = max(1, ceil(length / 1.23))
    for index in range(supports + 1):
        distance = first + (last - first) * index / supports
        base, top = profile(distance)
        guard.beam(point(distance, base + .022), point(distance, top - .038), .043, "Steel")
    if "TerraceEdge" in item["id"]:
        # A separately batched opal tube bounds the raised surface without
        # creating a visual barrier across the actual ramp opening.
        under = .425
        if item["id"].endswith("Edge1"):
            guard.beam(point(first, bottom + .027), point(last, under), .030, "Steel")
            glow.beam(point(first, bottom + .012), point(last, under - .015), .016, "Amber")
        else:
            guard.beam(point(first, under), point(last, under), .030, "Steel")
            glow.beam(point(first, under - .018), point(last, under - .018), .016, "Amber")


def terraces(collection, materials, plan):
    glow = Batch(collection, materials, "Visual | Recessed terrace and stair opal")
    for side in ("East", "West"):
        guard = Batch(collection, materials, f"Polish_LoungeGuard_{side}")
        for item in plan["collision_boxes"]:
            key = item["id"].removeprefix(side)
            ramp_guard = "HallRamp" in key and key.endswith("Guard")
            terrace_guard = key.startswith("Terrace") or key == "StairRearGuard"
            if key == item["id"] or not (ramp_guard or terrace_guard):
                continue
            guard_tile(guard, glow, item)
        guard.make()["visual_only"] = True
    for step in plan["walk_surfaces"]:
        if not step["id"].startswith(("StageEastStep", "StageWestStep")):
            continue
        x0, y0, x1, _ = step["bounds"]
        glow.beam((x0 + .06, y0 - .008, step["z0"] - .018),
                  (x1 - .06, y0 - .008, step["z0"] - .018), .016, "Amber")
    glow.make()["visual_only"] = True


def stage_details(collection, materials):
    for side, label in ((-1, "L"), (1, "R")):
        casing = Batch(collection, materials, f"Visual | LED bar casing {label}")
        panels = Batch(collection, materials, f"Visual | LED bar panel {label}")
        for x, low, high in DISPLAY_STRIPS:
            height = high - low
            mid = (high + low) / 2
            casing.box((side * x, DISPLAY_Y + .035, mid), (.083, .067, height + .09), "Black")
            panels.screen((side * x, DISPLAY_Y, mid), .039, height, "Violet")
        casing.make()["visual_only"] = True
        panels.make()["stage_led_bar"] = label

    fronts = Batch(collection, materials, "Visual | Recessed DJ fascia")
    for center in (-1.18, 0, 1.18):
        fronts.softened((center, BOOTH_FRONT_Y, 1.199), (1.166, .035, .80), "Black", .013)
    fronts.box((0, BOOTH_FRONT_Y - .024, 1.535), (3.44, .024, .033), "Steel")
    fronts.box((0, BOOTH_FRONT_Y - .038, 1.535), (3.33, .011, .013), "Violet")
    fronts.box((0, BOOTH_FRONT_Y - .016, .807), (3.52, .016, .008), "Violet")
    fronts.make()["visual_only"] = True

    gear = Batch(collection, materials, "Visual | Mixer signal and control detail")
    for x in (-.185, -.163, .163, .185):
        for index in range(6):
            y = 9.976 + .016 * index
            gear.box((x, y, 1.838), (.012, .009, .004), "Ice" if index < 4 else "Amber")
    for x in (-1.105, 1.105):
        gear.box((x, 10.19, 1.839), (.192, .093, .007), "Black")
        for i in range(4):
            gear.box((x, 10.169 + .012 * i, 1.844), (.146 - .019 * i, .004, .004), "Ice")
    gear.make()["visual_only"] = True


def pendants(collection, materials):
    fittings = Batch(collection, materials, "Visual | Three brass counter pendants")
    for y in PENDANT_Y:
        lip = (PENDANT_X, y, PENDANT_LIP)
        fittings.profile(lip, ((0, .191), (.025, .21), (.08, .202), (.137, .165),
                               (.169, .106), (.183, .040), (.196, .03)), "Brass", sides=24)
        fittings.cylinder((PENDANT_X, y, PENDANT_LIP - .003), .174, .012, "Amber", sides=24)
        fittings.cylinder((PENDANT_X, y, PENDANT_LIP + .235), .035, .078, "Steel", sides=10)
        fittings.beam((PENDANT_X, y, PENDANT_LIP + .255), (PENDANT_X, y, 5.97), .014, "Steel")
        fittings.cylinder((PENDANT_X, y, 5.969), .084, .040, "Steel", sides=12)
    fittings.make()["visual_only"] = True


def stool_fittings(collection, materials, names):
    stool = Furnish(collection, materials, "Visual brass footrail stool")
    stool.upholstered((0, 0, .654), (.46, .455, .096), "Leather", .062)
    stool.upholstered((0, -.190, .835), (.422, .091, .146), "Leather", .026, lean=-.016)
    stool.softened((0, 0, .650), (.429, .404, .035), "Steel", .010)
    for x in (-1, 1):
        for y in (-1, 1):
            stool.beam((x * .206, y * .194, .022), (x * .159, y * .147, .657), .027, "Brass")
            stool.cylinder((x * .206, y * .194, .015), .020, .016, "Steel", sides=8)
        stool.beam((x * .181, .215, .294), (x * .177, -.177, .294), .024, "Brass")
        stool.beam((x * .189, -.118, .657), (x * .189, -.194, .953), .033, "Steel")
    stool.cylinder((0, .218, .294), .016, .43, "Brass", (1, 0, 0), sides=12)
    mesh = mesh_from(stool)
    for name in names:
        obj = bpy.data.objects.new(name, mesh)
        collection.objects.link(obj)


def table_fittings(collection, materials, names):
    table = Furnish(collection, materials, "Visual brass frame side table")
    table.tabletop(.94, .52, .44, False)
    for y in (-.222, .222):
        table.beam((-.431, y, .377), (.431, y, .377), .022, "Brass")
    for x in (-.432, .432):
        table.beam((x, -.222, .377), (x, .222, .377), .022, "Brass")
        for y in (-.222, .222):
            table.beam((x, y, .024), (x, y, .369), .023, "Brass")
            table.cylinder((x, y, .014), .017, .015, "Steel", sides=8)
        table.beam((x, -.214, .070), (x, .214, .070), .013, "Steel")
    mesh = mesh_from(table)
    for name in names:
        obj = bpy.data.objects.new(name, mesh)
        collection.objects.link(obj)


def palms(collection, materials):
    # Pots are within the bar counter and existing lobby-table footprint.
    plants = Batch(collection, materials, "Visual | Counter and lounge palm arrangements")
    for x, y, z, scale in [(10.73, -14.99, 1.1, 1.0), (10.72, -11.17, 1.1, .91),
                           (-8.10, -13.10, .44, .78)]:
        origin = Vector((x, y, z))
        plants.profile(origin, ((0, .086 * scale), (.02, .104 * scale),
                               (.165 * scale, .127 * scale), (.184 * scale, .119 * scale)), "Steel", sides=14)
        plants.cylinder(origin + Vector((0, 0, .181 * scale)), .105 * scale, .009, "Soil", sides=14)
        for leaf in range(6):
            angle = 2.4 * leaf
            direction = Vector((cos(angle), sin(angle), 0))
            lateral = Vector((-sin(angle), cos(angle), 0))
            length = (.18 + .024 * (leaf % 3)) * scale
            start = origin + Vector((0, 0, .18 * scale))
            shoulder = start + direction * (length * .45) + Vector((0, 0, .22 * scale))
            tip = start + direction * length + Vector((0, 0, (.25 + .026 * leaf) * scale))
            plants.beam(start, shoulder, .006, "Plant")
            plants.poly((start, shoulder - lateral * .038, tip, shoulder + lateral * .038, shoulder),
                        ((0, 1, 4), (1, 2, 4), (2, 3, 4), (3, 0, 4)), "Plant")
    plants.make()["visual_only"] = True


def overhead(collection, materials):
    hardware = Batch(collection, materials, "Visual | Truss service ladders and cable trays")
    for x in (-6.88, 6.88):
        for offset in (-.132, .132):
            hardware.beam((x + offset, -9.0, 5.486), (x + offset, 11.2, 5.486), .044, "Steel")
        for index in range(32):
            y = -8.84 + .63 * index
            hardware.beam((x - .132, y, 5.485), (x + .132, y, 5.485), .024, "Steel")
        for y in (-7.6, -1.3, 5.0, 10.3):
            hardware.beam((x, y, 5.52), (x, y, 5.98), .035, "Steel")
            hardware.box((x, y, 5.966), (.165, .17, .037), "Brass")
    hardware.make()["visual_only"] = True


def build(args):
    glb = GLB(args.model)
    finish_materials(glb)
    narrow_display(glb)
    plan = json.loads(args.plan.read_bytes())
    original = {node["name"]: deepcopy(node) for node in glb.doc["nodes"]}
    stools = [name for name in original if name.startswith("AR2 Bar | Stool ") and name.endswith(" finished asset")]
    tables = [name for name in original if name.startswith(("AR2 EastTable", "AR2 WestTable"))]
    if len(stools) != 4 or len(tables) != 10:
        raise ValueError("Expected the existing four seated bar stools and ten side tables")
    bpy.ops.wm.read_factory_settings(use_empty=True)
    collection = bpy.context.scene.collection
    materials = palette(glb)
    terraces(collection, materials, plan)
    stage_details(collection, materials)
    pendants(collection, materials)
    stool_fittings(collection, materials, stools)
    table_fittings(collection, materials, tables)
    palms(collection, materials)
    overhead(collection, materials)

    with TemporaryDirectory(prefix="kc-visual-insert-") as temporary:
        delta = Path(temporary) / "visual.glb"
        result = bpy.ops.export_scene.gltf(filepath=str(delta), export_format="GLB",
                                           export_extras=True, export_animations=False)
        if result != {"FINISHED"}:
            raise RuntimeError("Visual detail GLB export failed")
        glb, _ = assemble(glb, GLB(delta), {}, [], None)

    # Re-apply exact shipped transforms and interactions to the replacement meshes.
    for name in stools + tables:
        node = next(entry for entry in glb.doc["nodes"] if entry["name"] == name)
        node.update({key: value for key, value in original[name].items() if key != "mesh"})
    material_indices = {entry["name"]: index for index, entry in enumerate(glb.doc["materials"])}
    for names, marker, finish in (
        (stools, "Visual | Graphite aniline", "AR3 | Espresso aniline leather"),
        (tables, "Visual | Stone layout", "AR2 Bar | Polished flamed basalt"),
    ):
        meshes = {node["mesh"] for node in glb.doc["nodes"] if node["name"] in names}
        if len(meshes) != 1:
            raise ValueError("Furniture bays must retain one shared mesh per layout")
        for primitive in glb.doc["meshes"][meshes.pop()]["primitives"]:
            if primitive["material"] == material_indices[marker]:
                primitive["material"] = material_indices[finish]
    compact(glb)
    glb.doc["asset"]["generator"] = "Blender glTF + SUBLEVEL 01 WORLD-VISUAL-01"
    glb.write(args.output or args.model)
    print(f"WORLD_VISUAL_READY {len(glb.doc['nodes'])} nodes, four stools and ten side tables", flush=True)


if __name__ == "__main__":
    parser = ArgumentParser(description=__doc__)
    parser.add_argument("--model", type=Path, default=MODEL)
    parser.add_argument("--plan", type=Path, default=WORLD / "art-03/club_plan.json")
    parser.add_argument("--output", type=Path)
    build(parser.parse_args(sys.argv[sys.argv.index("--") + 1:]))
