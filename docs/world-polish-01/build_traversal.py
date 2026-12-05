"""Join SUBLEVEL 01's dance floor and terraces without moving seat anchors."""

import argparse
import json
import math
from pathlib import Path
import struct
import sys

ROOT = Path(__file__).resolve().parents[2]
sys.dont_write_bytecode = True
sys.path.insert(0, str(ROOT / "docs" / "world-art-03"))
from glb_candidate import GLB
from release_manifest import write_manifest


HEIGHT = 0.45
DECK_EDGE = 8.2
RAMP_START = 5.2
RAIL_DEPTH = 0.052
# These openings clear the hall's columns and leave the original stairs between them.
OPENINGS = [
    ("HallRamp", -3.20, 1.05),
    ("StageHallRamp", 2.17, 3.90),
]


def add_accessor(glb, values, shape, code, component_type, target):
    dimensions = {"SCALAR": 1, "VEC2": 2, "VEC3": 3}[shape]
    rows = len(values) // dimensions
    data = struct.pack("<" + str(len(values)) + code, *values)
    glb.data.extend(b"\0" * (-len(glb.data) % 4))
    views = glb.doc["bufferViews"]
    accessors = glb.doc["accessors"]
    accessor = {
        "bufferView": len(views), "componentType": component_type,
        "count": rows, "type": shape,
    }
    if target == 34962 and shape == "VEC3":
        accessor["min"] = [min(values[index::3]) for index in range(3)]
        accessor["max"] = [max(values[index::3]) for index in range(3)]
    views.append({
        "buffer": 0, "byteOffset": len(glb.data), "byteLength": len(data), "target": target,
    })
    glb.data.extend(data)
    accessors.append(accessor)
    return len(accessors) - 1


def gltf_point(point):
    x, y, z = point
    return x, z, -y


def face_normal(points):
    origin, end, side = points[:3]
    ax, ay, az = (b - a for a, b in zip(origin, end))
    bx, by, bz = (b - a for a, b in zip(origin, side))
    normal = (ay * bz - az * by, az * bx - ax * bz, ax * by - ay * bx)
    length = math.hypot(*normal)
    return tuple(value / length for value in normal) if length > 1e-9 else None


def primitive(glb, faces, material):
    positions, normals, uvs, indices = [], [], [], []
    for face in faces:
        points = list(dict.fromkeys(gltf_point(point) for point in face))
        if len(points) < 3:
            continue
        normal = face_normal(points)
        if normal is None:
            continue
        start = len(positions) // 3
        for x, y, z in points:
            positions.extend((x, y, z))
            normals.extend(normal)
            uvs.extend((x * .35, (-z if abs(normal[1]) > .5 else y) * .35))
        for i in range(1, len(points) - 1):
            indices.extend((start, start + i, start + i + 1))
    return {
        "attributes": {
            "POSITION": add_accessor(glb, positions, "VEC3", "f", 5126, 34962),
            "NORMAL": add_accessor(glb, normals, "VEC3", "f", 5126, 34962),
            "TEXCOORD_0": add_accessor(glb, uvs, "VEC2", "f", 5126, 34962),
        },
        "indices": add_accessor(glb, indices, "SCALAR", "H", 5123, 34963),
        "material": material,
    }


def add_mesh(glb, name, groups, extras=None):
    doc = glb.doc
    materials = {item["name"]: i for i, item in enumerate(doc["materials"])}
    mesh = {
        "name": name,
        "primitives": [primitive(glb, faces, materials[material])
                       for material, faces in groups.items() if faces],
    }
    node = {"name": name, "mesh": len(doc["meshes"])}
    if extras:
        node["extras"] = extras
    doc["meshes"].append(mesh)
    doc["scenes"][doc["scene"]]["nodes"].append(len(doc["nodes"]))
    doc["nodes"].append(node)


def solid(x0, y0, x1, y1, bottom, left, right):
    a, b, c, d = [(x0, y0, left), (x1, y0, right), (x1, y1, right), (x0, y1, left)]
    e, f, g, h = [(x0, y0, bottom), (x1, y0, bottom), (x1, y1, bottom), (x0, y1, bottom)]
    return [  # One upper surface and five outward-facing sides.
        (a, b, c, d), (h, g, f, e), (e, f, b, a), (f, g, c, b),
        (g, h, d, c), (h, e, a, d),
    ]


