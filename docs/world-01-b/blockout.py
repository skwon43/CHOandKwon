"""Build the WORLD-01-B club from its local, meter-based blockout plan."""

import argparse
import json
from math import cos, pi, radians, sin, tan
from pathlib import Path
import sys

import bpy
from mathutils import Vector


ROOT = Path(__file__).resolve().parent
SCENE_NAME = "WORLD-01-B Underground Club"
CAMERA_IDS = tuple(f"REF-{index:02d}" for index in range(1, 6))
COLLECTION_NAMES = (
    "Architecture", "Ceiling", "Stage", "Lounge", "Bar", "Lighting",
    "GameplayMarkers", "Collision", "Cameras",
)
PALETTE = {
    "Concrete": (0.35, 0.36, 0.40),
    "Concrete Dark": (0.19, 0.21, 0.24),
    "Ceiling": (0.123, 0.145, 0.169),
    "Dance Floor": (0.29, 0.33, 0.385),
    "Terrace": (0.38, 0.35, 0.30),
    "Steel": (0.080, 0.098, 0.125),
    "Metal Edge": (0.23, 0.27, 0.31),
    "Upholstery": (0.074, 0.091, 0.114),
    "Upholstery Detail": (0.12, 0.14, 0.17),
    "Bar": (0.24, 0.16, 0.106),
    "Warm Accent": (0.86, 0.56, 0.25),
    "Restricted": (0.74, 0.38, 0.15),
    "Screen": (0.12, 0.14, 0.24),
    "Screen Violet": (0.29, 0.18, 0.45),
    "Screen Teal": (0.11, 0.38, 0.42),
    "Scale Guide": (0.77, 0.90, 0.17),
}


def material(name, rgb):
    mat = bpy.data.materials.new(name)
    mat.diffuse_color = (*rgb, 1)
    mat.use_nodes = True
    surface = mat.node_tree.nodes["Principled BSDF"]
    surface.inputs["Base Color"].default_value = (*rgb, 1)
    surface.inputs["Roughness"].default_value = 0.79
    if name in {"Steel", "Metal Edge"}:
        surface.inputs["Metallic"].default_value = 0.32
    return mat


def box_points(size):
    x, y, z = (length / 2 for length in size)
    return [(-x, -y, -z), (x, -y, -z), (x, y, -z), (-x, y, -z),
            (-x, -y, z), (x, -y, z), (x, y, z), (-x, y, z)]


BOX_FACES = ((3, 2, 1, 0), (0, 1, 5, 4), (1, 2, 6, 5),
             (2, 3, 7, 6), (3, 0, 4, 7), (4, 5, 6, 7))


class Parts:
    """Assemble components as a single named object with shared material slots."""

    def __init__(self, blockout, collection, name):
        self.blockout = blockout
        self.collection = collection
        self.name = name
        self.vertices = []
        self.faces = []
        self.material_names = []

    def poly(self, vertices, faces, mat):
        offset = len(self.vertices)
        self.vertices.extend(vertices)
        self.faces.extend(tuple(offset + index for index in face) for face in faces)
        self.material_names.extend([mat] * len(faces))

    def box(self, pos, size, mat, *, angle=0):
        cx, cy, cz = pos
        c, s = cos(angle), sin(angle)
        self.poly([(cx + x * c - y * s, cy + x * s + y * c, cz + z)
                   for x, y, z in box_points(size)], BOX_FACES, mat)

    def tube(self, start, end, width, mat):
        start, end = Vector(start), Vector(end)
        delta = end - start
        middle = (start + end) / 2
        orientation = delta.to_track_quat("Z", "Y")
        self.poly([middle + orientation @ Vector(point)
                   for point in box_points((width, width, delta.length))], BOX_FACES, mat)

    def cylinder(self, pos, radius, depth, mat, *, sides=12):
        x, y, z = pos
        bottom = z - depth / 2
        top = z + depth / 2
        vertices = [(x + radius * cos(index * 2 * pi / sides),
                     y + radius * sin(index * 2 * pi / sides), level)
                    for level in (bottom, top) for index in range(sides)]
        faces = [tuple(reversed(range(sides))), tuple(range(sides, 2 * sides))]
        for index in range(sides):
            next_index = (index + 1) % sides
            faces.append((index, next_index, next_index + sides, index + sides))
        self.poly(vertices, faces, mat)

    def make(self):
        mesh = bpy.data.meshes.new(self.name)
        mesh.from_pydata(self.vertices, [], self.faces)
        mesh.update()
        obj = bpy.data.objects.new(self.name, mesh)
        self.blockout.collections[self.collection].objects.link(obj)
        index_by_material = {}
        for polygon, name in zip(mesh.polygons, self.material_names):
            if name not in index_by_material:
                index_by_material[name] = len(mesh.materials)
                mesh.materials.append(self.blockout.materials[name])
            polygon.material_index = index_by_material[name]
        return obj


