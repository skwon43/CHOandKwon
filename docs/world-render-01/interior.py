"""Original seating, tabletop fixtures and bar detail for SUBLEVEL 01.

Run after importing the venue into the current Blender scene. Object names,
transforms, props, collision meshes and seat anchors remain the asset contract.
Export the returned changes and rebake the selected lightmap receivers.
"""

from math import cos, pi, sin
from pathlib import Path
from random import Random
import re
import sys

import bpy
from mathutils import Vector

HERE = Path(__file__).resolve().parent
sys.dont_write_bytecode = True
sys.path[:0] = [str(HERE.parent / folder) for folder in (
    "world-art-01", "world-art-02", "world-blender-01",
)]

from build_lounge import cushion, sofa as hero_sofa, table_detail as hero_service
from lounge_assets import Furnish, mesh_from
from stage_assets import Batch, pbr

SIDE_SOFAS = re.compile(r"AR2 (East|West)Sofa[1-5]")
SIDE_TABLES = re.compile(r"AR2 (East|West)Table[1-5]")
SIDE_LAMPS = re.compile(r"AR2 Lamp (East|West)Table[1-5]")
SMALL_PLANTS = re.compile(r"AR2 (East|West) Table Plant [1-5]|AR2 Front Table Plant")
STOOLS = re.compile(r"AR2 Bar \| Stool [1-4] finished asset")
HERO_SOFA = "AR2 WestSofa3"
HERO_TABLE = "AR2 WestTable3"
HERO_LAMP = "AR2 Lamp WestTable3"
HERO_SERVICE = "WB1 | West lounge table service"
BAR = "AR2 Bar | "
COUNTER = BAR + "Counter cabinet and stone worktop"
SHELF = BAR + "Framed back-bar cabinets and shelves"
STOCK = BAR + "Curated shelf bottles and glasses"
COUNTER_SERVICE = BAR + "Grouped counter service items and lamps"
BAR_PENDANTS = "Visual | Three brass counter pendants"

# Keep the exact chair support planes and the existing bar shelf tread heights.
SHELF_LEVELS = (1.265, 1.827, 2.389)
BAR_PENDANT_CENTERS = (-14.54, -13.055, -11.58)


def finish_materials(*, pilot_only):
    """Use the approved pilot PBR maps and the venue's authored bar finishes."""
    names = {
        "Leather": "ART | WB1 Leather_Black",
        "Stone": "ART | WB1 Stone_Black",
        "Welt": "WB1 Leather | Burnished welt",
        "Thread": "WB1 Leather | Charcoal thread",
        "Metal": "WB1 Metal_Black",
        "Brass": "WB1 Metal_Brass",
        "Opal": "WB1 Emissive_Amber | Table diffuser",
        "Glass": "WB1 Glass | Smoked lowball",
        "Liquid": "WB1 Glass | Amber inside tumbler",
        "Glaze": "WB1 Ceramic | Dark glaze",
        "Leaf": "WB1 Foliage | Olive leaves",
        "Stem": "WB1 Foliage | Branch",
    }
    if not pilot_only:
        names.update({
            "Wood": "AR2 Bar | Smoked oak cabinetry",
            "ShelfBack": "AR2 Bar | Amber shelf backplate",
            "BottleAmber": "AR2 Bar | Amber bottle glass",
            "BottleOlive": "AR2 Bar | Olive bottle glass",
            "BottleSmoke": "AR2 Bar | Smoky bottle glass",
            "BottleCeramic": "AR2 Bar | Ivory ceramic bottle",
            "Paper": "AR2 Bar | Warm unbranded stock",
        })
    materials = {key: bpy.data.materials[name] for key, name in names.items()}
    if not pilot_only:
        materials["BarGlass"] = pbr("WR1 | Brushed smoked glass", (.21, .174, .136), .18, .28)
    return materials


def select(names, pattern, *, except_name=None):
    return sorted(name for name in names if name != except_name and pattern.fullmatch(name))