def signed_bounds(side, start, end):
    return sorted((side * start, side * end))


def ramp(blend, glb, plan, side, name, y0, y1):
    x0, x1 = signed_bounds(side, RAMP_START, DECK_EDGE)
    z0, z1 = (HEIGHT, 0) if side < 0 else (0, HEIGHT)
    bounds = [x0, y0, x1, y1]
    props = {"plan_id": name, "walk_surface_id": name, "kind": "ramp", "public": True}
    faces = solid(*bounds, 0, z0, z1)
    add_mesh(glb, f"Walk_{name}", {
        "ART | Honed charcoal slab": faces[:1],
        "ART | Board-formed concrete": faces[2:],
    }, props)
    plan["walk_surfaces"].append({
        "id": name, "bounds": bounds, "z0": z0, "z1": z1,
        "axis": "x", "kind": "ramp", "public": True,
    })
    y = round((y0 + y1) / 2, 3)
    plan["routes"].append({
        "id": name, "width": round(y1 - y0 - RAIL_DEPTH, 3),
        "points": [[side * 4.75, y, 0], [side * RAMP_START, y, 0],
                   [side * DECK_EDGE, y, HEIGHT], [side * 9, y, HEIGHT]],
        "purpose": "중앙홀 ↔ 측면 라운지 횡단 경사로",
    })
    # Bronze inset and a warm edge detail mark the lower ramp transition.
    lo, hi = signed_bounds(side, RAMP_START + 0.005, RAMP_START + 0.052)
    left = (abs(lo) - RAMP_START) * HEIGHT / (DECK_EDGE - RAMP_START)
    right = (abs(hi) - RAMP_START) * HEIGHT / (DECK_EDGE - RAMP_START)
    for margin, material in ((.10, "ART | Burnished stair nosing"), (.60, "AR3 | Recessed frosted amber")):
        offset = .004 if margin < .5 else .007
        faces = solid(lo, y0 + margin, hi, y1 - margin, 0, left + offset, right + offset)
        blend[material].extend(faces[:1])


def rail(groups, glb, plan, name, x0, y0, x1, y1, bottom, left, right):
    faces = solid(x0, y0, x1, y1, bottom, left, right)
    props = {"plan_id": name, "collision_id": name, "kind": "architecture"}
    add_mesh(glb, f"Collider_{name}", {"Steel": faces}, props)
    plan["collision_boxes"].append({
        "id": name, "min": [x0, y0, bottom], "max": [x1, y1, max(left, right)],
        "kind": "architecture",
    })
    groups["AR2 Entry | Blackened guard steel"].extend(faces)
    # A lighter strip is inset into the upper face and follows its slope.
    trim = .006
    cap = solid(x0 + trim, y0 + trim, x1 - trim, y1 - trim, bottom, left + .001, right + .001)
    groups["AR2 Entry | Champagne brass edge"].extend(cap[:1])