class Blockout:
    def __init__(self):
        self.scene = bpy.data.scenes.new(SCENE_NAME)
        self.scene.unit_settings.system = "METRIC"
        self.scene.unit_settings.scale_length = 1.0
        self.collections = {}
        for name in COLLECTION_NAMES:
            collection = bpy.data.collections.new(name)
            self.scene.collection.children.link(collection)
            self.collections[name] = collection
        self.materials = {name: material(name, rgb) for name, rgb in PALETTE.items()}
        self.roof = self.collections["Ceiling"]
        self.collections["Collision"].hide_render = True
        self.collections["Collision"].hide_viewport = True

    def parts(self, collection, name):
        return Parts(self, collection, name)

    def box(self, collection, name, pos, size, mat):
        builder = self.parts(collection, name)
        builder.box(pos, size, mat)
        return builder.make()

    def world_transform(self, camera, target):
        view = Vector(target) - camera.location
        camera.rotation_euler = view.to_track_quat("-Z", "Y").to_euler()

    def camera(self, ref_id, eye, target, *, lens=30, ortho=None):
        data = bpy.data.cameras.new(ref_id)
        data.lens = lens
        data.clip_start = 0.07
        data.clip_end = 180
        if ortho is not None:
            data.type = "ORTHO"
            data.ortho_scale = ortho
        camera = bpy.data.objects.new(ref_id, data)
        self.collections["Cameras"].objects.link(camera)
        camera.location = eye
        self.world_transform(camera, target)
        camera["ref_id"] = ref_id
        camera["target"] = target
        return camera

    def area(self, name, position, target, color, energy, size):
        handle = bpy.data.lights.new(name, "AREA")
        handle.energy = energy
        handle.color = color
        handle.shape = "DISK"
        handle.size = size
        obj = bpy.data.objects.new(name, handle)
        self.collections["Lighting"].objects.link(obj)
        obj.location = position
        self.world_transform(obj, target)


def configure_render(club):
    scene = club.scene
    scene.render.resolution_x = 1280
    scene.render.resolution_y = 720
    scene.render.resolution_percentage = 100
    scene.render.image_settings.file_format = "PNG"
    scene.render.image_settings.color_mode = "RGB"
    scene.render.engine = "BLENDER_WORKBENCH"
    if scene.world is None:
        scene.world = bpy.data.worlds.new("Club Preview")
    scene.world.color = (0.030, 0.036, 0.048)
    scene.view_settings.view_transform = "Standard"
    configure_shading(scene.display.shading)


def plan_surface(club, spec):
    x0, y0, x1, y1 = spec["bounds"]
    z0, z1 = spec["z0"], spec["z1"]
    top = [z0, z1, z1, z0] if spec["axis"] == "x" else [z0, z0, z1, z1]
    coords = [(x0, y0), (x1, y0), (x1, y1), (x0, y1)]
    vertices = [(x, y, -0.22) for x, y in coords]
    vertices.extend((x, y, z) for (x, y), z in zip(coords, top))
    identifier = spec["id"]
    elevated = abs(z0) > 0.01 or abs(z1) > 0.01
    if "stage" in identifier.lower():
        group, mat = "Stage", "Concrete Dark"
    elif elevated:
        group, mat = "Architecture", "Terrace"
    else:
        group, mat = "Architecture", "Concrete Dark"
    builder = club.parts(group, f"Walk_{identifier}")
    builder.poly(vertices, BOX_FACES, mat)
    obj = builder.make()
    obj["plan_id"] = identifier
    obj["walk_surface_id"] = identifier
    obj["kind"] = spec["kind"]
    obj["public"] = spec["public"]


