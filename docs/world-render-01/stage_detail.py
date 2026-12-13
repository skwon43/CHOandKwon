"""Add static production hardware to the canonical SUBLEVEL 01 stage and architecture."""

from pathlib import Path
import sys

import bpy
from mathutils import Vector
from mathutils.bvhtree import BVHTree

HERE = Path(__file__).resolve().parent
sys.dont_write_bytecode = True
sys.path.insert(0, str(HERE.parent / "world-art-01"))
from stage_assets import Batch, pbr


CONSOLE = "Gate D | Deck and mixer finishing"
RIGGING = "Gate D | Stage rigging and signal cable installation"
FITTINGS = "Gate D | Column practical and stage tread fittings"
STAGE_DETAIL_NAMES = (CONSOLE, RIGGING, FITTINGS)


def collection(scene, name):
    existing = next((group for group in scene.collection.children_recursive if group.name == name), None)
    if existing:
        return existing
    group = bpy.data.collections.new(name)
    scene.collection.children.link(group)
    return group


def part(scene, name):
    result = scene.objects.get(name)
    if result is None or result.type != "MESH":
        raise ValueError(f"Missing canonical stage mesh: {name}")
    return result


def bounds(obj):
    corners = [obj.matrix_world @ Vector(point) for point in obj.bound_box]
    low = tuple(min(point[axis] for point in corners) for axis in range(3))
    high = tuple(max(point[axis] for point in corners) for axis in range(3))
    return low, high


def surface_probe(obj):
    tree = BVHTree.FromPolygons(
        [obj.matrix_world @ vertex.co for vertex in obj.data.vertices],
        [tuple(face.vertices) for face in obj.data.polygons],
    )
    _, high = bounds(obj)
    down = Vector((0, 0, -1))

    def top(x, y):
        hit = tree.ray_cast(Vector((x, y, high[2] + .12)), down, .35)[0]
        return hit.z if hit is not None else None

    return top


def materials():
    return {
        "Graphite": pbr("WR01 | Matte anodized graphite", (.033, .036, .045), .28, .62),
        "Hardware": pbr("WR01 | Blackened aluminum edges", (.073, .076, .084), .62, .43),
        "Ink": pbr("WR01 | Recessed console legend enamel", (.235, .248, .254), 0, .70),
        "Bronze": pbr("WR01 | Aged column and stair bronze", (.148, .112, .073), .66, .46),
    }


def console_controls(scene, palette):
    original = part(scene, "ART Decks and Mixer")
    face_height = surface_probe(original)
    batch = Batch(collection(scene, "STAGE_AND_DJ"), palette, CONSOLE)
    # Three rear control banks face the DJ without widening the work surface.
    for center, width in ((-1.015, .62), (0, .65), (1.015, .62)):
        y = 10.296
        top = face_height(center, y)
        if top is None:
            raise ValueError("The DJ control bank no longer fits the authored console.")
        batch.softened((center, y, top + .005), (width, .056, .014), "Graphite", .004)
        for offset in (-width * .452, width * .452):
            batch.cylinder((center + offset, y, top + .012), .007, .003, "Hardware", sides=8)
        for marker in (-2, -1, 0, 1, 2):
            x = center + marker * width * .094
            batch.box((x, y - .011, top + .013), (.019, .004, .0015), "Ink")

    # Independent channel trim rings and fader legends fill gaps on the mixer.
    for x in (-.277, -.096, .096, .277):
        top = face_height(x, 9.796)
        if top is not None:
            batch.cylinder((x, 9.796, top + .004), .018, .009, "Hardware", sides=10)
            batch.cylinder((x, 9.796, top + .011), .013, .014, "Graphite", sides=10)
            batch.box((x, 9.792, top + .019), (.0018, .009, .0018), "Ink")
        for i in range(5):
            y = 9.918 + .029 * i
            mark_x = x + .034
            top = face_height(mark_x, y)
            if top is not None:
                batch.box((mark_x, y, top + .0016), (.008 if i % 2 else .013, .0018, .002), "Ink")

    for x in (-1.015, 1.015):
        for offset in (-.240, -.170, .178, .243):
            jack_x = x + offset
            top = face_height(jack_x, 10.338)
            if top is not None:
                batch.cylinder((jack_x, 10.338, top + .004), .0125, .005, "Hardware", sides=8)
                batch.cylinder((jack_x, 10.338, top + .007), .007, .003, "Graphite", sides=8)
    return batch.make()