def lounge(glb, plan, label, side):
    trim_groups = {
        "ART | Burnished stair nosing": [], "AR3 | Recessed frosted amber": [],
    }
    guards = {
        "AR2 Entry | Blackened guard steel": [], "AR2 Entry | Champagne brass edge": [],
    }
    for ramp_id, low, high in OPENINGS:
        ramp(trim_groups, glb, plan, side, label + ramp_id, low, high)
        x0, x1 = signed_bounds(side, 6.31, DECK_EDGE)
        left, right = (HEIGHT + .65, .82) if side < 0 else (.82, HEIGHT + .65)
        for end, y in (("Front", low), ("Rear", high)):
            rail(guards, glb, plan, f"{label}{ramp_id}{end}Guard",
                 x0, round(y - RAIL_DEPTH / 2, 3), x1, round(y + RAIL_DEPTH / 2, 3),
                 0, left, right)
    # The split inner edge and deck end mark where a user cannot step directly off.
    x0, x1 = signed_bounds(side, DECK_EDGE, DECK_EDGE + RAIL_DEPTH)
    for index, (low, high, bottom) in enumerate((
        (-9.35, -5.1, .095), (-5.1, -3.2, .45), (1.05, 2.17, .45), (5.70, 8.1, .45),
    ), 1):
        rail(guards, glb, plan, f"{label}TerraceEdge{index}",
             x0, low, x1, high, bottom, 1.10, 1.10)
    x0, x1 = signed_bounds(side, 7.15, DECK_EDGE)
    rail(guards, glb, plan, f"{label}StairRearGuard",
         x0, 5.70 - RAIL_DEPTH / 2, x1, 5.70 + RAIL_DEPTH / 2, 0, .90, .90)
    x0, x1 = signed_bounds(side, DECK_EDGE, 11.8)
    rail(guards, glb, plan, f"{label}TerraceRearGuard",
         x0, 8.10 - RAIL_DEPTH, x1, 8.10, .45, 1.10, 1.10)
    x0, x1 = signed_bounds(side, 9.80, 11.80)
    rail(guards, glb, plan, f"{label}TerraceFrontGuard",
         x0, -10.50, x1, -10.50 + RAIL_DEPTH, .45, 1.10, 1.10)
    add_mesh(glb, f"Polish_LoungeGuard_{label}", guards)
    for x, height in ((7.15, .15), (7.50, .30), (7.85, .45)):
        x0, x1 = signed_bounds(side, x + .008, x + .051)
        top = height + .004
        trim_groups["ART | Burnished stair nosing"].extend(solid(x0, 4.0, x1, 5.60, height, top, top)[:1])
        x0, x1 = signed_bounds(side, x + .013, x + .028)
        top = height + .007
        trim_groups["AR3 | Recessed frosted amber"].extend(solid(x0, 4.22, x1, 5.38, height, top, top)[:1])
    add_mesh(glb, f"Polish_LoungeNosing_{label}", trim_groups, {"visual_only": True})


def bar_and_access(glb, plan):
    guards = {
        "AR2 Entry | Blackened guard steel": [], "AR2 Entry | Champagne brass edge": [],
    }
    # The 0.358 m gap is enclosed at both ends and reads as a back-bar display recess.
    for label, center in (("Front", -15.32), ("Rear", -10.80)):
        rail(guards, glb, plan, f"BarDisplay{label}",
             11.12, center - .039, 11.47, center + .039, 0, .89, .89)
    add_mesh(glb, "Polish_BarDisplayScreens", guards)
    access = []
    for x in tuple(range(-6, 7)):
        access.extend(solid(x - .30, 6.22, x + .30, 6.28, 0, .008, .008)[:1])
    for side in (-1, 1):
        for x in (7.34, 7.78):
            x0, x1 = signed_bounds(side, x - .13, x + .13)
            access.extend(solid(x0, 8.51, x1, 8.57, 0, .008, .008)[:1])
    add_mesh(glb, "Polish_ArtistAndStaffThresholds", {"Stage Violet Indicator": access},
             {"visual_only": True})


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--source-model", type=Path)
    parser.add_argument("--source-plan", type=Path)
    parser.add_argument("--output-model", type=Path)
    parser.add_argument("--output-plan", type=Path)
    args = parser.parse_args()
    world = ROOT / "public" / "world"
    model = world / "underground_club_art_03.glb"
    plan_path = world / "art-03" / "club_plan.json"
    glb = GLB(args.source_model or model)
    plan = json.loads((args.source_plan or plan_path).read_bytes())
    if any(item["id"].endswith("HallRamp") for item in plan["walk_surfaces"]):
        raise ValueError("Use the original ART-03 model and plan as source files.")
    for side, label in ((-1, "West"), (1, "East")):
        lounge(glb, plan, label, side)
    bar_and_access(glb, plan)
    # Keep the circulation waypoints below the sloped aprons while retaining the loop.
    route = next(item for item in plan["routes"] if item["id"] == "DanceLoop")
    for point in route["points"]:
        if abs(point[0]) == 6:
            point[0] = math.copysign(4.75, point[0])
    glb.write(args.output_model or model)
    (args.output_plan or plan_path).write_text(
        json.dumps(plan, ensure_ascii=False, indent=2) + "\n", encoding="utf-8", newline="\n",
    )
    if not args.output_model and not args.output_plan:
        write_manifest(world)


if __name__ == "__main__":
    main()