def plan_collision(club, spec):
    minimum, maximum = spec["min"], spec["max"]
    size = tuple(b - a for a, b in zip(minimum, maximum))
    pos = tuple((a + b) / 2 for a, b in zip(minimum, maximum))
    identifier = spec["id"]
    collider = club.box("Collision", f"Collider_{identifier}", pos, size, "Scale Guide")
    collider.display_type = "WIRE"
    collider.hide_render = True
    collider["plan_id"] = identifier
    collider["collision_id"] = identifier
    collider["kind"] = spec["kind"]
    if spec["kind"] == "architecture":
        mat = "Concrete Dark" if "wall" in identifier.lower() or identifier.startswith("Outer") else "Concrete"
        cutaway_wall = identifier in {"OuterEast", "FacadeWest", "FacadeEast", "FacadeHeader"}
        split_height = 2.15
        if cutaway_wall and minimum[2] >= split_height:
            solid = club.box("Ceiling", f"Ceiling_{identifier}_cap", pos, size, mat)
        elif cutaway_wall:
            lower_size = (*size[:2], split_height - minimum[2])
            lower_pos = (*pos[:2], (minimum[2] + split_height) / 2)
            solid = club.box("Architecture", f"Solid_{identifier}", lower_pos, lower_size, mat)
            upper_size = (*size[:2], maximum[2] - split_height)
            upper_pos = (*pos[:2], (split_height + maximum[2]) / 2)
            cap = club.box("Ceiling", f"Ceiling_{identifier}_cap", upper_pos, upper_size, mat)
            cap["plan_id"] = identifier
        else:
            solid = club.box("Architecture", f"Solid_{identifier}", pos, size, mat)
        solid["plan_id"] = identifier


def plan_camera(club, spec):
    options = {}
    if spec["projection"] == "ortho":
        options["ortho"] = spec["ortho_scale"]
    else:
        options["lens"] = 18 / tan(radians(spec["hfov_deg"]) / 2)
    return club.camera(spec["id"], spec["position"], spec["target"], **options)


def entry_details(club):
    entry = club.parts("Architecture", "Entry portal and threshold rails")
    for sign in (-1, 1):
        entry.box((sign * 2.388, -13.03, 1.85), (0.17, 0.38, 3.70), "Steel")
        entry.box((sign * 2.345, -13.24, 1.65), (0.044, 0.025, 2.68), "Warm Accent")
        entry.box((sign * 2.37, -15.89, 1.55), (0.11, 0.10, 3.10), "Metal Edge")
        entry.box((sign * 2.34, -15.95, 1.55), (0.039, 0.022, 2.72), "Warm Accent")
    entry.box((0, -13.04, 3.83), (4.72, 0.36, 0.22), "Steel")
    entry.box((0, -13.25, 3.76), (4.54, 0.030, 0.039), "Warm Accent")
    entry.box((0, -15.88, 0.011), (4.56, 0.14, 0.022), "Metal Edge")
    entry.make()


def roof_and_rig(club):
    club.box("Ceiling", "Ceiling_Slab", (0, 0, 6.14), (24.58, 32.58, 0.28), "Ceiling")
    roof_grid = club.parts("Ceiling", "Ceiling_Service_ribs")
    for y in (-14, -9, -4, 1, 6, 11, 15):
        roof_grid.box((0, y, 5.87), (24.25, 0.20, 0.25), "Concrete")
    for x in (-7.8, 7.8):
        roof_grid.box((x, 0, 5.74), (0.29, 31.9, 0.28), "Concrete")
    roof_grid.make()
    for index, y in enumerate((-7.6, -1.3, 5.0, 10.3), 1):
        rig = club.parts("Architecture", f"Truss cross-span {index:02d}")
        for dy in (-0.17, 0.17):
            for z in (5.10, 5.48):
                rig.tube((-7.75, y + dy, z), (7.75, y + dy, z), 0.065, "Steel")
        for step in range(12):
            left = -7.75 + 1.292 * step
            right = left + 1.292
            for dy in (-0.17, 0.17):
                bottom, top = (5.10, 5.48) if step % 2 == 0 else (5.48, 5.10)
                rig.tube((left, y + dy, bottom), (right, y + dy, top), 0.038, "Metal Edge")
        for x in (-7.2, -4.8, -2.4, 0, 2.4, 4.8, 7.2):
            rig.box((x, y, 4.96), (0.27, 0.28, 0.28), "Steel")
            rig.box((x, y, 4.810), (0.16, 0.18, 0.026),
                    "Screen Violet" if int(abs(x) * 2) % 2 == 1 else "Screen Teal")
        rig.make()


