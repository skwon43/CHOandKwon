"""Resolve practical positions from the built venue's retained authored nodes."""

from pathlib import Path
import re
import sys

from mathutils import Vector

sys.path.insert(0, str(Path(__file__).resolve().parents[1] / "world-opt-01"))
from bake_house import world_nodes

SOFA_NAME = re.compile(r"AR2 (?:FrontLounge(?:End|Rear)|(?:East|West)Sofa[1-5])")


def blender_point(point):
    return Vector((point[0], -point[2], point[1]))


def lounge_sofas(model):
    for _, node, pose in world_nodes(model):
        if not SOFA_NAME.fullmatch(node["name"]):
            continue
        primitives = model["meshes"][node["mesh"]]["primitives"]
        accessors = [model["accessors"][primitive["attributes"]["POSITION"]] for primitive in primitives]
        width = max(entry["max"][0] for entry in accessors) - min(entry["min"][0] for entry in accessors)
        front = min(entry["min"][2] for entry in accessors)
        yield node["name"], pose, width, front