def ceiling_and_array_rigging(scene, palette):
    batch = Batch(collection(scene, "LIGHTING_DYNAMIC_FIXTURES"), palette, RIGGING)
    for index in range(1, 5):
        low, high = bounds(part(scene, f"Truss cross-span {index:02}"))
        middle = (low[1] + high[1]) / 2
        chord_top = high[2] - .028
        for x in (-5.55, 0, 5.55):
            for side in (-1, 1):
                y = middle + side * .194
                batch.box((x, y, chord_top), (.245, .030, .086), "Graphite")
                for offset in (-.078, .078):
                    batch.cylinder((x + offset, y + side * .017, chord_top), .011, .010,
                                   "Hardware", (0, side, 0), sides=6)
        # Short coupler and tie points sit above the existing cable tray.
        for side in (-1, 1):
            x = side * 6.88
            batch.box((x, middle, chord_top + .039), (.338, .062, .034), "Hardware")
            batch.box((x, middle + .05, chord_top + .060), (.16, .058, .016), "Graphite")

    for fixture in scene.objects:
        if not str(fixture.get("objectId", "")).startswith("stage.light.spot-"):
            continue
        x, y, lens_height = fixture.matrix_world.translation
        # Only stationary mounting plates are authored; runtime owns the moving housing and lens.
        height = max(4.99, lens_height + .38)
        batch.box((x, y, height), (.276, .235, .025), "Graphite")
        for sign in (-1, 1):
            batch.cylinder((x + sign * .092, y - .107, height - .019), .016, .018,
                           "Hardware", sides=6)

    for label, sign in (("L", -1), ("R", 1)):
        low, high = bounds(part(scene, "ART Line Array " + label))
        x = (low[0] + high[0]) / 2
        rear = high[1] - .085
        # Follow the back of the cabinet columns so the front grille and fly points stay readable.
        for z in (low[2] + .24, low[2] + .87, low[2] + 1.51):
            batch.box((x + sign * .302, rear, z), (.106, .029, .092), "Graphite")
            for offset in (-.025, .025):
                batch.cylinder((x + sign * .302 + offset, rear + .020, z),
                               .010, .012, "Hardware", (0, 1, 0), sides=8)
        points = (
            (x + sign * .30, rear + .03, low[2] + .87),
            (x + sign * .35, rear + .07, low[2] + 1.26),
            (x + sign * .33, rear + .05, low[2] + 1.66),
            (x + sign * .29, rear + .08, high[2] - .40),
            (x + sign * .22, rear + .04, high[2] - .19),
        )
        for a, b in zip(points, points[1:]):
            batch.beam(a, b, .023, "Graphite")
    return batch.make()


def column_and_tread_fittings(scene, palette):
    batch = Batch(collection(scene, "ARCHITECTURE"), palette, FITTINGS)
    for identifier in ("West", "East"):
        sign = -1 if identifier == "West" else 1
        for index in range(1, 5):
            low, _ = bounds(part(scene, f"Solid_{identifier}Column{index}"))
            x = sign * 7.90
            y = low[1] - .012
            # Small endcaps and independent bronze rails frame the existing opal without shading it.
            for z in (.341, 1.440):
                batch.softened((x, y - .006, z), (.087, .036, .031), "Bronze", .004)
                batch.cylinder((x, y - .025, z), .006, .004, "Hardware", (0, -1, 0), sides=8)
            for dx in (-.038, .038):
                batch.box((x + dx, y - .010, .89), (.007, .024, 1.06), "Graphite")

        for index in range(1, 6):
            low, high = bounds(part(scene, f"Walk_Stage{identifier}Step{index}"))
            x = (low[0] + high[0]) / 2
            width = high[0] - low[0] - .16
            y = low[1] - .0015
            z = high[2] - .049
            # The metal strip is placed on the riser, below the retained amber edge.
            batch.box((x, y, z), (width, .005, .018), "Graphite")
            batch.box((x, y - .003, z + .003), (width - .04, .003, .0035), "Bronze")
    return batch.make()


def apply_stage_detail(scene=None):
    """Return the new visual-only Blender batches; no canonical objects are changed."""
    scene = scene if scene is not None else bpy.context.scene
    if any(scene.objects.get(name) for name in STAGE_DETAIL_NAMES):
        raise ValueError("Stage detailing has already been applied to this scene.")
    bpy.context.view_layer.update()
    palette = materials()
    additions = (
        console_controls(scene, palette),
        ceiling_and_array_rigging(scene, palette),
        column_and_tread_fittings(scene, palette),
    )
    for obj in additions:
        obj["visual_only"] = True
        obj["world_render_01_module"] = "stage_architecture"
    bpy.context.view_layer.update()
    return additions