def dance_floor_edges(club):
    lines = club.parts("Architecture", "Dance floor perimeter inlay")
    # Low, flush inlay denotes the measured dance floor while the main slab stays walkable.
    lines.poly([(-7, -10.5, 0.0025), (7, -10.5, 0.0025),
                (7, 7.5, 0.0025), (-7, 7.5, 0.0025)], [(0, 1, 2, 3)], "Dance Floor")
    for sign in (-1, 1):
        lines.box((sign * 7.0, -1.5, 0.003), (0.030, 18, 0.004), "Metal Edge")
    lines.box((0, -10.5, 0.003), (14, 0.030, 0.004), "Metal Edge")
    obj = lines.make()
    obj["visual_only"] = True


def stage(club, surfaces):
    units = club.parts("Stage", "DJ booth and control mockups")
    units.box((0, 10.15, 1.29), (4.25, 1.02, 1.08), "Steel")
    units.box((0, 10.13, 1.85), (4.37, 1.13, 0.11), "Metal Edge")
    units.box((0, 9.617, 1.36), (3.97, 0.055, 0.67), "Concrete Dark")
    units.box((0, 9.574, 1.15), (3.80, 0.030, 0.051), "Screen Teal")
    for x in (-1.38, 1.38):
        units.box((x, 10.17, 1.95), (0.9, 0.62, 0.085), "Steel")
        units.cylinder((x, 10.17, 2.021), 0.225, 0.037, "Metal Edge")
    units.box((0, 10.17, 1.95), (0.85, 0.62, 0.085), "Steel")
    for x in (-0.23, -0.08, 0.08, 0.23):
        units.cylinder((x, 10.3, 2.018), 0.036, 0.057, "Metal Edge", sides=8)
    units.make()

    panel = club.parts("Stage", "LED wall placeholder")
    panel.box((0, 12.24, 3.18), (10.55, 0.19, 3.24), "Steel")
    for index in range(7):
        x = (index - 3) * 1.48
        mat = ("Screen Violet", "Screen Violet", "Screen", "Screen",
               "Screen", "Screen Teal", "Screen Teal")[index]
        panel.box((x, 12.123, 3.18), (1.462, 0.050, 3.06), mat)
    panel.box((0, 12.081, 1.65), (10.32, 0.036, 0.028), "Metal Edge")
    panel.box((0, 12.081, 4.71), (10.32, 0.036, 0.028), "Metal Edge")
    panel.make()
    for side in (-1, 1):
        x = side * 5.75
        units = club.parts("Stage", f"Audio stack {'L' if side < 0 else 'R'}")
        for i in range(5):
            z = 4.69 - i * 0.36
            units.box((x, 9.97 + i * 0.055, z), (0.75, 0.74, 0.32), "Steel", angle=side * 0.06)
            units.box((x, 9.59 + i * 0.055, z), (0.63, 0.056, 0.245), "Concrete Dark")
        units.tube((x, 10.08, 4.85), (x, 10.28, 5.45), 0.065, "Metal Edge")
        for dx in (-0.47, 0.47):
            for z in (1.04, 1.59):
                units.box((x + dx, 10.05, z), (0.90, 0.96, 0.52), "Steel")
                units.box((x + dx, 9.549, z), (0.78, 0.063, 0.41), "Concrete Dark")
        units.make()
    monitors = club.parts("Stage", "Stage front monitors")
    for x in (-3.55, -1.82, 1.82, 3.55):
        vertices = [(x + dx, y, z) for dx, y, z in (
            (-0.34, 8.21, 0.75), (0.34, 8.21, 0.75), (0.34, 8.71, 0.75), (-0.34, 8.71, 0.75),
            (-0.34, 8.21, 0.98), (0.34, 8.21, 0.98), (0.34, 8.71, 1.11), (-0.34, 8.71, 1.11),
        )]
        monitors.poly(vertices, BOX_FACES, "Steel")
        monitors.box((x, 8.72, 0.96), (0.56, 0.026, 0.22), "Concrete Dark")
    monitors.make()
    trim = club.parts("Stage", "Stage safety edge and landing trims")
    trim.box((0, 7.485, 0.689), (13.96, 0.041, 0.056), "Warm Accent")
    for spec in surfaces:
        if spec["id"].startswith("Stage") and spec["kind"] == "step":
            x0, y0, x1, _ = spec["bounds"]
            trim.box(((x0 + x1) / 2, y0 + 0.017, spec["z0"] + 0.004),
                     (x1 - x0 - 0.03, 0.030, 0.009), "Restricted")
    trim.make()


