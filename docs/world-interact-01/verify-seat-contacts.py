"""Check Three.js-skinned B-03 pose samples against the venue's exact surfaces."""

import hashlib
import json
import sys
from math import cos, sin
from pathlib import Path

import bpy
from mathutils import Vector
from mathutils.bvhtree import BVHTree

ROOT = Path.cwd()
WORLD = ROOT / "public/world"
ANCHORS = WORLD / "art-03/seat-anchors.json"
VENUE = WORLD / "underground_club_art_03.glb"
AVATAR = WORLD / "b03.glb"
SOURCE = ROOT / "src/venue/world-seat-animation.ts"


def read_json(path):
    return json.loads(path.read_text(encoding="utf-8"))


def blender(point):
    x, y, z = point
    return Vector((x, -z, y))


def object_bvh(obj, graph):
    evaluated = obj.evaluated_get(graph)
    vertices = [evaluated.matrix_world @ vertex.co for vertex in evaluated.data.vertices]
    polygons = [polygon.vertices[:] for polygon in evaluated.data.polygons]
    return BVHTree.FromPolygons(vertices, polygons)


def skinned_bvh(samples):
    points, faces = [], []
    for mesh in samples:
        offset = len(points)
        points.extend(blender(point) for point in mesh["vertices"])
        faces.extend(tuple(offset + index for index in face) for face in mesh["faces"])
    return BVHTree.FromPolygons(points, faces, all_triangles=True), points


def sample_contact(sample, anchor, object_cache):
    cushion, adjacent, foot_support = object_cache[anchor["seatId"]]
    stool = anchor["seatType"] == "bar-stool"
    seat = blender(anchor["position"])
    pelvis = blender(sample["pelvis"])
    yaw = anchor["rotation"]
    forward = Vector((sin(yaw), -cos(yaw), 0))
    right = Vector((cos(yaw), sin(yaw), 0))
    pants, pants_points = skinned_bvh(sample["pants"])
    shoes, shoe_points = skinned_bvh(sample["shoes"])
    sole_gaps = []
    for sign in (-1, 1):
        sole = [
            point.z
            for point in shoe_points
            if sign * (point - seat).dot(right) > 0.05
            and (not stool or abs((point - foot_support).dot(forward)) < 0.016)
        ]
        sole_gaps.append(round(min(sole) - anchor["supportHeight"], 5) if sole else None)
    hip_region = [
        point.z - seat.z
        for point in pants_points
        if abs((point - seat).dot(right)) < 0.19
        and abs((point - pelvis).dot(forward)) < 0.10
        and abs(point.z - pelvis.z) < 0.18
    ]
    result = {key: sample[key] for key in ("seatId", "phase", "progress", "elapsed")}
    return {
        **result,
        "garmentSeatTrianglePairs": len(pants.overlap(cushion)),
        "shoeSeatTrianglePairs": len(shoes.overlap(cushion)),
        "garmentOrShoeAdjacentTrianglePairs": sum(
            len(pants.overlap(node)) + len(shoes.overlap(node)) for node in adjacent
        ),
        "soleGapM": sole_gaps,
        "hipFabricGapM": round(min(hip_region), 5) if hip_region else None,
    }


def adjacent_names(anchor):
    collider = anchor["collisionId"]
    if anchor["seatType"] == "bar-stool":
        index = int(collider[-1])
        return [
            "AR2 Bar | Counter cabinet and stone worktop",
            *(f"AR2 Bar | Stool {neighbor} finished asset"
              for neighbor in (index - 1, index + 1) if 1 <= neighbor <= 4),
        ]
    if collider.startswith("Front"):
        return ["AR2 Front Oval Coffee Table"]
    return [f"AR2 {collider.replace('Sofa', 'Table')}"]


def sample_neighbors(sample, anchors):
    a_tree, a_points = skinned_bvh(sample["first"])
    b_tree, b_points = skinned_bvh(sample["second"])
    a_center = blender(anchors[sample["primaryId"]]["position"])
    b_center = blender(anchors[sample["neighborId"]]["position"])
    axis = b_center - a_center
    axis.z = 0
    axis.normalize()
    projected_gap = min(axis.dot(point) for point in b_points) - max(
        axis.dot(point) for point in a_points
    )
    return {
        **{key: sample[key] for key in ("test", "primaryId", "neighborId", "phase", "progress")},
        "intersectingTrianglePairs": len(a_tree.overlap(b_tree)),
        "horizontalProjectedGapM": round(projected_gap, 5),
    }


def digest(path):
    return hashlib.sha256(path.read_bytes()).hexdigest()


def main():
    paths = sys.argv[sys.argv.index("--") + 1:] if "--" in sys.argv else []
    input_path = Path(paths[0]) if paths else ROOT / ".data/world-seat-proof/runtime-poses.json"
    output = Path(paths[1]) if len(paths) > 1 else Path(__file__).with_name("pose-contact-evidence.json")
    samples = read_json(input_path)
    poses = samples["poses"]
    anchors = {anchor["seatId"]: anchor for anchor in read_json(ANCHORS)["seats"]}
    bpy.ops.import_scene.gltf(filepath=str(VENUE))
    objects = bpy.context.scene.objects
    graph = bpy.context.evaluated_depsgraph_get()
    cache = {}
    for seat_id in sorted({sample["seatId"] for sample in poses}):
        anchor = anchors[seat_id]
        cushion = next(
            obj for obj in objects if obj.type == "MESH"
            and obj.get("related_collision_id") == anchor["collisionId"]
            and not obj.name.startswith("Collider_")
        )
        cache[seat_id] = (
            object_bvh(cushion, graph),
            [object_bvh(objects[name], graph) for name in adjacent_names(anchor)],
            blender(anchor.get("footrestPosition", anchor["position"])),
        )
    trials = [sample_contact(sample, anchors[sample["seatId"]], cache) for sample in poses]
    evidence = {
        "method": "Three.js CPU skinning of the actual B-03 model with Blender BVH triangle overlap against the ART-03 scene. Transition samples start at the authored approach or end at the authored exit.",
        "blender": bpy.app.version_string,
        "inputSha256": {file.name: digest(file) for file in (VENUE, AVATAR, ANCHORS, SOURCE)},
        "trials": trials,
        "neighborPairs": [sample_neighbors(sample, anchors) for sample in samples["neighbors"]],
    }
    output.write_text(json.dumps(evidence, indent=2) + "\n", encoding="utf-8")
    print(f"Checked {len(trials)} runtime B-03 pose samples.")


if __name__ == "__main__":
    main()