def seat_bench(collection, materials, width, depth, seats, height, rise=0):
    batch = Furnish(collection, materials, "WR1 | Shaped sofa")
    arm = .13 if seats == 2 else .16
    pad_depth = .50 if depth < .8 else .55
    pitch = (width - arm * 2) / seats
    batch.softened((0, -.046, .071), (width - .12, depth - .14, .088), "Metal", .014)
    for x in (-width * .406, width * .406):
        for y in (-depth * .32, depth * .28):
            batch.box((x, y, .030), (.11, .067, .06), "Metal")
    cushion(batch, (0, -.004, .108), (width - .012, depth - .006, .211), .103, 2)
    cushion(batch, (0, -depth / 2 + .117, .279), (width - .079, .224, height - .279),
            .084, 2, lean=-.022)
    for index in range(seats):
        x = -width / 2 + arm + (index + .5) * pitch
        y = depth / 2 - pad_depth / 2
        cushion(batch, (x, y, .305), (pitch - .023, pad_depth - .004, .145),
                .084, 2, compression=.008, welt=True)
        cushion(batch, (x, y - pad_depth / 2 - .017, .416),
                (pitch - .031, .194, height - .454), .074, 2, lean=-.063)
    for side in (-1, 1):
        center = side * (width / 2 - arm / 2)
        cushion(batch, (center, -.016, .263), (arm, depth - .103, .347),
                .061, 2, welt=True)
    if rise:
        for v in batch.verts:
            v.y += rise * (2 * v.x / width) ** 2
    return mesh_from(batch)


def dressing_table(collection, materials, *, oval=False):
    width, depth = (2.15, .95) if oval else (.94, .52)
    batch = Furnish(collection, materials, "WR1 | Stone and brass table")
    batch.tabletop(width, depth, .44, oval)
    across = width * (.395 if oval else .454)
    reach = depth * (.346 if oval else .421)
    for x in (-across, across):
        for y in (-reach, reach):
            batch.beam((x * .96, y * .96, .012), (x, y, .381), .025, "Brass")
            batch.box((x * .96, y * .96, .007), (.027, .027, .014), "Metal")
        batch.beam((x, -reach, .369), (x, reach, .369), .02, "Brass")
    for y in (-reach, reach):
        batch.beam((-across, y, .369), (across, y, .369), .019, "Brass")
    return mesh_from(batch)


def lamp_parts(batch, center, scale=1, sides=18):
    def profile(points, material):
        batch.profile(center, tuple((z * scale, r * scale) for z, r in points), material, sides=sides)

    profile(((0, .049), (.005, .066), (.014, .067), (.026, .054)), "Metal")
    profile(((.026, .037), (.036, .040), (.045, .021), (.130, .012), (.144, .030)), "Brass")
    profile(((.140, .081), (.147, .095), (.160, .094), (.185, .079),
             (.207, .052), (.224, .008)), "Brass")
    profile(((.133, .060), (.136, .084), (.146, .085)), "Opal")


def table_lamp(collection, materials, scale=1):
    batch = Batch(collection, materials, "WR1 | Spun brass dome table lamp")
    lamp_parts(batch, (0, 0, 0), scale)
    temporary = batch.make()
    for face in temporary.data.polygons:
        face.use_smooth = face.loop_total == 4
    mesh = temporary.data
    bpy.data.objects.remove(temporary, do_unlink=True)
    return mesh


def setting_plant(collection, materials, scale):
    batch = Batch(collection, materials, "WR1 | Tabletop rubber plant")
    batch.profile((0, 0, 0), ((0, .041 * scale), (.011 * scale, .054 * scale),
                             (.067 * scale, .061 * scale), (.077 * scale, .059 * scale)), "Glaze", sides=12)
    for index in range(8):
        angle = index * 2.399963
        forward = Vector((cos(angle), sin(angle), 0))
        across = Vector((-sin(angle), cos(angle), 0))
        origin = Vector((0, 0, .065 * scale))
        crown = origin + scale * (forward * (.036 + .004 * (index % 3)) + Vector((0, 0, .088 + .023 * index)))
        length = (.054 + .006 * (index % 4)) * scale
        wing = crown + forward * (length * .47) + Vector((0, 0, .018 * scale))
        tip = crown + forward * length - Vector((0, 0, .002 * scale))
        batch.beam(origin, crown, .0037 * scale, "Stem")
        batch.poly((crown, wing - across * .017 * scale, tip,
                    wing + across * .017 * scale, wing + Vector((0, 0, .010 * scale))),
                   ((0, 1, 4), (1, 2, 4), (2, 3, 4), (3, 0, 4)), "Leaf", smooth=True)
    return mesh_from(batch)


def bar_stool(collection, materials):
    batch = Furnish(collection, materials, "WR1 | Bar stool shared")
    batch.upholstered((0, 0, .654), (.46, .455, .096), "Leather", .071)
    batch.upholstered((0, -.190, .835), (.422, .091, .146), "Leather", .029, lean=-.016)
    batch.softened((0, 0, .652), (.429, .404, .033), "Metal", .011)
    for side in (-1, 1):
        for depth in (-1, 1):
            batch.beam((side * .206, depth * .194, .022),
                       (side * .159, depth * .147, .657), .022, "Metal")
            batch.box((side * .206, depth * .194, .009), (.030, .030, .017), "Metal")
        batch.beam((side * .181, .215, .294), (side * .177, -.177, .294), .020, "Brass")
        batch.beam((side * .189, -.118, .657), (side * .189, -.194, .953), .030, "Metal")
    batch.cylinder((0, .218, .294), .016, .43, "Brass", (1, 0, 0), sides=12)
    return mesh_from(batch)