def item_bounds(spec):
    minimum, maximum = spec["min"], spec["max"]
    center = tuple((a + b) / 2 for a, b in zip(minimum, maximum))
    size = tuple(b - a for a, b in zip(minimum, maximum))
    return center, size, minimum[2]


def lounge(club, colliders):
    for side in (-1, 1):
        prefix = "Left" if side < 0 else "Right"
        layout_id = "West" if side < 0 else "East"
        for index in range(1, 6):
            ((x, y, _), (width, length, height), ground) = item_bounds(colliders[f"{layout_id}Sofa{index}"])
            furniture = club.parts("Lounge", f"{prefix} lounge bay {index:02d}")
            furniture.box((x, y, ground + 0.15), (width, length, 0.30), "Steel")
            furniture.box((x, y, ground + 0.38), (width - 0.04, length - 0.16, 0.19), "Upholstery")
            furniture.box((x + side * (width / 2 - 0.096), y, ground + height / 2),
                          (0.192, length, height), "Upholstery Detail")
            for dy in (-length / 2 + 0.07, length / 2 - 0.07):
                furniture.box((x, y + dy, ground + 0.42), (width - 0.03, 0.14, 0.33), "Upholstery Detail")
            obj = furniture.make()
            obj["related_collision_id"] = f"{layout_id}Sofa{index}"
            ((table_x, table_y, _), (table_w, table_l, table_h), ground) = item_bounds(
                colliders[f"{layout_id}Table{index}"])
            furniture = club.parts("Lounge", f"{prefix} lounge table {index:02d}")
            furniture.box((table_x, table_y, ground + table_h - 0.082), (table_w, table_l, 0.083), "Bar")
            furniture.box((table_x, table_y, ground + 0.17), (0.35, 0.69, 0.34), "Steel")
            furniture.cylinder((table_x, table_y, ground + table_h - 0.018), 0.085, 0.036,
                               "Warm Accent", sides=10)
            obj = furniture.make()
            obj["related_collision_id"] = f"{layout_id}Table{index}"

    curved = club.parts("Lounge", "Front-left crescent lounge")
    for identifier, front_axis in (("FrontLoungeRear", "x"), ("FrontLoungeEnd", "y")):
        ((x, y, _), (w, length, _), _) = item_bounds(colliders[identifier])
        if front_axis == "x":
            curved.box((x, y, 0.19), (w - 0.09, length - 0.11, 0.38), "Steel")
            curved.box((x, y + 0.04, 0.43), (w - 0.14, length - 0.23, 0.17), "Upholstery")
            curved.box((x, y - 0.39, 0.60), (w - 0.13, 0.24, 0.61), "Upholstery Detail")
            for setback in range(6):
                xx = x - 2.13 + 0.852 * setback
                curved.box((xx, y - 0.441, 0.55), (0.045, 0.050, 1.10), "Metal Edge")
        else:
            curved.box((x, y, 0.19), (w - 0.12, length - 0.09, 0.38), "Steel")
            curved.box((x + 0.09, y, 0.43), (w - 0.24, length - 0.13, 0.17), "Upholstery")
            curved.box((x - 0.34, y, 0.60), (0.23, length - 0.10, 0.61), "Upholstery Detail")
    # Rounded outer termination and a curved low screen express the crescent at blockout fidelity.
    for index in range(8):
        angle = radians(177 + index * 12)
        x, y = -10.34 + 0.59 * cos(angle), -14.52 + 0.63 * sin(angle)
        curved.box((x, y, 0.59), (0.052, 0.053, 1.18), "Metal Edge", angle=angle)
        curved.box((x, y, 1.20), (0.139, 0.060, 0.058), "Steel", angle=angle + pi / 2)
    ((cx, cy, _), _, _) = item_bounds(colliders["FrontLoungeTable"])
    curved.cylinder((cx, cy, 0.423), 0.60, 0.085, "Bar", sides=18)
    curved.cylinder((cx, cy, 0.21), 0.31, 0.42, "Steel", sides=10)
    curved.cylinder((cx, cy, 0.465), 0.095, 0.03, "Warm Accent", sides=10)
    curved.make()

    trims = club.parts("Lounge", "Side terrace edge lighting strips")
    for sign in (-1, 1):
        # The inner ramp starts at floor level and rises along the side tier.
        trims.tube((sign * 8.19, -10.5, 0.015), (sign * 8.19, -5.1, 0.465),
                   0.039, "Warm Accent")
        for y0, y1 in ((-5.1, 4.0), (5.6, 8.1)):
            trims.box((sign * 8.18, (y0 + y1) / 2, 0.39), (0.038, y1 - y0, 0.040), "Warm Accent")
    trims.make()


