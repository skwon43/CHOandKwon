"""Author the west lounge pilot in Blender and graft only its three furniture occurrences."""

from argparse import ArgumentParser
from copy import deepcopy
from hashlib import sha256
from math import cos, pi, sin
from pathlib import Path
import sys
from tempfile import TemporaryDirectory

import bpy
import numpy as np
from mathutils import Quaternion, Vector

HERE = Path(__file__).resolve().parent
ROOT = HERE.parents[1]
MODEL = ROOT / "public/world/underground_club_art_03.glb"
OUTPUT = ROOT / ".data/world-blender-01/gate-b/underground_club_art_03.glb"
BASE_SHA256 = "9c9441d8d4dca386af8f3cf9f5ee6fa708c50d2434e221a12071b853daffac11"
SOFA, TABLE, LAMP = "AR2 WestSofa3", "AR2 WestTable3", "AR2 Lamp WestTable3"
DECOR = "WB1 | West lounge table service"
sys.dont_write_bytecode = True
sys.path[:0] = [str(HERE.parent / directory) for directory in (
    "world-art-01", "world-art-02", "world-art-03",
)]

from art_surfaces import coordinates, field, mapped_material, normal_map, rgb_tone
from glb_candidate import GLB, assemble
from lounge_assets import Furnish
from stage_assets import Batch, pbr


def leather_maps(size):
    random = np.random.default_rng(10606)
    micro = field(random, size, 119, 131)
    pebble = field(random, size, 65, 79)
    hand = field(random, size, 8, 6)
    u, v = coordinates(size)
    folds = 3 * v + .34 * np.sin(2 * pi * u) + .31 * field(random, size, 9, 4)
    gathers = np.exp(-np.square(np.sin(2 * pi * folds) / .20)) * np.maximum(hand + .22, 0)
    color = rgb_tone((.234, .219, .205), .023 * hand + .011 * pebble - .024 * gathers + .005 * micro)
    roughness = np.clip(.445 + .061 * hand + .025 * micro + .032 * gathers, .35, .57)
    relief = .13 * micro + .17 * pebble - .24 * gathers
    return color, normal_map(relief, .52), roughness


def stone_maps(size):
    random = np.random.default_rng(20606)
    u, v = coordinates(size)
    cloud = field(random, size, 5, 7)
    mineral = field(random, size, 32, 37)
    warp = 2 * pi * (2 * u + 3 * v + .36 * cloud + .086 * mineral)
    veins = np.exp(-np.square(np.sin(warp) / .094))
    color = rgb_tone((.169, .163, .160), .035 * cloud + .018 * mineral + .055 * veins)
    roughness = np.clip(.295 + .045 * cloud + .026 * mineral + .021 * veins, .24, .40)
    return color, normal_map(.073 * mineral - .046 * veins, .27), roughness


def palette():
    glass = pbr("WB1 Glass | Smoked lowball", (.21, .17, .125), .09, .19)
    glass.surface_render_method = "BLENDED"
    glass.node_tree.nodes["Principled BSDF"].inputs["Alpha"].default_value = .36
    return {
        "Leather": mapped_material("WB1 Leather_Black", (.036, .030, .026), leather_maps, 256)[0],
        "Stone": mapped_material("WB1 Stone_Black", (.025, .024, .024), stone_maps, 256)[0],
        "Welt": pbr("WB1 Leather | Burnished welt", (.051, .043, .035), 0, .45),
        "Thread": pbr("WB1 Leather | Charcoal thread", (.081, .070, .060), 0, .59),
        "Metal": pbr("WB1 Metal_Black", (.027, .031, .034), .28, .52),
        "Brass": pbr("WB1 Metal_Brass", (.40, .252, .115), .68, .32),
        "Opal": pbr("WB1 Emissive_Amber | Table diffuser", (.96, .55, .235), 0, .44, 1.38),
        "Glass": glass,
        "Liquid": pbr("WB1 Glass | Amber inside tumbler", (.182, .079, .022), .12, .235),
        "Glaze": pbr("WB1 Ceramic | Dark glaze", (.038, .032, .026), .14, .39),
        "Leaf": pbr("WB1 Foliage | Olive leaves", (.091, .15, .056), 0, .59),
        "Stem": pbr("WB1 Foliage | Branch", (.077, .054, .030), 0, .67),
    }


