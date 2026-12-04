"""Measure route geometry and stage sight lines in the emitted Blender blockout."""

import argparse
import hashlib
import itertools
import json
import math
import sys
from dataclasses import dataclass
from pathlib import Path

import bpy
from bpy_extras.object_utils import world_to_camera_view
from mathutils import Vector
from mathutils.bvhtree import BVHTree


EPSILON = 1e-6
POINT_TOLERANCE = 0.035
SAMPLE_SPACING = 0.1
LINK_TOLERANCE = 0.075


@dataclass
class Bounds:
    minimum: Vector
    maximum: Vector

    @classmethod
    def from_object(cls, obj):
        corners = [obj.matrix_world @ Vector(corner) for corner in obj.bound_box]
        return cls(
            Vector(tuple(min(corner[axis] for corner in corners) for axis in range(3))),
            Vector(tuple(max(corner[axis] for corner in corners) for axis in range(3))),
        )

    @property
    def dimensions(self):
        return self.maximum - self.minimum


def distance_to_segment(point, start, end):
    delta = end - start
    if delta.length_squared < EPSILON:
        return (point - start).length
    t = min(1.0, max(0.0, (point - start).dot(delta) / delta.length_squared))
    return (point - (start + delta * t)).length


def clipped_interval(start, end, lower, upper):
    """Return the section of a linear interval inside one axis-aligned slab."""
    delta = end - start
    if abs(delta) < EPSILON:
        return (0.0, 1.0) if lower <= start <= upper else None
    crossing = sorted(((lower - start) / delta, (upper - start) / delta))
    enter, leave = max(0.0, crossing[0]), min(1.0, crossing[1])
    return (enter, leave) if enter <= leave else None


def distance_to_rectangle(start, end, low, high):
    x_interval = clipped_interval(start.x, end.x, low.x, high.x)
    y_interval = clipped_interval(start.y, end.y, low.y, high.y)
    if x_interval and y_interval and max(x_interval[0], y_interval[0]) <= min(x_interval[1], y_interval[1]):
        return 0.0
    corners = (Vector((x, y)) for x in (low.x, high.x) for y in (low.y, high.y))
    corner_distance = min(distance_to_segment(point, start, end) for point in corners)
    endpoint_distance = min(
        math.hypot(max(low.x - point.x, point.x - high.x, 0), max(low.y - point.y, point.y - high.y, 0))
        for point in (start, end)
    )
    return min(corner_distance, endpoint_distance)


def obstacle_distance(start, end, bounds, height):
    overlap = clipped_interval(
        start.z, end.z, bounds.minimum.z - height + EPSILON, bounds.maximum.z - EPSILON
    )
    if overlap is None:
        return math.inf
    start_xy = start.lerp(end, overlap[0]).to_2d()
    end_xy = start.lerp(end, overlap[1]).to_2d()
    return distance_to_rectangle(start_xy, end_xy, bounds.minimum.to_2d(), bounds.maximum.to_2d())


def object_triangles(objects, depsgraph):
    vertices, triangles, owners = [], [], []
    for obj in objects:
        transformed = obj.evaluated_get(depsgraph)
        mesh = transformed.to_mesh()
        try:
            mesh.calc_loop_triangles()
            offset = len(vertices)
            vertices.extend(transformed.matrix_world @ vertex.co for vertex in mesh.vertices)
            triangles.extend(tuple(offset + index for index in tri.vertices) for tri in mesh.loop_triangles)
            owners.extend([obj.name] * len(mesh.loop_triangles))
        finally:
            transformed.to_mesh_clear()
    if not triangles:
        raise ValueError("No mesh triangles found for geometry verification")
    return BVHTree.FromPolygons(vertices, triangles, all_triangles=True), owners


def floor_hit(tree, point, vertical_tolerance=POINT_TOLERANCE):
    origin = point + Vector((0, 0, vertical_tolerance))
    hit, _, index, _ = tree.ray_cast(origin, Vector((0, 0, -1)), 2 * vertical_tolerance)
    return hit, index


def rounded(number):
    return round(number, 5) if math.isfinite(number) else None


def segment_pairs(points):
    return itertools.pairwise(Vector(point) for point in points)