def bar(club, colliders):
    ((x, y, _), (w, length, height), _) = item_bounds(colliders["BarCounter"])
    counter = club.parts("Bar", "Right bar service counter")
    counter.box((x, y, (height - 0.10) / 2), (w - 0.08, length - 0.08, height - 0.10), "Bar")
    counter.box((x, y, height - 0.05), (w, length, 0.10), "Metal Edge")
    counter.box((x - w / 2 + 0.035, y, height - 0.128), (0.034, length - 0.14, 0.047), "Warm Accent")
    for index in range(1, 5):
        ((seat_x, seat_y, _), _, seat_ground) = item_bounds(colliders[f"BarStool{index}"])
        counter.cylinder((seat_x, seat_y, seat_ground + 0.37), 0.070, 0.69, "Steel", sides=8)
        counter.cylinder((seat_x, seat_y, seat_ground + 0.7275), 0.19, 0.085, "Upholstery", sides=10)
        counter.cylinder((seat_x, seat_y, seat_ground + 0.05), 0.18, 0.025, "Metal Edge", sides=10)
    counter.make()
    ((x, y, _), (w, length, top), _) = item_bounds(colliders["BarShelf"])
    shelves = club.parts("Bar", "Back bar shelving")
    shelves.box((x + 0.13, y, top / 2), (0.18, length, top), "Steel")
    for z in (1.27, 1.85, 2.43, 3.02):
        shelves.box((x, y, z), (w, length - 0.09, 0.066), "Bar")
        shelves.box((x - w / 2 + 0.023, y, z - 0.034), (0.035, length - 0.11, 0.030), "Warm Accent")
    for dy in (-length / 2 + 0.048, 0, length / 2 - 0.048):
        shelves.box((x, y + dy, 2.10), (0.36, 0.082, 1.82), "Metal Edge")
    shelves.make()


def backstage(club):
    storage = club.parts("Stage", "Backstage work and equipment blocks")
    storage.box((0, 15.45, 0.52), (5.45, 0.75, 1.04), "Concrete Dark")
    storage.box((0, 15.45, 1.08), (5.55, 0.81, 0.12), "Metal Edge")
    for sign in (-1, 1):
        for index, y in enumerate((13.8, 15.0), 1):
            storage.box((sign * 8.95, y, 0.59), (1.36, 0.82, 1.18), "Steel")
            storage.box((sign * 8.95, y - 0.42, 0.59), (1.18, 0.027, 1.04), "Metal Edge")
        storage.box((sign * 7.06, 14.2, 1.52), (0.17, 2.89, 3.04), "Concrete")
    storage.make()