def outline(width, depth, radius, subdivisions):
    radius = min(radius, width / 2 - .002, depth / 2 - .002)
    for quarter, (sx, sy) in enumerate(((1, 1), (-1, 1), (-1, -1), (1, -1))):
        for index in range(subdivisions + 1):
            theta = (quarter + index / subdivisions) * pi / 2
            yield (sx * (width / 2 - radius) + radius * cos(theta),
                   sy * (depth / 2 - radius) + radius * sin(theta))


def cushion(batch, center, size, radius, subdivisions, *, lean=0, compression=0, welt=False, tilt=0):
    width, depth, height = size
    # Carry the widest point below the crown, with a softer turn along the front lip.
    profiles = ((0, .80, .75), (.16, .96, .89), (.38, 1, 1), (.62, 1, .989),
                (.79, .966, .952), (.90, .893, .890), (.977, .736, .777), (1, .45, .49))
    bands = []
    for elevation, across, fore_aft in profiles:
        ring = []
        for x, y in outline(width * across, depth * fore_aft, radius * fore_aft, subdivisions):
            # Local foam compression pulls the front shoulder in without moving
            # the seat contact plane used by either authored avatar anchor.
            pressure = max(0, 1 - abs(2 * x / width)) * max(0, 2 * y / depth)
            shoulder = sin(pi * elevation) ** 2
            y -= compression * pressure * shoulder
            z = elevation * height - compression * pressure * .46 * shoulder
            if tilt:
                relaxed = z - height / 2
                x, z = x * cos(tilt) + relaxed * sin(tilt), height / 2 - x * sin(tilt) + relaxed * cos(tilt)
            ring.append((center[0] + x, center[1] + y + lean * elevation, center[2] + z))
        bands.append(ring)
    batch.loft(bands, "Leather", tile=.215)
    if welt:
        ribbon(batch, bands[4], .0023, "Welt", 6 if subdivisions > 4 else 4)
        if compression:
            stitch_front(batch, bands[4], width)


def ribbon(batch, path, radius, material, sections):
    verts, faces = [], []
    for index, point in enumerate(path):
        p = Vector(point)
        direction = (Vector(path[(index + 1) % len(path)]) - Vector(path[index - 1])).normalized()
        horizontal = direction.cross(Vector((0, 0, 1))).normalized()
        for step in range(sections):
            radians = step * 2 * pi / sections
            verts.append(p + radius * (horizontal * cos(radians) + Vector((0, 0, sin(radians)))))
    for point in range(len(path)):
        nxt = (point + 1) % len(path)
        for corner in range(sections):
            following = (corner + 1) % sections
            faces.append((point * sections + corner, nxt * sections + corner,
                          nxt * sections + following, point * sections + following))
    batch.poly(verts, faces, material, smooth=True)


def stitch_front(batch, seam, width):
    a, b = sorted(sorted(seam, key=lambda point: point[1], reverse=True)[:2], key=lambda point: point[0])
    span = b[0] - a[0]
    if span < width * .40:
        return
    direction = Vector(b) - Vector(a)
    count = round(span / .023)
    for index in range(count):
        point = Vector(a) + direction * ((index + .5) / count)
        point += Vector((0, .0024, .0015))
        # Two small triangles per topstitch keep the thread legible nearby.
        batch.poly((point + Vector((-.0036, 0, -.0006)), point + Vector((.0036, 0, -.0006)),
                    point + Vector((.0036, 0, .0006)), point + Vector((-.0036, 0, .0006))),
                   ((0, 1, 2, 3),), "Thread")