def counter(collection, materials):
    batch = Furnish(collection, materials, "WR1 | Counter front and stone slab")
    batch.tabletop(.72, 4.63, 1.10, False)
    batch.softened((.145, 0, .493), (.40, 4.52, .988), "Wood", .023)
    batch.box((.116, 0, .062), (.394, 4.49, .124), "Metal")
    for index in range(31):
        y = (index - 15) * .138
        batch.box((-.071, y, .542), (.033, .031, .769), "Metal")
    for y in (-2.234, 2.234):
        batch.softened((.015, y, .522), (.57, .092, 1.044), "Metal", .010)
    for z in (.122, 1.008):
        batch.box((-.207, 0, z), (.039, 4.34, .020), "Brass")
        batch.box((-.196, 0, z - .013), (.027, 4.26, .009), "Opal")
    return mesh_from(batch)


def back_bar(collection, materials):
    batch = Furnish(collection, materials, "WR1 | Cabinet and bottle shelves")
    batch.softened((.024, 0, .554), (.39, 4.54, 1.108), "Wood", .016)
    batch.box((.176, 0, 2.084), (.098, 4.57, 2.018), "Metal")
    batch.box((0, 0, 3.043), (.438, 4.59, .104), "Metal")
    for index, z in enumerate(SHELF_LEVELS):
        batch.box((0, 0, z - .026), (.430, 4.54, .052), "Metal")
        batch.box((-.208, 0, z - .022), (.025, 4.52, .015), "Brass")
        height = (SHELF_LEVELS[index + 1] if index < 2 else 3.024)
        batch.box((-.181, 0, height - .043), (.027, 4.53, .012), "Opal")
        batch.poly(((.119, -2.267, z), (.119, -2.267, height - .051),
                    (.119, 2.267, height - .051), (.119, 2.267, z)),
                   ((0, 1, 2, 3),), "ShelfBack", uv=((0, 0), (0, 1), (2, 1), (2, 0)))
    for y in (-2.273, -.766, .766, 2.273):
        batch.box((-.004, y, 2.087), (.445, .041, 1.976), "Metal")
        batch.box((-.218, y, 2.087), (.015, .029, 1.93), "Brass")
    for index in range(6):
        y = (index - 2.5) * .743
        batch.box((-.183, y, .561), (.058, .726, .951), "Metal")
        batch.box((-.220, y, .914), (.018, .110, .015), "Brass")
    return mesh_from(batch)


BOTTLES = (
    ("BottleAmber", .046, .257, .40, 8),
    ("BottleOlive", .036, .292, .37, 10),
    ("BottleSmoke", .044, .218, .48, 10),
    ("BottleCeramic", .043, .270, .49, 8),
)


def bottle(batch, position, variant, scale=1, label=True):
    material, radius, height, neck, sides = BOTTLES[variant]
    radius, height = radius * scale, height * scale
    batch.profile(position, ((0, .83 * radius), (.009 * scale, radius), (.63 * height, radius),
                             (.77 * height, .73 * radius), (.83 * height, neck * radius),
                             (.95 * height, neck * radius)), material, sides=sides)
    batch.profile(position, ((.945 * height, neck * radius), (.952 * height, 1.13 * neck * radius),
                             (height, 1.10 * neck * radius)), "Brass", sides=8)
    if not label:
        return
    # Compact wrap label on the shelf's aisle-facing x-negative half.
    verts = []
    angles = (pi - .70, pi - .23, pi + .23, pi + .70)
    for z in (.22 * height, .42 * height):
        for angle in angles:
            r = radius + .0015
            verts.append(Vector(position) + Vector((r * cos(angle), r * sin(angle), z)))
    batch.poly(verts, ((0, 1, 5, 4), (1, 2, 6, 5), (2, 3, 7, 6)), "Paper")


def tumbler(batch, position, tall=False):
    height = .125 if tall else .082
    radius = .032 if tall else .038
    batch.profile(position, ((0, radius * .88), (.006, radius * .91), (height, radius),
                             (height, radius - .003), (.012, radius - .006)), "BarGlass", sides=10)


