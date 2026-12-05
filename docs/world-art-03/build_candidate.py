"""Build a review candidate from the deployed SUBLEVEL 01 GLB and plan."""

import json
import sys
from math import atan2, pi, sin, cos
from pathlib import Path

import bpy
import numpy as np

HERE = Path(__file__).resolve().parent
ROOT = Path(sys.argv[sys.argv.index("--") + 1]).resolve()
WORLD = ROOT / "public" / "world"
OUT = WORLD / "art-03"
sys.dont_write_bytecode = True
sys.path[:0] = [str(ROOT / "docs" / path) for path in ("world-art-01", "world-art-02")]
from stage_assets import Batch, pbr
from lounge_assets import Furnish, mapped_finish, mesh_from, world_point
from art_surfaces import field

sys.path.insert(0, str(HERE))
from glb_candidate import GLB, assemble
from release_manifest import write_manifest


def load(path):
    return json.loads(path.read_text(encoding="utf-8"))


def save(name, value):
    (OUT / name).write_text(
        json.dumps(value, indent=2, ensure_ascii=False) + "\n",
        encoding="utf-8",
        newline="\n",
    )


def gltf(point):
    x, y, z = point
    return [round(x, 5), round(z, 5), round(-y, 5)]


def center(bounds):
    return tuple((a + b) / 2 for a, b in zip(bounds["min"], bounds["max"]))


def set_bounds(proxy, position, dimensions):
    proxy["min"] = [round(v - span / 2, 5) for v, span in zip(position, dimensions)]
    proxy["max"] = [round(v + span / 2, 5) for v, span in zip(position, dimensions)]


def material_palette():
    rng = np.random.default_rng(41203)
    grain = field(rng, 128, 56, 61)
    clouds = field(rng, 128, 6, 5)
    leather_color = np.array((0.394, 0.291, 0.229)) + (0.014 * grain + 0.012 * clouds)[..., None]
    leather = mapped_finish("AR3 | Espresso aniline leather", (0.125, 0.068, 0.041),
                            leather_color, 0.12 * grain + 0.08 * clouds, 0.58)
    return {
        "Leather": leather,
        "Seam": pbr("AR3 | Saddle welt", (0.223, 0.121, 0.065), 0, 0.67),
        "Metal": pbr("AR3 | Graphite powdercoat", (0.074, 0.073, 0.081), 0.26, 0.48),
        "Bronze": pbr("AR3 | Satin champagne bronze", (0.32, 0.185, 0.088), 0.55, 0.39),
        "Stone": pbr("AR3 | Honed ash-colored stone", (0.146, 0.131, 0.122), 0.05, 0.54),
        "Wood": pbr("AR3 | Smoked walnut", (0.154, 0.073, 0.042), 0, 0.59),
        "Amber": pbr("AR3 | Recessed frosted amber", (0.83, 0.38, 0.09), 0, 0.55, 1.15),
        "Teal": pbr("AR3 | Recessed aqua lens", (0.04, 0.52, 0.54), 0, 0.5, 0.7),
        "Glass": pbr("AR3 | Thick tinted bottle glass", (0.18, 0.32, 0.24), 0.28, 0.29),
        "Paper": pbr("AR3 | Uncoated amber label", (0.54, 0.32, 0.12), 0, 0.66),
    }