def sofa(collection, materials, detail):
    batch = Furnish(collection, materials, SOFA)
    batch.softened((0, -.032, .071), (1.92, .55, .077), "Metal", .020)
    for x in (-.817, .817):
        for y in (-.211, .186):
            batch.softened((x, y, .029), (.112, .074, .058), "Metal", .009)
    batch.softened((0, .249, .070), (1.50, .013, .031), "Metal", .004)
    cushion(batch, (0, -.005, .106), (2.012, .705, .222), .101, detail, compression=.007)
    cushion(batch, (0, -.238, .278), (1.905, .219, .582), .087, detail, lean=-.024)
    for x in (-.44, .44):
        cushion(batch, (x, .105, .305), (.861, .482, .145), .103, detail, compression=.010, welt=True)
        cushion(batch, (x, -.187, .417), (.849, .245, .408), .089, detail, lean=-.073, welt=True)
    for side in (-1, 1):
        cushion(batch, (side * .911, -.006, .267), (.185, .629, .321), .085, detail, welt=True)
    # The loosely tilted pillow stays at the outboard back corner beyond both seat pads.
    cushion(batch, (.826, -.148, .505), (.232, .166, .258), .078, detail, lean=-.062, tilt=-.216, welt=True)
    return batch.make()


def table(collection, materials):
    batch = Furnish(collection, materials, TABLE)
    batch.tabletop(.94, .52, .44, False)
    for y in (-.223, .223):
        batch.beam((-.441, y, .381), (.441, y, .381), .021, "Brass")
    for x in (-.435, .435):
        batch.beam((x, -.223, .382), (x, .223, .382), .021, "Brass")
        for y in (-.219, .219):
            batch.beam((x, y, .018), (x, y, .381), .025, "Brass")
            batch.cylinder((x, y, .010), .015, .019, "Metal", sides=10)
        batch.beam((x, -.213, .062), (x, .213, .062), .016, "Metal")
    return batch.make()


def lamp(collection, materials, detail):
    batch = Batch(collection, materials, LAMP)
    sides = detail * 3 + 12
    batch.profile((0, 0, 0), ((0, .055), (.006, .066), (.015, .066), (.025, .055)), "Metal", sides=sides)
    batch.profile((0, 0, 0), ((.025, .038), (.030, .041), (.039, .038), (.043, .024)), "Brass", sides=sides)
    batch.profile((0, 0, 0), ((.040, .014), (.053, .014), (.126, .012), (.145, .028)), "Brass", sides=sides)
    batch.profile((0, 0, 0), ((.137, .071), (.142, .094), (.153, .095), (.175, .087),
                              (.196, .066), (.213, .036), (.224, .005)), "Brass", sides=sides)
    batch.profile((0, 0, 0), ((.130, .060), (.134, .082), (.142, .085), (.146, .072)), "Opal", sides=sides)
    obj = batch.make()
    for face in obj.data.polygons:
        face.use_smooth = face.loop_total == 4
    return obj


def table_detail(collection, materials, detail):
    batch = Batch(collection, materials, DECOR)
    batch.profile((.294, .015, .44), ((0, .047), (.010, .055), (.074, .061), (.081, .059)),
                  "Glaze", sides=detail * 2 + 10)
    origin = Vector((.294, .015, .501))
    for index in range(7):
        theta = 2.39996 * index
        stem_dir = Vector((cos(theta), sin(theta), 0))
        leaf_side = Vector((-sin(theta), cos(theta), 0))
        joint = origin + stem_dir * (.045 + .007 * (index % 3)) + Vector((0, 0, .093 + .013 * index))
        apex = joint + stem_dir * .069 + Vector((0, 0, .041 if index % 2 else .013))
        batch.beam(origin, joint, .0036, "Stem")
        batch.poly((joint - stem_dir * .020, joint - leaf_side * .019, apex,
                    joint + leaf_side * .019, joint + Vector((0, 0, .009))),
                   ((0, 1, 4), (1, 2, 4), (2, 3, 4), (3, 0, 4)), "Leaf", smooth=True)
    batch.cylinder((-.284, .010, .442), .048, .005, "Brass", sides=24)
    batch.profile((-.284, .010, .444), ((0, .029), (.007, .035), (.077, .039),
                                         (.080, .039), (.080, .036), (.010, .031)),
                  "Glass", sides=detail * 3 + 12)
    batch.cylinder((-.284, .010, .471), .031, .033, "Liquid", sides=24)
    result = batch.make()
    result["visual_only"] = True
    result["ar2_decor_for"] = "WestTable3"
    return result