def guide(club, position):
    x, y, z = position
    helper = club.parts("GameplayMarkers", "Scale guide • 1.75 m Blender-only")
    outlines = [
        [(-0.28, 0.04), (-0.18, 0.05), (-0.16, 0.55), (-0.15, 0.92),
         (-0.21, 1.23), (-0.27, 1.28), (-0.38, 0.85)],
        [(0.28, 0.04), (0.18, 0.05), (0.16, 0.55), (0.15, 0.92),
         (0.21, 1.23), (0.27, 1.28), (0.38, 0.85)],
        [(-0.15, 0.92), (0, 0.87), (0.15, 0.92)],
        [(-0.21, 1.23), (-0.08, 1.38), (0.08, 1.38), (0.21, 1.23)],
        [(0.12 * cos(step * pi / 8), 1.618 + 0.12 * sin(step * pi / 8)) for step in range(17)],
        [(0.57, 0.0085), (0.57, 1.7415)],
        [(0.48, 1.7415), (0.70, 1.7415)],
        [(0.48, 0.0085), (0.70, 0.0085)],
    ]
    for line in outlines:
        for first, second in zip(line, line[1:]):
            helper.tube((x + first[0], y, z + first[1]), (x + second[0], y, z + second[1]),
                        0.017, "Scale Guide")
    obj = helper.make()
    obj["height_m"] = 1.75
    obj["purpose"] = "Temporary Blender scale reference"
    return obj


def markers(club, plan):
    for spec in plan:
        identifier = spec["id"]
        marker = bpy.data.objects.new(f"Marker_{identifier}", None)
        club.collections["GameplayMarkers"].objects.link(marker)
        marker.location = spec["position"]
        marker.empty_display_type = "CIRCLE"
        marker.empty_display_size = 0.22
        marker["marker_id"] = identifier
        marker["kind"] = spec["kind"]


def mood_lighting(club):
    for sign in (-1, 1):
        for index, y in enumerate((-13, -8.6, -2.2, 4.2), 1):
            club.area(f"Warm lounge preview {sign:+} {index}", (sign * 10.45, y, 4.7),
                      (sign * 9.9, y + 0.2, 0.0), (1.0, 0.49, 0.19), 260, 1.55)
    for y in (-8, 0, 7):
        club.area(f"Neutral structure preview {y}", (0, y, 5.5),
                  (0, y + 1.1, 0.1), (0.74, 0.82, 1), 125, 7.5)
    club.area("Stage violet preview", (-5.3, 8.35, 5.30), (-1.6, 10.2, 0.75),
              (0.53, 0.14, 1), 830, 3.7)
    club.area("Stage teal preview", (5.3, 8.35, 5.26), (1.6, 10.2, 0.75),
              (0.12, 0.85, 1), 740, 3.8)
    club.area("Stage rear preview", (0, 11.7, 4.85), (0, 9.0, 1.15),
              (0.50, 0.61, 1.0), 380, 4.4)


def build_club(plan):
    """Return an independent club without switching or saving the live scene."""
    club = Blockout()
    for surface in plan["walk_surfaces"]:
        plan_surface(club, surface)
    collision_specs = {spec["id"]: spec for spec in plan["collision_boxes"]}
    for collider in collision_specs.values():
        plan_collision(club, collider)
    entry_details(club)
    roof_and_rig(club)
    dance_floor_edges(club)
    stage(club, plan["walk_surfaces"])
    lounge(club, collision_specs)
    bar(club, collision_specs)
    backstage(club)
    markers(club, plan["markers"])
    scale_marker = next(spec for spec in plan["markers"] if spec["kind"] == "avatar_scale")
    club.scale_guide = guide(club, scale_marker["position"])
    for camera in plan["cameras"]:
        plan_camera(club, camera)
    mood_lighting(club)
    return club


def configure_shading(shading):
    shading.type = "SOLID"
    shading.light = "STUDIO"
    shading.color_type = "MATERIAL"
    shading.background_type = "WORLD"
    shading.show_shadows = True
    shading.show_cavity = True
    shading.cavity_type = "BOTH"
    shading.curvature_ridge_factor = 1.1
    shading.curvature_valley_factor = 0.8
    shading.show_specular_highlight = False


def configure_viewport():
    for screen in bpy.data.screens:
        for area in screen.areas:
            if area.type == "VIEW_3D":
                space = area.spaces.active
                configure_shading(space.shading)
                space.overlay.show_overlays = False
                space.region_3d.view_perspective = "CAMERA"
                space.region_3d.view_camera_zoom = 10


def render_still(scene, output):
    scene.render.filepath = str(output)
    result = bpy.ops.render.render(write_still=True, scene=scene.name)
    if result != {"FINISHED"} or not output.is_file() or not output.stat().st_size:
        raise RuntimeError(f"Render did not produce {output.name}: {result}")