def route_clearance(segments, obstacles, height):
    return min(
        (obstacle_distance(start, end, bounds, height), name)
        for start, end in segments
        for name, bounds in obstacles.items()
    )


def route_support(segments, tree, width, stepped=False):
    offsets = (-width / 2 + 0.002, -width / 4, 0, width / 4, width / 2 - 0.002)
    failures = []
    total = 0
    slope = 0.0
    step_height = 0.0
    for start, end in segments:
        run = (end - start).to_2d().length
        if run <= EPSILON:
            raise ValueError("Route contains a vertical or zero-length segment")
        perpendicular = Vector((start.y - end.y, end.x - start.x, 0)).normalized()
        steps = math.ceil(run / SAMPLE_SPACING)
        for offset in offsets:
            previous = None
            for index in range(steps + 1):
                planned = start.lerp(end, index / steps) + perpendicular * offset
                hit, _ = floor_hit(tree, planned, 0.19 if stepped else POINT_TOLERANCE)
                total += 1
                if hit is None:
                    failures.append([rounded(value) for value in planned])
                    previous = None
                    continue
                if previous is not None and offset == 0:
                    slope = max(slope, abs(hit.z - previous.z) / (run / steps))
                    step_height = max(step_height, abs(hit.z - previous.z))
                previous = hit
    return {
        "support_samples": total,
        "missing_support_count": len(failures),
        "example_missing_samples_m": failures[:5],
        "measured_max_grade_percent": None if stepped else rounded(100 * slope),
        "measured_max_riser_m": rounded(step_height) if stepped else None,
    }


def visible_route_probe(segments, support_tree, visual_tree, owners, width, height, stepped):
    offsets = (-width / 2 + 0.025, 0, width / 2 - 0.025)
    heights = (0.20, height / 2, height - 0.02)
    intersections = set()
    minimum_headroom = math.inf
    for start, end in segments:
        perpendicular = Vector((start.y - end.y, end.x - start.x, 0)).normalized()
        difference = end - start
        direction = difference.normalized()
        for offset in offsets:
            origin = start + perpendicular * offset
            for elevation in heights:
                _, _, index, _ = visual_tree.ray_cast(origin + Vector((0, 0, elevation)), direction, difference.length)
                if index is not None:
                    intersections.add(owners[index])
        steps = math.ceil(difference.length / (2 * SAMPLE_SPACING))
        for index in range(steps + 1):
            planned = start.lerp(end, index / steps)
            support, _ = floor_hit(support_tree, planned, 0.19 if stepped else POINT_TOLERANCE)
            if support is None:
                continue
            origin = support + Vector((0, 0, 0.02))
            _, _, _, distance = visual_tree.ray_cast(origin, Vector((0, 0, 1)), 20)
            if distance is not None:
                minimum_headroom = min(minimum_headroom, distance + 0.02)
    return sorted(intersections), minimum_headroom


def verify_route(route, blockers, support_tree, visual_tree, owners, avatar):
    segments = list(segment_pairs(route["points"]))
    shortest, obstacle = route_clearance(segments, blockers, avatar["height"])
    width = route["width"]
    measured_width = shortest * 2
    stepped = route["id"].endswith("Steps")
    support = route_support(segments, support_tree, width, stepped)
    terrain_passes = (
        support["measured_max_riser_m"] <= avatar["max_step"] + 0.001
        if stepped else support["measured_max_grade_percent"] <= avatar["max_ramp_grade"] * 100 + 0.1
    )
    intersections, headroom = visible_route_probe(
        segments, support_tree, visual_tree, owners, width, avatar["height"], stepped
    )
    return {
        "purpose": route["purpose"],
        "length_m": rounded(sum((end - start).length for start, end in segments)),
        "required_clear_width_m": width,
        "collider_limited_clear_width_m": rounded(measured_width),
        "limiting_collider": obstacle if math.isfinite(shortest) else None,
        "avatar_diameters_across_required_width": rounded(width / (2 * avatar["radius"])),
        "visible_geometry_intersections": intersections,
        "minimum_observed_headroom_m": rounded(headroom),
        **support,
        "pass": (
            measured_width + POINT_TOLERANCE >= width
            and width >= 2 * avatar["radius"]
            and support["missing_support_count"] == 0
            and terrain_passes
            and not intersections
            and headroom >= avatar["height"]
        ),
    }


