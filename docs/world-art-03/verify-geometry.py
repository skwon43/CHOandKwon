"""Compare exported venue navigation and check authored seat geometry in Blender."""

import argparse
import hashlib
import json
import math
import sys
from pathlib import Path

import bpy
from mathutils import Vector

sys.path.insert(0, str(Path(__file__).resolve().parents[1] / "world-01-b"))
from verify_movement import (
    Bounds,
    floor_hit,
    object_triangles,
    obstacle_distance,
    rounded,
    verify_route,
)

POSITION_TOLERANCE = 0.035
PROXY_TOLERANCE = 0.002
UP = Vector((0.0, 0.0, 1.0))
SEAT_TYPES = {"sofa", "bar-stool"}


def read_json(path):
    return json.loads(path.read_text(encoding="utf-8"))


def blender_point(gltf_point):
    x, height, away_from_stage = gltf_point
    return Vector((x, -away_from_stage, height))


def ancestry(obj):
    while obj is not None:
        yield obj
        obj = obj.parent


def physical_mesh(obj):
    return obj.type == "MESH" and not any(
        parent.name.startswith(("Collider_", "Marker_"))
        or parent.get("visual_only")
        or "art_beam_length" in parent
        for parent in ancestry(obj)
    )


def geometry_fingerprint(obj):
    """Fingerprint world-space triangle corners independently of index order."""
    mesh = obj.data
    mesh.calc_loop_triangles()
    corners = [
        tuple(round(float(value) * 10000) for value in obj.matrix_world @ vertex.co)
        for vertex in mesh.vertices
    ]
    triangles = sorted(tuple(sorted(corners[index] for index in tri.vertices))
                       for tri in mesh.loop_triangles)
    return hashlib.sha256(repr(triangles).encode("ascii")).hexdigest()


def get_tagged_objects(objects, tag):
    result = {}
    for obj in objects:
        if tag not in obj:
            continue
        value = obj[tag]
        if value in result:
            raise ValueError(f"Duplicate {tag}: {value}")
        result[value] = obj
    return result


def verify_proxy_bounds(plan, blockers):
    plan_boxes = {box["id"]: box for box in plan["collision_boxes"]}
    discrepancies = {}
    for id in sorted(set(blockers) | set(plan_boxes)):
        if id not in blockers or id not in plan_boxes:
            discrepancies[id] = "Missing from GLB" if id not in blockers else "Missing from plan"
            continue
        actual = blockers[id]
        expected = plan_boxes[id]
        difference = max(abs(a - b) for a, b in zip(
            (*actual.minimum, *actual.maximum), (*expected["min"], *expected["max"])
        ))
        if difference > PROXY_TOLERANCE:
            discrepancies[id] = rounded(difference)
    return discrepancies


def numeric_vector(seat, key):
    values = seat[key]
    if not isinstance(values, list) or len(values) != 3 or not all(
        type(value) in (int, float) and math.isfinite(value) for value in values
    ):
        raise ValueError(f"{seat['seatId']} has an invalid {key}")
    return blender_point(values)


def verify_standing(point, plan, public_floor_tree, visual_tree, owners, blockers):
    hit, _ = floor_hit(public_floor_tree, point, POSITION_TOLERANCE)
    avatar = plan["avatar"]
    radius = avatar["radius"]
    distances = [
        (obstacle_distance(point, point, box, avatar["height"]), id)
        for id, box in blockers.items()
    ]
    clearance, closest = min(distances)
    intersections = set()
    for height in (0.08, 0.25, 0.5, 0.95, 1.38, avatar["height"] - 0.03):
        origin = point + height * UP
        for index in range(12):
            angle = index * math.pi / 6
            direction = Vector((math.cos(angle), math.sin(angle), 0))
            _, _, hit_index, _ = visual_tree.ray_cast(origin, direction, radius - 0.003)
            if hit_index is not None:
                intersections.add(owners[hit_index])
    return {
        "floor_error_m": None if hit is None else rounded(abs(hit.z - point.z)),
        "proxy_radius_clearance_m": rounded(clearance),
        "nearest_proxy": closest,
        "visual_intersections": sorted(intersections),
        "pass": hit is not None and clearance >= radius - PROXY_TOLERANCE and not intersections,
    }