def make_sofa(group, materials, identifier, width, depth, count, *, curve_size=0):
    sofa = Furnish(group, materials, identifier)
    side_width = 0.13 if count == 2 else 0.16
    padding_depth = 0.50 if depth < 0.8 else 0.55
    height = 0.91 if depth > 0.8 else 0.86
    pitch = (width - side_width * 2) / count

    def curve(x):
        return curve_size * (2 * x / width) ** 2

    sofa.softened((0, -0.025, 0.075), (width - 0.10, depth - 0.11, 0.15), "Metal", 0.035)
    sofa.upholstered((0, 0, 0.127), (width, depth, 0.194), "Leather", 0.065, bow=curve)
    sofa.upholstered((0, -depth / 2 + 0.105, 0.31), (width - 0.09, 0.20, height - 0.31),
                     "Leather", 0.052, lean=-0.035, bow=curve)
    anchors = []
    for index in range(count):
        x = -width / 2 + side_width + (index + 0.5) * pitch
        y = depth / 2 - padding_depth / 2
        sofa.upholstered((x, y, 0.31), (pitch - 0.022, padding_depth, 0.14),
                         "Leather", 0.064, bow=curve)
        sofa.upholstered((x, y - padding_depth / 2 - 0.032, 0.42),
                         (pitch - 0.029, 0.145, height - 0.47),
                         "Leather", 0.047, lean=-0.060, bow=curve)
        x0 = x - pitch / 2 + 0.04
        x1 = x + pitch / 2 - 0.04
        lip = y + padding_depth / 2 - 0.014
        sofa.beam((x0, lip + curve(x0), 0.407), (x1, lip + curve(x1), 0.407), 0.005, "Seam")
        anchors.append((x, y + curve(x), 0.45))
    for sign in (-1, 1):
        x = sign * (width / 2 - side_width / 2)
        sofa.upholstered((x, -0.018, 0.26), (side_width, depth - 0.11, 0.37),
                         "Leather", 0.038, bow=curve)
    return mesh_from(sofa), anchors


def make_table(group, materials, name, width, depth, oval):
    table = Furnish(group, materials, name)
    table.tabletop(width, depth, 0.44, oval)
    table.profile((0, 0, 0), ((0, 0.21), (0.025, 0.22), (0.052, 0.13),
                             (0.35, 0.092), (0.39, 0.143)), "Metal", sides=20)
    table.cylinder((0, 0, 0.048), 0.134, 0.015, "Bronze", sides=20)
    return mesh_from(table)


def make_stool(group, materials):
    stool = Furnish(group, materials, "AR3 Bar stool shared mesh")
    stool.profile((0, 0, 0), ((0, 0.235), (0.020, 0.235), (0.040, 0.196),
                             (0.050, 0.054), (0.660, 0.039), (0.674, 0.097)),
                  "Metal", sides=20)
    # Footrest runs across the seated user's shoe stance, in front of the column.
    stool.cylinder((0, 0.218, 0.294), 0.016, 0.43, "Bronze", (1, 0, 0), sides=12)
    for x in (-0.189, 0.189):
        stool.beam((x, 0.215, 0.294), (0.023 if x > 0 else -0.023, 0.015, 0.294),
                   0.031, "Metal")
        stool.beam((x, -0.118, 0.657), (x, -0.194, 0.953), 0.033, "Metal")
    stool.upholstered((0, 0, 0.654), (0.46, 0.455, 0.096), "Leather", 0.062)
    stool.upholstered((0, -0.190, 0.835), (0.422, 0.091, 0.146), "Leather", 0.026, lean=-0.016)
    return mesh_from(stool)


def make_counter(group, materials, name, origin):
    counter = Batch(group, materials, name)
    counter.softened((0, 0, 1.06), (0.72, 4.63, 0.08), "Stone", 0.022)
    counter.softened((0.145, 0, 0.481), (0.40, 4.52, 0.94), "Wood", 0.028)
    counter.softened((0.147, 0, 0.055), (0.40, 4.49, 0.11), "Metal", 0.014)
    counter.box((-0.210, 0, 1.008), (0.026, 4.32, 0.022), "Bronze")
    counter.box((-0.208, 0, 0.992), (0.012, 4.25, 0.009), "Amber")
    for index in range(36):
        y = (index - 17.5) * 0.122
        counter.box((-0.062, y, 0.528), (0.024, 0.022, 0.794), "Metal")
    for sign in (-1, 1):
        counter.softened((0.015, sign * 2.22, 0.51), (0.57, 0.10, 1.02), "Metal", 0.012)
    result = counter.make()
    result.location = origin
    return result