def segments_connect(start, end, other_start, other_end):
    """Test XYZ intersections, including T-junctions and collinear overlap."""
    if min(
        distance_to_segment(start, other_start, other_end),
        distance_to_segment(end, other_start, other_end),
        distance_to_segment(other_start, start, end),
        distance_to_segment(other_end, start, end),
    ) <= LINK_TOLERANCE:
        return True
    forward, other_forward = end - start, other_end - other_start
    normal = forward.cross(other_forward)
    if normal.length_squared <= EPSILON:
        return False
    difference = other_start - start
    if abs(difference.dot(normal.normalized())) > POINT_TOLERANCE:
        return False
    t = difference.cross(other_forward).dot(normal) / normal.length_squared
    u = difference.cross(forward).dot(normal) / normal.length_squared
    return 0 <= t <= 1 and 0 <= u <= 1


def connected_routes(routes, route_results):
    segments = {
        route["id"]: list(segment_pairs(route["points"]))
        for route in routes
        if route_results[route["id"]]["pass"]
    }
    adjacency = {route_id: set() for route_id in segments}
    for left, right in itertools.combinations(segments, 2):
        if any(segments_connect(a, b, c, d) for a, b in segments[left] for c, d in segments[right]):
            adjacency[left].add(right)
            adjacency[right].add(left)
    return adjacency


def reachable_routes(adjacency, entry_id):
    visited = set()
    next_routes = [entry_id] if entry_id in adjacency else []
    while next_routes:
        current = next_routes.pop()
        visited.add(current)
        next_routes.extend(adjacency[current] - visited)
    return sorted(visited)


def verify_walk_surface(surface, obj, depsgraph):
    bounds = Bounds.from_object(obj)
    low_x, low_y, high_x, high_y = surface["bounds"]
    actual_xy = [bounds.minimum.x, bounds.minimum.y, bounds.maximum.x, bounds.maximum.y]
    axis = 0 if surface["axis"] == "x" else 1
    source = Vector(((low_x + high_x) / 2, (low_y + high_y) / 2, surface["z0"]))
    destination = Vector(((low_x + high_x) / 2, (low_y + high_y) / 2, surface["z1"]))
    source[axis] = surface["bounds"][axis] + 0.01
    destination[axis] = surface["bounds"][axis + 2] - 0.01
    tree, _ = object_triangles((obj,), depsgraph)
    lower, _ = floor_hit(tree, source)
    upper, _ = floor_hit(tree, destination)
    slope = None if lower is None or upper is None else (upper.z - lower.z) / (destination[axis] - source[axis])
    expected = (surface["z1"] - surface["z0"]) / (surface["bounds"][axis + 2] - surface["bounds"][axis])
    return {
        "object": obj.name,
        "kind": surface["kind"],
        "public": surface["public"],
        "xy_m": [rounded(value) for value in actual_xy],
        "height_m_near_ends": [rounded(hit.z) if hit is not None else None for hit in (lower, upper)],
        "planned_grade_percent": rounded(expected * 100),
        "measured_grade_percent": None if slope is None else rounded(slope * 100),
        "pass": (
            slope is not None
            and abs(slope - expected) <= 0.001
            and max(abs(a - b) for a, b in zip(actual_xy, surface["bounds"])) <= POINT_TOLERANCE
        ),
    }


def sight_lines(location, visual_tree, owners, targets):
    results = {}
    for name, target in targets.items():
        position = Vector(target["position"])
        delta = position - location
        terminal_meshes = target.get("terminal_meshes", set())
        max_distance = delta.length if terminal_meshes else max(0.0, delta.length - POINT_TOLERANCE)
        _, _, face_index, distance = visual_tree.ray_cast(location, delta.normalized(), max_distance)
        first_hit = owners[face_index] if face_index is not None else None
        results[name] = {
            "target_m": [rounded(value) for value in position],
            "first_intersection": first_hit,
            "first_intersection_distance_m": None if distance is None else rounded(distance),
            "unobstructed": first_hit is None or first_hit in terminal_meshes,
        }
    return results