def verify_seat(seat, plan, public_floor_tree, visual_tree, owners, blockers, objects):
    id = seat["seatId"]
    if not isinstance(id, str) or not id.strip():
        raise ValueError("Empty or invalid seat ID")
    if seat["seatType"] not in SEAT_TYPES:
        raise ValueError(f"{id} has unsupported seatType {seat['seatType']!r}")
    animation = seat["animationType"]
    if not isinstance(animation, str) or not animation.strip():
        raise ValueError(f"{id} has no animationType")
    rotation = seat["rotation"]
    if type(rotation) not in (int, float) or not math.isfinite(rotation):
        raise ValueError(f"{id} rotation must be a finite yaw")
    position = numeric_vector(seat, "position")
    approach = numeric_vector(seat, "approachPosition")
    exit = numeric_vector(seat, "exitPosition")
    cushion, hit_index = floor_hit(visual_tree, position, POSITION_TOLERANCE)
    floor = public_floor_tree.ray_cast(position, -UP, 1.1)[0]
    top_height = None if floor is None else position.z - floor.z
    low, high = (0.39, 0.52) if seat["seatType"] == "sofa" else (0.68, 0.85)
    cushion_name = None if hit_index is None else owners[hit_index]
    expected_proxy = seat.get("collisionId")
    actual_proxies = [] if cushion_name is None else [
        obj["related_collision_id"]
        for obj in ancestry(objects[cushion_name])
        if "related_collision_id" in obj
    ]
    cushion_matches = (
        cushion is not None and top_height is not None and low <= top_height <= high
        and expected_proxy in blockers and expected_proxy in actual_proxies
    )
    approach_result = verify_standing(approach, plan, public_floor_tree, visual_tree, owners, blockers)
    exit_result = verify_standing(exit, plan, public_floor_tree, visual_tree, owners, blockers)
    return {
        "seat_type": seat["seatType"],
        "cushion_mesh": cushion_name,
        "expected_proxy": expected_proxy,
        "cushion_proxies": actual_proxies,
        "cushion_error_m": None if cushion is None else rounded(abs(cushion.z - position.z)),
        "seat_height_m": None if top_height is None else rounded(top_height),
        "approach": approach_result,
        "exit": exit_result,
        "pass": cushion_matches and approach_result["pass"] and exit_result["pass"],
    }


def verify_performer(stage_controls, plan, support, visual_tree, owners, blockers, objects, depsgraph):
    point = blender_point(stage_controls["performerPosition"])
    floor_tree, _ = object_triangles(support.values(), depsgraph)
    performer_blockers = {
        box["id"]: blockers[box["id"]]
        for box in plan["collision_boxes"] if box["kind"] != "access"
    }
    stand = verify_standing(point, plan, floor_tree, visual_tree, owners, performer_blockers)
    paths = {}
    for side, sign in (("West", -1), ("East", 1)):
        route = {
            "id": f"DJ{side}",
            "purpose": "Performer landing to DJ controls",
            "width": 0.65,
            "points": [
                [sign * 5.7, 7.85, point.z],
                [sign * 4.45, 7.85, point.z],
                [sign * 4.45, point.y, point.z],
                list(point),
            ],
        }
        paths[side] = verify_route(route, performer_blockers, floor_tree, visual_tree, owners, plan["avatar"])
    controls = {}
    for control in stage_controls["controlPoints"]:
        obj = objects.get(control["node"])
        controls[control["objectId"]] = bool(
            obj and obj.get("objectId") == control["objectId"]
            and (obj.matrix_world.translation - blender_point(control["position"])).length <= PROXY_TOLERANCE
        )
    return {
        "standing": stand,
        "landing_paths": paths,
        "control_nodes": controls,
        "pass": stand["pass"] and all(controls.values()) and all(path["pass"] for path in paths.values()),
    }


def read_asset(path, plan, seats=None, stage_controls=None):
    bpy.ops.wm.read_factory_settings(use_empty=True)
    result = bpy.ops.import_scene.gltf(filepath=str(path))
    if "FINISHED" not in result:
        raise RuntimeError(f"Could not import {path}")
    objects = bpy.context.scene.objects
    depsgraph = bpy.context.evaluated_depsgraph_get()
    support = get_tagged_objects(objects, "walk_surface_id")
    public_support = [support[entry["id"]] for entry in plan["walk_surfaces"] if entry["public"]]
    public_floor_tree, _ = object_triangles(public_support, depsgraph)
    visual_tree, owners = object_triangles((obj for obj in objects if physical_mesh(obj)), depsgraph)
    collision = get_tagged_objects(objects, "collision_id")
    blockers = {id: Bounds.from_object(obj) for id, obj in collision.items()}
    routes = {
        route["id"]: verify_route(route, blockers, public_floor_tree, visual_tree, owners, plan["avatar"])
        for route in plan["routes"]
    }
    return {
        "sha256": hashlib.sha256(path.read_bytes()).hexdigest(),
        "walk_surface_fingerprints": {id: geometry_fingerprint(obj) for id, obj in support.items()},
        "collider_count": len(blockers),
        "proxy_plan_discrepancies": verify_proxy_bounds(plan, blockers),
        "routes": routes,
        "performer": None if stage_controls is None else verify_performer(
            stage_controls, plan, support, visual_tree, owners, blockers, objects, depsgraph
        ),
        "seats": {} if seats is None else {
            seat["seatId"]: verify_seat(seat, plan, public_floor_tree, visual_tree, owners, blockers, objects)
            for seat in seats
        },
    }