def make_booth(group, materials):
    booth = Batch(group, materials, "ART DJ Booth")
    booth.softened((0, 0, 0.945), (3.80, 0.91, 0.11), "Stone", 0.030)
    booth.softened((0, 0.04, 0.436), (3.60, 0.66, 0.87), "Metal", 0.040)
    booth.softened((0, -0.31, 0.441), (3.49, 0.062, 0.71), "Wood", 0.024)
    for index in range(25):
        x = (index - 12) * 0.13
        booth.box((x, -0.345, 0.447), (0.018, 0.017, 0.63), "Bronze")
    booth.box((0, -0.362, 0.816), (3.48, 0.020, 0.017), "Bronze")
    booth.box((0, -0.373, 0.797), (3.39, 0.009, 0.011), "Teal")
    obj = booth.make()
    obj.location = (0, 9.92, 0.75)
    return obj


def monitors(group, materials):
    speaker = Batch(group, materials, "AR3 Reference monitor")
    speaker.softened((0, 0, 0.171), (0.245, 0.22, 0.342), "Metal", 0.020)
    # Drivers face the performer behind the console.
    speaker.cylinder((0, 0.115, 0.114), 0.078, 0.012, "Bronze", (0, 1, 0), sides=18)
    speaker.cylinder((0, 0.122, 0.114), 0.067, 0.012, "Metal", (0, 1, 0), sides=18)
    speaker.cylinder((0, 0.115, 0.260), 0.031, 0.013, "Bronze", (0, 1, 0), sides=12)
    return mesh_from(speaker)


def add_node(group, name, mesh, point, angle=0):
    obj = bpy.data.objects.new(name, mesh)
    group.objects.link(obj)
    obj.location = point
    obj.rotation_euler.z = angle
    return obj


def seat_record(name, kind, collider, point, facing, approach, exit_position, **details):
    return {
        "seatId": name, "seatType": kind, "collisionId": collider, "position": gltf(point),
        "rotation": round(atan2(facing[0], -facing[1]), 6),
        "approachPosition": gltf(approach), "exitPosition": gltf(exit_position),
        "animationType": "seated-bar-high" if kind == "bar-stool" else "seated-sofa",
        **details,
    }