def render_structure(club, output):
    club.scale_guide.hide_render = True
    for ref_id in CAMERA_IDS:
        club.scene.camera = club.scene.objects[ref_id]
        club.roof.hide_render = ref_id == "REF-01"
        render_still(club.scene, output / f"{ref_id.lower()}.png")
    club.roof.hide_render = False
    club.scene.camera = club.scene.objects["REF-04"]
    club.scale_guide.hide_set(False)
    club.scale_guide.hide_render = False
    render_still(club.scene, output / "ref-04-scale.png")
    club.scale_guide.hide_render = True
    club.scale_guide.hide_set(True)


def render_mood(club, output):
    scene = club.scene
    scene.camera = scene.objects["REF-04"]
    scene.render.engine = "CYCLES"
    scene.cycles.device = "CPU"
    scene.cycles.samples = 20
    scene.cycles.use_denoising = True
    scene.cycles.adaptive_threshold = 0.03
    scene.cycles.max_bounces = 4
    scene.render.threads_mode = "FIXED"
    scene.render.threads = 8
    scene.view_settings.view_transform = "AgX"
    scene.view_settings.look = "AgX - Medium High Contrast"
    scene.view_settings.exposure = -0.75
    scene.world.use_nodes = True
    world = scene.world.node_tree.nodes.get("Background")
    world.inputs["Color"].default_value = (0.62, 0.70, 0.87, 1)
    world.inputs["Strength"].default_value = 0.055
    render_still(scene, output / "ref-04-mood.png")


def output_glb(club, target):
    collision = club.collections["Collision"]
    collision.hide_viewport = False
    bpy.context.view_layer.update()
    try:
        for obj in club.scene.objects:
            obj.select_set(False)
        for name in ("Architecture", "Ceiling", "Stage", "Lounge", "Bar", "Cameras", "Collision"):
            for obj in club.collections[name].objects:
                obj.select_set(True)
        for obj in club.collections["GameplayMarkers"].objects:
            if obj.type == "EMPTY":
                obj.select_set(True)
        result = bpy.ops.export_scene.gltf(
            filepath=str(target), export_format="GLB", use_active_scene=True,
            use_selection=True, use_renderable=False, export_apply=True,
            export_cameras=True, export_extras=True, export_animations=False, export_lights=False,
        )
    finally:
        collision.hide_viewport = True
    if result != {"FINISHED"} or not target.is_file() or not target.stat().st_size:
        raise RuntimeError(f"GLB export did not produce {target.name}: {result}")


def arguments():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--plan", type=Path, default=ROOT / "club_plan.json")
    parser.add_argument("--output", type=Path, default=ROOT)
    parser.add_argument("--skip-renders", action="store_true")
    return parser.parse_args(sys.argv[sys.argv.index("--") + 1:] if "--" in sys.argv else [])


def main():
    args = arguments()
    if not bpy.app.background:
        raise RuntimeError("Use a separate Blender --background process")
    output = args.output.resolve()
    output.mkdir(parents=True, exist_ok=True)
    with args.plan.open(encoding="utf-8") as stream:
        plan = json.load(stream)
    empty = bpy.context.window.scene
    club = build_club(plan)
    bpy.context.window.scene = club.scene
    bpy.data.scenes.remove(empty)
    configure_render(club)
    configure_viewport()
    club.scale_guide.hide_render = True
    club.scale_guide.hide_set(True)
    club.scene.camera = club.scene.objects["REF-04"]
    club.scene.render.filepath = "//blender/ref-04.png"
    bpy.context.preferences.filepaths.save_version = 0
    blend_file = output / "underground_club.blend"
    result = bpy.ops.wm.save_as_mainfile(filepath=str(blend_file), compress=True)
    if result != {"FINISHED"} or not blend_file.is_file():
        raise RuntimeError(f"Blender save failed: {result}")
    output_glb(club, output / "underground_club.glb")
    if not args.skip_renders:
        renders = output / "blender"
        renders.mkdir(exist_ok=True)
        render_structure(club, renders)
        render_mood(club, renders)
    print(f"WORLD_01_B_BUILT {club.scene.name} {len(club.scene.objects)} objects", flush=True)


if __name__ == "__main__":
    main()