def shelf_stock(collection, materials):
    batch = Batch(collection, materials, "WR1 | Batched shelf props")
    random = Random(122601)
    patterns = ((0, 1, 0, 2, 1, 3), (2, 1, 1, 0, 2, 3), (1, 3, 2, 0, 0, 1))
    for tier, z in enumerate(SHELF_LEVELS):
        for bay in range(3):
            base = (bay - 1) * 1.51
            for column in range(8):
                x = -.018 + random.uniform(-.015, .016)
                y = base + (column - 3.5) * .162 + random.uniform(-.010, .010)
                if tier == 0 and bay == 0 and column < 3:
                    tumbler(batch, (x, y, z), tall=column == 1)
                else:
                    bottle(batch, (x, y, z), patterns[(tier + bay) % 3][column % 6],
                           random.uniform(.87, 1.01), label=(column + tier) % 5 != 0)
    return mesh_from(batch)


def counter_service(collection, materials):
    batch = Batch(collection, materials, "WR1 | Batched counter tableware")
    # This existing object is 2 cm below ground (original GLB contract).
    z = 1.12
    for y in (-1.73, 1.68):
        lamp_parts(batch, (.007, y, z), 1.15, sides=16)
    for x, y, variant in ((.124, -1.20, 2), (.144, .52, 0), (.101, 1.12, 1)):
        bottle(batch, (x, y, z), variant, .96)
    for x, y in ((-.024, -1.16), (-.029, -.36), (.034, -.17), (-.038, .44), (-.016, 1.25)):
        tumbler(batch, (x, y, z), tall=y < 0)
    return mesh_from(batch)


def pendants(collection, materials):
    batch = Batch(collection, materials, "WR1 | Recessed counter pendants")
    for y in BAR_PENDANT_CENTERS:
        lamp = (10.72, y, 2.81)
        batch.profile(lamp, ((0, .180), (.021, .210), (.073, .206), (.126, .169),
                             (.175, .095), (.194, .029)), "Brass", sides=20)
        batch.profile(lamp, ((-.009, .155), (-.004, .176), (.001, .180)), "Opal", sides=20)
        batch.beam((10.72, y, 3.004), (10.72, y, 5.969), .014, "Metal")
        batch.cylinder((10.72, y, 5.969), .084, .040, "Metal", sides=12)
    temporary = batch.make()
    for face in temporary.data.polygons:
        face.use_smooth = face.loop_total == 4
    mesh = temporary.data
    bpy.data.objects.remove(temporary, do_unlink=True)
    return mesh


def from_object(obj):
    mesh = obj.data
    bpy.data.objects.remove(obj, do_unlink=True)
    return mesh


def apply_interior(*, pilot_only=False):
    """Replace mesh data on canonical existing objects and return changed names.

    The WestSofa3 and WestTable3 receivers stay unique. Repeating occurrences
    share their mesh data so the existing renderer can instance each family.
    """
    scene = bpy.context.scene
    collection = scene.collection
    names = set(scene.objects.keys())
    materials = finish_materials(pilot_only=pilot_only)
    changed = []

    def install(targets, mesh):
        for name in targets:
            target = scene.objects[name]
            if target.type != "MESH":
                raise TypeError(f"Expected model occurrence {name} to be a mesh")
            target.data = mesh
            changed.append(name)

    install([HERO_SOFA], from_object(hero_sofa(collection, materials, detail=4)))
    install([HERO_TABLE], dressing_table(collection, materials))
    install([HERO_LAMP], table_lamp(collection, materials))
    install([HERO_SERVICE], from_object(hero_service(collection, materials, detail=4)))
    if pilot_only:
        return tuple(changed)

    install(select(names, SIDE_SOFAS, except_name=HERO_SOFA),
            seat_bench(collection, materials, 2.02, .71, 2, .86))
    for name, w, d, seats, rise in (
        ("AR2 FrontLoungeEnd", 2.14, .91, 2, .025),
        ("AR2 FrontLoungeRear", 4.92, .96, 5, .045),
    ):
        install([name], seat_bench(collection, materials, w, d, seats, .91, rise))
    install(select(names, SIDE_TABLES, except_name=HERO_TABLE), dressing_table(collection, materials))
    install(["AR2 Front Oval Coffee Table"], dressing_table(collection, materials, oval=True))
    install(select(names, SIDE_LAMPS, except_name=HERO_LAMP), table_lamp(collection, materials))
    install(["AR2 Lamp FrontLoungeTable"], table_lamp(collection, materials, scale=.30 / .224))
    install(select(names, SMALL_PLANTS), setting_plant(collection, materials, scale=.91))
    install(["AR2 Front Side Console Rubber Plant"], setting_plant(collection, materials, scale=1.37))
    install(select(names, STOOLS), bar_stool(collection, materials))
    for name, builder in ((COUNTER, counter), (SHELF, back_bar), (STOCK, shelf_stock),
                          (COUNTER_SERVICE, counter_service), (BAR_PENDANTS, pendants)):
        install([name], builder(collection, materials))
    return tuple(changed)