def build():
    OUT.mkdir(parents=True, exist_ok=True)
    bpy.ops.wm.read_factory_settings(use_empty=True)
    group = bpy.context.scene.collection
    materials = material_palette()
    plan = load(WORLD / "club_plan.json")
    bounds = {item["id"]: item for item in plan["collision_boxes"]}
    source = GLB(WORLD / "underground_club_baked.glb")
    seats = []
    changes = {}
    rear_x = (-10.78 + -5.86) / 2
    front_layout = [
        ("FrontLoungeRear", (rear_x, -14.83, 0), 0, 4.92, 0.96, 5, 0.045),
        ("FrontLoungeEnd", (-10.865, -13.17, 0), -pi / 2, 2.14, 0.91, 2, 0.025),
    ]
    side_mesh, side_anchors = make_sofa(group, materials, "AR3 Side sofa shared", 2.02, 0.71, 2)
    layouts = list(front_layout)
    for side, sign in (("West", -1), ("East", 1)):
        for index in range(1, 6):
            identifier = f"{side}Sofa{index}"
            x, y, _ = center(bounds[identifier])
            layouts.append((identifier, (x, y, 0.45), sign * pi / 2, 2.02, 0.71, 2, 0))
    for identifier, origin, angle, width, depth, count, curve in layouts:
        if identifier.startswith("Front"):
            mesh, anchors = make_sofa(group, materials, f"AR3 {identifier}", width, depth, count,
                                      curve_size=curve)
        else:
            mesh, anchors = side_mesh, side_anchors
        add_node(group, f"AR2 {identifier}", mesh, origin, angle)
        height = 0.91 if identifier.startswith("Front") else 0.86
        horizontal = (depth + curve, width) if abs(angle) > 0.01 else (width, depth + curve)
        proxy_offset = (-0.5 * curve * sin(angle), 0.5 * curve * cos(angle), height / 2)
        set_bounds(bounds[identifier], tuple(a + b for a, b in zip(origin, proxy_offset)), (*horizontal, height))
        facing = (-sin(angle), cos(angle))
        for index, (x, y, z) in enumerate(anchors):
            point = world_point(origin, angle, (x, y, z))
            if identifier == "FrontLoungeRear":
                approach = (max(point[0], -9.99), -13.93, 0)
                exit_position = (max(point[0], -9.99) + 0.055, -13.90, 0)
            elif identifier == "FrontLoungeEnd":
                approach = (-9.96, point[1], 0)
                exit_position = (-9.94, point[1] + 0.07, 0)
            else:
                side = -1 if origin[0] < 0 else 1
                approach = (side * 10.63, point[1], 0.45)
                exit_position = (side * 10.60, point[1], 0.45)
            seats.append(seat_record(f"{identifier}-{index+1:02}", "sofa", identifier, point,
                                     facing, approach, exit_position,
                                     seatHeight=0.45, supportHeight=origin[2]))

    table = make_table(group, materials, "AR3 Front oval table", 2.15, 0.95, True)
    front_origin = (-8.505, -13.005, 0)
    add_node(group, "AR2 Front Oval Coffee Table", table, front_origin)
    set_bounds(bounds["FrontLoungeTable"], (*front_origin[:2], 0.22), (2.15, 0.95, 0.44))
    changes["AR2 Front Side Console Rubber Plant"] = {
        "translation": gltf((-9.26, -12.96, 0.44)),
        "extras": {"ar2_decor_for": "FrontLoungeTable"},
    }
    for name in ("AR2 Lamp FrontLoungeTable", "AR2 Front Table Plant"):
        changes[name] = {"shift": (0, -0.04, -0.26)}

    table = make_table(group, materials, "AR3 Side table shared", 0.94, 0.52, False)
    for side, sign in (("West", -1), ("East", 1)):
        for index in range(1, 6):
            identifier = f"{side}Table{index}"
            _, y, _ = center(bounds[identifier])
            offset = 1.35 if index < 5 else -1.35
            origin = (sign * 10.43, y + offset, 0.45)
            add_node(group, f"AR2 {identifier}", table, origin, sign * pi / 2)
            set_bounds(bounds[identifier], (*origin[:2], 0.67), (0.52, 0.94, 0.44))
            for name in (f"AR2 Lamp {identifier}", f"AR2 {side} Table Plant {index}"):
                changes[name] = {"shift": (-sign * 0.025, -0.04, -offset)}

    stool = make_stool(group, materials)
    for index in range(1, 5):
        identifier = f"BarStool{index}"
        _, y, _ = center(bounds[identifier])
        x = 10.106
        add_node(group, f"AR2 Bar | Stool {index} finished asset", stool, (x, y, 0), -pi / 2)
        set_bounds(bounds[identifier], (x, y, 0.4905), (0.50, 0.48, 0.981))
        seats.append(seat_record(f"{identifier}-01", "bar-stool", identifier, (x, y, 0.75),
                                 (1, 0), (9.48, y - 0.03, 0), (9.47, y + 0.08, 0),
                                 seatHeight=0.75, supportHeight=0.31,
                                 footrestPosition=gltf((x + 0.218, y, 0.31))))
    make_counter(group, materials, "AR2 Bar | Counter cabinet and stone worktop", (10.76, -13.055, 0))
    set_bounds(bounds["BarCounter"], (10.76, -13.055, 0.55), (0.72, 4.63, 1.10))
    changes["AR2 Bar | Grouped counter service items and lamps"] = {"shift": (0, -0.02, 0)}
    booth = make_booth(group, materials)
    booth["related_collision_id"] = "DJBooth"
    booth_proxy = {"id": "DJBooth", "kind": "furniture",
                   "min": [-1.90, 9.465, 0.75], "max": [1.90, 10.375, 1.75]}
    plan["collision_boxes"].append(booth_proxy)
    speaker = monitors(group, materials)
    for sign, side in ((-1, "L"), (1, "R")):
        add_node(group, f"AR3 Monitor {side}", speaker, (sign * 1.64, 9.78, 1.75), -sign * 0.18)
    changes["ART Decks and Mixer"] = {"shift": (0, -0.173, -0.10)}
    controls = [
        ("stage.led.wall", "ART LED Display"),
        ("stage.light.media-cyan", "ART LED cyan spill"),
        ("stage.light.media-violet", "ART LED violet spill"),
        *[(f"stage.light.spot-{i:02}", f"ART Show {'UV' if i % 2 else 'Aqua'} {i:02}") for i in range(1, 8)],
        ("stage.dj.console", "ART Decks and Mixer"),
        ("stage.dj.monitor-l", "AR3 Monitor L"),
        ("stage.dj.monitor-r", "AR3 Monitor R"),
    ]
    for control_id, name in controls:
        changes.setdefault(name, {})["controlId"] = control_id

    delta_path = OUT / ".world-art-03-delta.glb"
    result = bpy.ops.export_scene.gltf(filepath=str(delta_path), export_format="GLB", export_extras=True,
                                       export_animations=False, export_cameras=False)
    if result != {"FINISHED"}:
        raise RuntimeError("Blender glTF export failed")
    delta = GLB(delta_path)
    delta_path.unlink()
    old_plan = load(WORLD / "club_plan.json")
    changed_bounds = [(old, bounds[old["id"]]) for old in old_plan["collision_boxes"] if old != bounds[old["id"]]]
    template = next(item for item in old_plan["collision_boxes"] if item["id"] == "BarCounter")
    candidate, replaced = assemble(source, delta, changes, changed_bounds, (template, booth_proxy))
    target = WORLD / "underground_club_art_03.glb"
    candidate.write(target)
    save("club_plan.json", plan)
    bake = load(WORLD / "house-bake.json")
    bake["optimizedGlb"] = target.name
    original_receivers = set(bake["receiverNodes"])
    bake["receiverNodes"] = [name for name in bake["receiverNodes"] if name not in replaced]
    bake["receiverZones"]["bar"] -= sum("AR2 Bar" in name and name in original_receivers for name in replaced)
    bake["receiverZones"]["lounge"] -= sum("Front" in name and name in original_receivers for name in replaced)
    retained = set(bake["receiverNodes"])
    receiver_primitives = [primitive for node in candidate.doc["nodes"] if node["name"] in retained
                           for primitive in candidate.doc["meshes"][node["mesh"]]["primitives"]
                           if "TEXCOORD_1" in primitive["attributes"]]
    bake["primitiveCount"] = len(receiver_primitives)
    bake["receiverTriangles"] = sum(candidate.doc["accessors"][item["indices"]]["count"] // 3
                                    for item in receiver_primitives)
    bake["glbOriginalBinaryUnchanged"] = False
    bake["retainedReceiverTextureCoordinatesUnchanged"] = True
    save("house-bake.json", bake)
    save("seat-anchors.json", {
        "schemaVersion": 1,
        "space": "glTF world; meters; x right, y up, z toward entrance",
        "positionMeaning": "Seat cushion top center; add the pose-specific pelvis offset.",
        "rotationMeaning": "Yaw in radians about +Y with +Z forward at zero.",
        "seats": seats,
    })
    by_name = {node["name"]: node for node in candidate.doc["nodes"]}
    save("stage-controls.json", {
        "schemaVersion": 1,
        "space": "glTF world; meters; x right, y up, z toward entrance",
        "performerPosition": gltf((0, 10.91, 0.75)),
        "performerFacing": [0, 0, 1],
        "performerWorkAreaDepth": 1.29,
        "controlPoints": [
            {"objectId": key, "node": name, "position": by_name[name].get("translation", [0, 0, 0]),
             "rotationQuaternion": by_name[name].get("rotation", [0, 0, 0, 1])}
            for key, name in controls
        ],
    })
    write_manifest(WORLD)
    print(f"WORLD_ART_03_READY {len(seats)} seats, {len(changed_bounds)} revised furniture proxies and a DJ booth proxy, {len(original_receivers & replaced)} retired receivers")


if __name__ == "__main__":
    build()