def geometry_preserved(before, after):
    before_routes = before["routes"]
    after_routes = after["routes"]
    collisions = {
        id: sorted(set(route["visible_geometry_intersections"]) -
                   set(before_routes[id]["visible_geometry_intersections"]))
        for id, route in after_routes.items()
    }
    return {
        "walk_surface_triangles_preserved": before["walk_surface_fingerprints"] ==
                                            after["walk_surface_fingerprints"],
        "proxy_bounds_match_candidate_plan": not after["proxy_plan_discrepancies"],
        "all_candidate_public_routes_pass": all(route["pass"] for route in after_routes.values()),
        "no_new_route_geometry_intersections": not any(collisions.values()),
        "no_lost_route_support_samples": all(
            route["missing_support_count"] <= before_routes[id]["missing_support_count"]
            for id, route in after_routes.items()
        ),
        "no_reduced_proxy_clearance_beyond_tolerance": all(
            route["collider_limited_clear_width_m"] + POSITION_TOLERANCE >=
            min(route["required_clear_width_m"], before_routes[id]["collider_limited_clear_width_m"])
            for id, route in after_routes.items()
        ),
    }, {id: items for id, items in collisions.items() if items}


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    for key in ("baseline", "candidate", "plan", "candidate-plan", "seats", "output"):
        parser.add_argument(f"--{key}", type=Path, required=key != "candidate-plan")
    parser.add_argument("--stage-controls", type=Path)
    args = parser.parse_args(sys.argv[sys.argv.index("--") + 1:])
    plan = read_json(args.plan)
    candidate_plan = read_json(args.candidate_plan) if args.candidate_plan else plan
    seat_data = read_json(args.seats)
    seats = seat_data["seats"] if isinstance(seat_data, dict) else seat_data
    if not seats or len({seat["seatId"] for seat in seats}) != len(seats):
        raise ValueError("Expected a nonempty set of uniquely identified seats")
    before = read_asset(args.baseline.resolve(), plan)
    stage_controls = read_json(args.stage_controls) if args.stage_controls else None
    after = read_asset(args.candidate.resolve(), candidate_plan, seats, stage_controls)
    checks, intersections = geometry_preserved(before, after)
    checks["protected_plan_metadata_preserved"] = all(
        candidate_plan[key] == plan[key]
        for key in ("coordinate_system", "dimensions", "avatar", "zones", "walk_surfaces", "routes")
    ) and [box for box in candidate_plan["collision_boxes"] if box["kind"] != "furniture"] == [
        box for box in plan["collision_boxes"] if box["kind"] != "furniture"
    ]
    checks["all_seat_cushions_and_standing_anchors_pass"] = all(
        seat["pass"] for seat in after["seats"].values()
    )
    if stage_controls is not None:
        base_ids = {box["id"] for box in plan["collision_boxes"]}
        candidate_ids = {box["id"] for box in candidate_plan["collision_boxes"]}
        checks["only_dj_booth_proxy_added"] = candidate_ids - base_ids == {"DJBooth"} and base_ids <= candidate_ids
        checks["performer_workspace_and_stage_controls_pass"] = after["performer"]["pass"]
    evidence = {
        "blender_version": bpy.app.version_string,
        "scope": "Exported GLB static probes in Blender. No seated animation, browser, or network simulation.",
        "position_tolerance_m": POSITION_TOLERANCE,
        "proxy_tolerance_m": PROXY_TOLERANCE,
        "checks": checks,
        "new_route_intersections": intersections,
        "baseline": before,
        "candidate": after,
    }
    args.output.write_text(json.dumps(evidence, indent=2) + "\n", encoding="utf-8")
    fails = [check for check, passed in checks.items() if not passed]
    seats_passing = sum(seat["pass"] for seat in after["seats"].values())
    print(f"Seats {seats_passing}/{len(seats)}; checks failed: {fails or 'none'}")
    if fails:
        raise RuntimeError("Candidate geometry verification has failing checks")


if __name__ == "__main__":
    main()