def source_pose(obj, node):
    x, y, z = node.get("translation", (0, 0, 0))
    obj.location = (x, -z, y)
    x, y, z, w = node.get("rotation", (0, 0, 0, 1))
    obj.rotation_mode = "QUATERNION"
    obj.rotation_quaternion = Quaternion((w, x, -z, y))


def create_scene(nodes, detail):
    bpy.ops.wm.read_factory_settings(use_empty=True)
    scene = bpy.context.scene
    scene.name = "SUBLEVEL 01 | Gate B authored west lounge assets"
    furniture = bpy.data.collections.new("LOUNGE_FURNITURE")
    extras = bpy.data.collections.new("DECORATION")
    scene.collection.children.link(furniture)
    scene.collection.children.link(extras)
    materials = palette()
    parts = (sofa(furniture, materials, detail), table(furniture, materials),
             lamp(furniture, materials, detail), table_detail(extras, materials, detail))
    for obj in parts:
        source_pose(obj, nodes[TABLE if obj.name == DECOR else obj.name])
    return scene


def build(args):
    digest = sha256(args.model.read_bytes()).hexdigest()
    if digest != BASE_SHA256:
        raise ValueError(f"Expected the frozen venue GLB {BASE_SHA256}; got {digest}")
    base = GLB(args.model)
    originals = {node["name"]: deepcopy(node) for node in base.doc["nodes"] if node["name"] in (SOFA, TABLE, LAMP)}
    if len(originals) != 3:
        raise ValueError("Could not locate all authored lounge occurrences")
    args.output.parent.mkdir(parents=True, exist_ok=True)
    if args.blend:
        create_scene(originals, detail=12)
        args.blend.parent.mkdir(parents=True, exist_ok=True)
        bpy.ops.wm.save_as_mainfile(filepath=str(args.blend.resolve()), compress=True)

    create_scene(originals, detail=4)
    with TemporaryDirectory(prefix="west-lounge-delta-") as temporary:
        delta = Path(temporary) / "pilot.glb"
        result = bpy.ops.export_scene.gltf(filepath=str(delta), export_format="GLB",
                                           export_extras=True, export_animations=False,
                                           export_cameras=False)
        if result != {"FINISHED"}:
            raise RuntimeError("West lounge asset export failed")
        base, replaced = assemble(base, GLB(delta), {}, [], None)
    if replaced != set(originals):
        raise ValueError(f"Unexpected replaced nodes {replaced}")
    for node in base.doc["nodes"]:
        if node["name"] in originals:
            mesh = node["mesh"]
            original = originals[node["name"]]
            node.clear()
            node.update({**original, "mesh": mesh})
        elif node["name"] == DECOR:
            for field in ("translation", "rotation", "scale"):
                if field in originals[TABLE]:
                    node[field] = originals[TABLE][field]
    base.doc["asset"]["generator"] = "Blender glTF + SUBLEVEL 01 scoped west lounge splice"
    base.write(args.output)
    print(f"WORLD_BLENDER_PILOT_READY {args.output} sha256={sha256(args.output.read_bytes()).hexdigest()}")


if __name__ == "__main__":
    parser = ArgumentParser(description=__doc__)
    parser.add_argument("--model", type=Path, default=MODEL)
    parser.add_argument("--output", type=Path, default=OUTPUT)
    parser.add_argument("--blend", type=Path, default=OUTPUT.parent / "west-lounge-source.blend")
    build(parser.parse_args(sys.argv[sys.argv.index("--") + 1:]))