def camera_view(scene, camera, floor_tree, visual_tree, owners, targets):
    location = camera.matrix_world.translation
    surface, _, _, _ = floor_tree.ray_cast(location, Vector((0, 0, -1)), location.z + 2)
    results = sight_lines(location, visual_tree, owners, targets)
    for name, target in targets.items():
        in_frame = world_to_camera_view(scene, camera, Vector(target["position"]))
        results[name]["projected_xy"] = [rounded(in_frame.x), rounded(in_frame.y)]
        results[name]["in_camera_frame"] = (
            0 <= in_frame.x <= 1 and 0 <= in_frame.y <= 1 and in_frame.z > 0
        )
    return {
        "actual_position_m": [rounded(value) for value in location],
        "surface_z_m": None if surface is None else rounded(surface.z),
        "eye_height_m": None if surface is None else rounded(location.z - surface.z),
        "targets": results,
    }


def entry_opening(dimensions, blockers, visual_tree):
    west = blockers["FacadeWest"].maximum.x
    east = blockers["FacadeEast"].minimum.x
    header = blockers["FacadeHeader"].minimum.z
    widths, heights = [], []
    for index in range(69):
        y = -16.25 + index * 0.05
        for z in (0.25, 1.62, 3.00):
            middle = Vector((0, y, z))
            _, _, _, left = visual_tree.ray_cast(middle, Vector((-1, 0, 0)), 15)
            _, _, _, right = visual_tree.ray_cast(middle, Vector((1, 0, 0)), 15)
            if left is not None and right is not None:
                widths.append(left + right)
        _, _, _, distance = visual_tree.ray_cast(Vector((0, y, 0.04)), Vector((0, 0, 1)), 12)
        if distance is not None:
            heights.append(distance + 0.04)
    clear_width = min(widths) if widths else 0.0
    clear_height = min(heights) if heights else 0.0
    return {
        "planned_opening_m": [dimensions["entry_clear_width"], dimensions["entry_clear_height"]],
        "facade_collider_opening_m": [rounded(east - west), rounded(header)],
        "visible_narrowest_sample_m": [rounded(clear_width), rounded(clear_height)],
        "pass": (
            abs((east - west) - dimensions["entry_clear_width"]) <= POINT_TOLERANCE
            and abs(header - dimensions["entry_clear_height"]) <= POINT_TOLERANCE
            and clear_width + POINT_TOLERANCE >= dimensions["entry_clear_width"]
            and clear_height + POINT_TOLERANCE >= dimensions["entry_clear_height"]
        ),
    }


def verify(args):
    if not bpy.app.background:
        raise RuntimeError("Run the verifier in a separate background Blender process")
    plan = json.loads(args.plan.read_text(encoding="utf-8"))
    bpy.ops.wm.open_mainfile(filepath=str(args.blend.resolve()), load_ui=False)
    scene = bpy.context.scene
    depsgraph = bpy.context.evaluated_depsgraph_get()
    support_objects = {item["id"]: scene.objects[f'Walk_{item["id"]}'] for item in plan["walk_surfaces"]}
    proxy_objects = {
        item["id"]: scene.objects[f'Collider_{item["id"]}']
        for item in plan["collision_boxes"]
    }
    blockers = {identifier: Bounds.from_object(obj) for identifier, obj in proxy_objects.items()}
    surfaces = {
        item["id"]: verify_walk_surface(item, support_objects[item["id"]], depsgraph)
        for item in plan["walk_surfaces"]
    }
    public_floor_tree, _ = object_triangles(
        (support_objects[item["id"]] for item in plan["walk_surfaces"] if item["public"]), depsgraph
    )
    visual = [
        obj for obj in scene.objects
        if obj.type == "MESH" and not obj.hide_render
        and not {"Collision", "GameplayMarkers"}.intersection(collection.name for collection in obj.users_collection)
    ]
    visual_proxy_id_violations = [obj.name for obj in visual if "collision_id" in obj]
    visual_associations = {
        obj.name: obj["related_collision_id"] for obj in visual if "related_collision_id" in obj
    }
    expected_associations = {
        identifier for identifier in proxy_objects
        if identifier.startswith(("WestSofa", "EastSofa", "WestTable", "EastTable"))
    }
    visual_tree, owners = object_triangles(visual, depsgraph)
    avatar = plan["avatar"]
    routes = {
        route["id"]: verify_route(route, blockers, public_floor_tree, visual_tree, owners, avatar)
        for route in plan["routes"]
    }
    links = connected_routes(plan["routes"], routes)
    reachable = reachable_routes(links, "Entry")
    main_floor = Bounds.from_object(support_objects["Main"])
    stage = Bounds.from_object(support_objects["Stage"])
    ceiling = Bounds.from_object(scene.objects["Ceiling_Slab"])
    dimensions = plan["dimensions"]
    sizes = {
        "interior_width": main_floor.dimensions.x,
        "interior_depth": main_floor.dimensions.y,
        "ceiling_underside": ceiling.minimum.z,
        "stage_width": stage.dimensions.x,
        "stage_depth": stage.dimensions.y,
        "stage_height": stage.maximum.z,
    }
    physical_dimensions = {
        name: {"planned_m": dimensions[name], "measured_m": rounded(value)}
        for name, value in sizes.items()
    }
    aperture = entry_opening(dimensions, blockers, visual_tree)
    stage_performer = scene.objects["Marker_StagePerformer"].matrix_world.translation
    stage_led = scene.objects["Marker_StageLED"].matrix_world.translation
    audience = scene.objects["Marker_AudienceREF04"].matrix_world.translation
    stage_eye = stage_performer + Vector((0, 0, avatar["eye_height"]))
    audience_eye = audience + Vector((0, 0, avatar["eye_height"]))
    targets = {
        "performer_eye": {"position": stage_eye},
        "led_center": {"position": stage_led, "terminal_meshes": {"LED wall placeholder"}},
    }
    reference_cameras = {
        spec["id"]: camera_view(scene, scene.objects[spec["id"]], public_floor_tree, visual_tree, owners, targets)
        for spec in plan["cameras"] if spec["id"] in {"REF-03", "REF-04", "REF-05"}
    }
    reference_pose_errors = {
        spec["id"]: (scene.objects[spec["id"]].matrix_world.translation - Vector(spec["position"])).length
        for spec in plan["cameras"]
    }
    marker_pose_errors = {
        spec["id"]: (scene.objects[f'Marker_{spec["id"]}'].matrix_world.translation - Vector(spec["position"])).length
        for spec in plan["markers"]
    }
    audience_sight = sight_lines(audience_eye, visual_tree, owners, targets)
    guide = next(obj for obj in scene.objects if obj.type == "MESH" and "height_m" in obj)
    guide_bounds = Bounds.from_object(guide)
    guide_height = guide_bounds.maximum.z - audience.z
    expected_eye_height = reference_cameras["REF-05"]["eye_height_m"]
    ramp_grade_passes = all(
        abs(metric["measured_grade_percent"]) <= avatar["max_ramp_grade"] * 100 + 0.1
        for metric in surfaces.values()
        if metric["kind"] == "ramp" and metric["measured_grade_percent"] is not None
    )
    xyz_differences = {}
    for item in plan["collision_boxes"]:
        bounds = blockers[item["id"]]
        corners = zip((*bounds.minimum, *bounds.maximum), (*item["min"], *item["max"]))
        xyz_differences[item["id"]] = max(abs(actual - expected) for actual, expected in corners)
    stage_boundary = blockers["StageAudienceBoundary"]
    checks = {
        "scene_unit_is_meter": scene.unit_settings.system == "METRIC" and scene.unit_settings.scale_length == 1,
        "room_and_stage_dimensions_match_plan": all(abs(sizes[name] - dimensions[name]) <= POINT_TOLERANCE for name in sizes),
        "entry_clear_opening_matches_plan": aperture["pass"],
        "collision_proxies_match_plan_bounds": max(xyz_differences.values()) <= POINT_TOLERANCE,
        "visual_furniture_and_proxies_have_distinct_metadata": (
            all(obj.get("collision_id") == identifier for identifier, obj in proxy_objects.items())
            and not visual_proxy_id_violations
            and len(visual_associations) == len(expected_associations)
            and set(visual_associations.values()) == expected_associations
        ),
        "cameras_and_markers_match_plan_positions": max((*reference_pose_errors.values(), *marker_pose_errors.values())) <= POINT_TOLERANCE,
        "walk_surface_geometry_matches_plan": all(item["pass"] for item in surfaces.values()),
        "public_ramp_grade_meets_blockout_target": ramp_grade_passes,
        "public_routes_clear_and_supported": all(item["pass"] for item in routes.values()),
        "entry_reaches_all_public_routes": set(reachable) == set(routes),
        "perimeter_step_links_join_dance_and_terraces": all(
            {"DanceLoop", f"Lounge{side}"}.issubset(links.get(f"Lounge{side}Steps", set()))
            for side in ("West", "East")
        ),
        "avatar_scale_guide_matches_planned_height": abs(guide_height - avatar["height"]) <= POINT_TOLERANCE,
        "entry_camera_matches_planned_eye_height": (
            expected_eye_height is not None and abs(expected_eye_height - avatar["eye_height"]) <= POINT_TOLERANCE
        ),
        "performer_and_led_visible_in_reference_cameras": all(
            target["unobstructed"] and target["in_camera_frame"]
            for result in reference_cameras.values() for target in result["targets"].values()
        ),
        "performer_and_led_visible_from_audience_eye": all(target["unobstructed"] for target in audience_sight.values()),
        "stage_is_separate_from_public_route_meshes": (
            all(not item["public"] for name, item in surfaces.items() if name.startswith("Stage"))
            and all(low <= value <= high for low, value, high in zip(stage_boundary.minimum, stage_performer, stage_boundary.maximum))
        ),
    }
    return {
        "scope": "Static Blender geometry. Browser movement, service permissions and accessibility compliance not tested here.",
        "blender_version": bpy.app.version_string,
        "scene": scene.name,
        "blend_sha256": hashlib.sha256(args.blend.read_bytes()).hexdigest(),
        "plan_sha256": hashlib.sha256(args.plan.read_bytes()).hexdigest(),
        "checks": checks,
        "dimensions": physical_dimensions,
        "entry_opening": aperture,
        "max_collider_bounds_error_m": rounded(max(xyz_differences.values())),
        "collider_count": len(proxy_objects),
        "visual_proxy_id_violations": visual_proxy_id_violations,
        "visual_furniture_associations": visual_associations,
        "max_camera_position_error_m": rounded(max(reference_pose_errors.values())),
        "max_marker_position_error_m": rounded(max(marker_pose_errors.values())),
        "walk_surfaces": surfaces,
        "route_probes": {"support_sample_spacing_m": SAMPLE_SPACING, "cross_section_offsets": 5, "route_link_tolerance_m": LINK_TOLERANCE},
        "routes": routes,
        "route_links": {name: sorted(adjacent) for name, adjacent in links.items()},
        "routes_reachable_from_entry": reachable,
        "avatar": {
            "scale_guide": guide.name,
            "scale_guide_height_above_floor_m": rounded(guide_height),
            "planned_height_m": avatar["height"],
            "planned_collision_diameter_m": 2 * avatar["radius"],
            "planned_eye_height_m": avatar["eye_height"],
            "audience_eye_m": [rounded(value) for value in audience_eye],
            "audience_sight_lines": audience_sight,
        },
        "cameras": reference_cameras,
    }


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--plan", required=True, type=Path)
    parser.add_argument("--blend", required=True, type=Path)
    parser.add_argument("--output", required=True, type=Path)
    args = parser.parse_args(sys.argv[sys.argv.index("--") + 1:])
    results = verify(args)
    args.output.parent.mkdir(parents=True, exist_ok=True)
    args.output.write_text(json.dumps(results, indent=2, ensure_ascii=False) + "\n", encoding="utf-8")
    print(f"Wrote {args.output}")
    failures = [name for name, passed in results["checks"].items() if not passed]
    if failures:
        raise RuntimeError(f"Static geometry checks failed: {', '.join(failures)}")
    print(f"{len(results['checks'])} static geometry checks passed")


if __name__ == "__main__":
    main()
