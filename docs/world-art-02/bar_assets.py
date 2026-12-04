"""Meter-based bar modules and original drinkware for the ART-02 interior."""

from math import cos, pi, sin
from random import Random

import bpy
import numpy as np
from mathutils import Vector


PREFIX = "AR2 Bar"
STONE_TILE_METERS = 1.73
TAU = 2 * pi


def group(parent, name):
    collection = bpy.data.collections.new(f"{PREFIX} | {name}")
    parent.children.link(collection)
    return collection


def pbr(name, rgb, roughness, *, metal=0, coat=0, alpha=1, emission=0):
    material = bpy.data.materials.new(f"{PREFIX} | {name}")
    material.use_nodes = True
    material.diffuse_color = (*rgb, alpha)
    shader = material.node_tree.nodes["Principled BSDF"]
    shader.inputs["Base Color"].default_value = (*rgb, 1)
    shader.inputs["Roughness"].default_value = roughness
    shader.inputs["Metallic"].default_value = metal
    shader.inputs["Coat Weight"].default_value = coat
    shader.inputs["Coat Roughness"].default_value = 0.18
    if alpha < 1:
        shader.inputs["Alpha"].default_value = alpha
        material.surface_render_method = "BLENDED"
    if emission:
        shader.inputs["Emission Color"].default_value = (*rgb, 1)
        shader.inputs["Emission Strength"].default_value = emission
    return material


def packed_image(name, rgb, *, linear=False):
    height, width = rgb.shape[:2]
    image = bpy.data.images.new(f"{PREFIX} | {name}", width, height, alpha=False)
    image.colorspace_settings.name = "Non-Color" if linear else "sRGB"
    pixels = np.ones((height, width, 4), dtype=np.float32)
    pixels[:, :, :3] = rgb
    image.pixels.foreach_set(pixels.ravel())
    image.update()
    image.pack()
    return image


def image_texture(material, image, location):
    texture = material.node_tree.nodes.new("ShaderNodeTexImage")
    texture.image = image
    texture.extension = "REPEAT"
    texture.location = location
    return texture.outputs["Color"]


def stone_surface(material):
    random = np.random.default_rng(22891)
    coordinates = TAU * np.arange(512, dtype=np.float32) / 512
    u, v = coordinates[None, :], coordinates[:, None]
    sediment = np.sin(3 * u + 5 * v + 0.9 * np.sin(2 * u - v) + 0.35 * np.cos(u + 3 * v))
    glints = np.sin(17 * u - 3 * v) * np.cos(7 * u + 19 * v)
    aggregate = random.uniform(-1, 1, (512, 512)).astype(np.float32)
    veins = np.power(np.maximum(0, sediment - 0.83), 2) * 0.58
    strength = np.sin(2 * u + v) * 0.014 + glints * 0.012 + aggregate * 0.009 + veins
    color = np.clip(np.asarray((0.229, 0.234, 0.246))[None, None, :] + strength[:, :, None], 0, 1)
    relief = aggregate * 0.029 + glints * 0.045 + veins * 0.43
    dx = np.roll(relief, -1, axis=1) - np.roll(relief, 1, axis=1)
    dy = np.roll(relief, -1, axis=0) - np.roll(relief, 1, axis=0)
    length = np.sqrt(dx * dx + dy * dy + 1)
    normal = np.stack(((1 - dx / length) * 0.5, (1 - dy / length) * 0.5, (1 + 1 / length) * 0.5), axis=-1)
    tree = material.node_tree
    shader = tree.nodes["Principled BSDF"]
    tree.links.new(image_texture(material, packed_image("Basalt color", color), (-620, 200)), shader.inputs["Base Color"])
    node = tree.nodes.new("ShaderNodeNormalMap")
    node.location = (-335, -90)
    tree.links.new(image_texture(material, packed_image("Basalt normal", normal, linear=True), (-620, -110)), node.inputs["Color"])
    tree.links.new(node.outputs["Normal"], shader.inputs["Normal"])
    material["ar2_meter_uv"] = STONE_TILE_METERS


def backing_surface(material):
    z = (np.arange(128, dtype=np.float32) + 0.5) / 128
    u = (np.arange(128, dtype=np.float32) + 0.5) / 128
    wash = np.power(z[:, None], 2.8) * (0.91 + 0.09 * np.cos(TAU * 3 * u[None, :]))
    tint = np.array((0.085, 0.032, 0.014)) + wash[:, :, None] * np.array((0.44, 0.24, 0.11))
    image = packed_image("Shelf amber backing", tint)
    shader = material.node_tree.nodes["Principled BSDF"]
    material.node_tree.links.new(image_texture(material, image, (-460, 170)), shader.inputs["Emission Color"])


def bar_materials():
    values = {
        "stone": pbr("Polished flamed basalt", (0.047, 0.049, 0.054), 0.245, coat=0.37),
        "steel": pbr("Graphite powder-coated steel", (0.026, 0.031, 0.041), 0.39, metal=0.23),
        "wood": pbr("Smoked oak cabinetry", (0.088, 0.052, 0.034), 0.43, coat=0.09),
        "brass": pbr("Satin aged brass", (0.45, 0.26, 0.093), 0.29, metal=0.76),
        "leather": pbr("Carbon leather seat", (0.037, 0.044, 0.051), 0.33, coat=0.19),
        "piping": pbr("Charcoal welt cord", (0.075, 0.077, 0.073), 0.52),
        "diffuser": pbr("Amber under-shelf diffuser", (0.96, 0.46, 0.145), 0.35, emission=1.85),
        "back": pbr("Amber shelf backplate", (0.153, 0.083, 0.034), 0.48, metal=0.16, emission=0.83),
        "amber": pbr("Amber bottle glass", (0.22, 0.086, 0.024), 0.20, coat=0.41),
        "green": pbr("Olive bottle glass", (0.084, 0.15, 0.064), 0.19, coat=0.43),
        "smoke": pbr("Smoky bottle glass", (0.065, 0.133, 0.144), 0.21, coat=0.43),
        "ceramic": pbr("Ivory ceramic bottle", (0.53, 0.47, 0.37), 0.30, coat=0.22),
        "paper": pbr("Warm unbranded stock", (0.61, 0.50, 0.33), 0.64),
        "ink": pbr("Ink and foil label accent", (0.10, 0.080, 0.052), 0.46),
        "glass": pbr("Clear bar glass", (0.50, 0.60, 0.65), 0.14, coat=0.44, alpha=0.25),
        "rim": pbr("Cut glass edge", (0.60, 0.65, 0.64), 0.17, coat=0.46, alpha=0.59),
    }
    stone_surface(values["stone"])
    backing_surface(values["back"])
    return values


class Parts:
    """Build a local, UV-mapped mesh whose draw calls follow its shared finishes."""

    def __init__(self, name, origin=(0, 0, 0)):
        self.name = f"{PREFIX} | {name}"
        self.origin = Vector(origin)
        self.vertices = []
        self.faces = []
        self.finishes = []

    def poly(self, vertices, faces, material, *, smooth=False, uv=None):
        start = len(self.vertices)
        self.vertices.extend(Vector(vertex) - self.origin for vertex in vertices)
        self.faces.extend(tuple(start + index for index in face) for face in faces)
        self.finishes.extend((material, smooth, uv) for _ in faces)

    def rings(self, rings, material, *, close=True, smooth=False):
        sides = len(rings[0])
        faces = [tuple(reversed(range(sides)))] if close else []
        for ring in range(len(rings) - 1):
            base = ring * sides
            upper = base + sides
            for index in range(sides):
                after = (index + 1) % sides
                faces.append((base + index, base + after, upper + after, upper + index))
        if close:
            faces.append(tuple(range((len(rings) - 1) * sides, len(rings) * sides)))
        self.poly([vertex for ring in rings for vertex in ring], faces, material, smooth=smooth)

    def box(self, position, size, material, bevel=0):
        cx, cy, cz = position
        hx, hy, hz = (float(side) * 0.5 for side in size)
        radius = min(bevel, hx * 0.48, hy * 0.48, hz * 0.75)
        levels = ((-hz, radius), (-hz + radius, 0), (hz - radius, 0), (hz, radius)) if radius else ((-hz, 0), (hz, 0))
        rings = []
        for z, inset in levels:
            x, y = hx - inset, hy - inset
            if not radius:
                rings.append([(cx + dx, cy + dy, cz + z) for dx, dy in ((x, y), (-x, y), (-x, -y), (x, -y))])
                continue
            roundover = radius * (0.56 if inset else 0.93)
            points = []
            for quarter, (sx, sy) in enumerate(((1, 1), (-1, 1), (-1, -1), (1, -1))):
                for segment in range(3):
                    angle = (quarter * 0.50 + segment * 0.25) * pi
                    points.append((cx + sx * (x - roundover) + cos(angle) * roundover,
                                   cy + sy * (y - roundover) + sin(angle) * roundover, cz + z))
            rings.append(points)
        self.rings(rings, material)

    def lathe(self, center, profile, material, *, sides=12, ellipse=(1.0, 1.0), winding=0.0, close=True):
        x, y, z = center
        rings = [[(x + rx * ellipse[0] * cos(TAU * i / sides + winding),
                   y + rx * ellipse[1] * sin(TAU * i / sides + winding), z + height)
                  for i in range(sides)] for height, rx in profile]
        self.rings(rings, material, close=close, smooth=sides >= 12)

    def rod(self, start, end, radius, material, sides=8):
        start, end = Vector(start), Vector(end)
        rotation = (end - start).to_track_quat("Z", "Y")
        rings = [[point + rotation @ Vector((radius * cos(TAU * i / sides), radius * sin(TAU * i / sides), 0))
                  for i in range(sides)] for point in (start, end)]
        self.rings(rings, material, smooth=True)

    def instance(self, prototype, position, *, scale=1, rotation=0):
        mesh = prototype.data
        cx, cy, cz = position
        cosine, sine = cos(rotation), sin(rotation)
        start = len(self.vertices)
        self.vertices.extend(Vector((cx + scale * (vertex.co.x * cosine - vertex.co.y * sine),
                                     cy + scale * (vertex.co.x * sine + vertex.co.y * cosine),
                                     cz + scale * vertex.co.z)) - self.origin for vertex in mesh.vertices)
        for polygon in mesh.polygons:
            self.faces.append(tuple(start + index for index in polygon.vertices))
            self.finishes.append((mesh.materials[polygon.material_index], polygon.use_smooth, None))

    def make(self, collection=None):
        mesh = bpy.data.meshes.new(self.name)
        mesh.from_pydata(self.vertices, [], self.faces)
        mesh.update()
        obj = bpy.data.objects.new(self.name, mesh)
        obj.location = self.origin
        if collection is not None:
            collection.objects.link(obj)
        slots = {}
        layer = mesh.uv_layers.new(name="UVMap") if any(uv or "ar2_meter_uv" in m for m, _, uv in self.finishes) else None
        for polygon, (material, smooth, uv) in zip(mesh.polygons, self.finishes):
            if material.name not in slots:
                slots[material.name] = len(mesh.materials)
                mesh.materials.append(material)
            polygon.material_index = slots[material.name]
            polygon.use_smooth = smooth
            if uv:
                for loop, coordinate in zip(polygon.loop_indices, uv):
                    layer.uv[loop].vector = coordinate
            elif "ar2_meter_uv" in material:
                axis = max(range(3), key=lambda coordinate: abs(polygon.normal[coordinate]))
                axes = ((1, 2), (0, 2), (0, 1))[axis]
                tile = material["ar2_meter_uv"]
                for loop in polygon.loop_indices:
                    point = mesh.vertices[mesh.loops[loop].vertex_index].co
                    layer.uv[loop].vector = tuple(point[dimension] / tile for dimension in axes)
        return obj


def fit_anchor(spec):
    x0, y0, z0 = spec["min"]
    x1, y1, _ = spec["max"]
    return ((x0 + x1) / 2, (y0 + y1) / 2, z0)


def physical_asset(parts, collection, spec):
    obj = parts.make(collection)
    obj["related_collision_id"] = spec["id"]
    obj["ar2_fit_ids"] = [spec["id"]]
    return obj


def service_counter(collection, spec, materials):
    x0, y0, ground = spec["min"]
    x1, y1, top = spec["max"]
    x, y, _ = fit_anchor(spec)
    length = y1 - y0
    parts = Parts("Counter cabinet and stone worktop", (x, y, ground))
    parts.box((x + 0.035, y, ground + 0.085), (x1 - x0 - 0.16, length - 0.09, 0.17), materials["steel"], 0.014)
    parts.box((x + 0.027, y, ground + 0.58), (x1 - x0 - 0.115, length - 0.082, 0.94), materials["wood"], 0.022)
    parts.box((x, y, top - 0.041), (x1 - x0 - 0.014, length - 0.014, 0.082), materials["stone"], 0.018)
    parts.box((x0 + 0.032, y, top - 0.099), (0.036, length - 0.087, 0.018), materials["brass"], 0.005)
    parts.box((x0 + 0.040, y, top - 0.115), (0.026, length - 0.11, 0.010), materials["diffuser"], 0.002)
    parts.box((x0 + 0.063, y, ground + 0.130), (0.026, length - 0.11, 0.013), materials["brass"], 0.003)
    parts.box((x0 + 0.085, y, ground + 0.114), (0.022, length - 0.14, 0.009), materials["diffuser"], 0.002)
    panel_width = (length - 0.14) / 6
    for index in range(6):
        row = y0 + 0.07 + (index + 0.5) * panel_width
        parts.box((x0 + 0.046, row, ground + 0.577), (0.060, panel_width - 0.011, 0.82), materials["stone"], 0.012)
    for endpoint in (y0 + 0.033, y1 - 0.033):
        parts.box((x + 0.013, endpoint, ground + 0.567), (x1 - x0 - 0.080, 0.039, 0.93), materials["stone"], 0.011)
    return physical_asset(parts, collection, spec)


def back_shelf(collection, spec, materials):
    x0, y0, ground = spec["min"]
    x1, y1, top = spec["max"]
    x, y, _ = fit_anchor(spec)
    length = y1 - y0
    parts = Parts("Framed back-bar cabinets and shelves", (x, y, ground))
    parts.box((x + 0.029, y, ground + 0.545), (x1 - x0 - 0.072, length - 0.04, 1.09), materials["wood"], 0.019)
    parts.box((x + 0.013, y, 1.124), (x1 - x0 - 0.042, length - 0.025, 0.052), materials["stone"], 0.010)
    parts.box((x1 - 0.036, y, 2.087), (0.059, length - 0.045, 1.94), materials["steel"], 0.006)
    parts.box((x + 0.013, y, top - 0.057), (x1 - x0 - 0.035, length - 0.028, 0.104), materials["steel"], 0.013)
    display_levels = (1.265, 1.827, 2.389)
    for level in display_levels:
        parts.box((x, y, level - 0.028), (x1 - x0 - 0.038, length - 0.053, 0.056), materials["steel"], 0.009)
        parts.box((x0 + 0.031, y, level - 0.024), (0.026, length - 0.062, 0.016), materials["brass"], 0.003)
    for level in (*display_levels[1:], top - 0.067):
        parts.box((x0 + 0.072, y, level - 0.060), (0.030, length - 0.091, 0.013), materials["diffuser"], 0.003)
    for index in range(4):
        trim_y = y0 + 0.032 + (length - 0.064) * index / 3
        parts.box((x + 0.001, trim_y, 2.079), (x1 - x0 - 0.037, 0.047, 1.991), materials["steel"], 0.008)
        parts.box((x0 + 0.030, trim_y, 2.081), (0.020, 0.038, 1.945), materials["brass"], 0.004)
    panel_x = x1 - 0.074
    for index, bottom in enumerate(display_levels):
        upper = (display_levels[index + 1] if index + 1 < len(display_levels) else top - 0.035) - 0.055
        a, b = y0 + 0.036, y1 - 0.036
        parts.poly(
            ((panel_x, a, bottom), (panel_x, a, upper), (panel_x, b, upper), (panel_x, b, bottom)),
            ((0, 1, 2, 3),), materials["back"], uv=((0, 0), (0, 1), (2.0, 1), (2.0, 0)),
        )
    for index in range(6):
        cabinet_y = y0 + 0.10 + (length - 0.20) * (index + 0.5) / 6
        parts.box((x0 + 0.041, cabinet_y, 0.572), (0.043, (length - 0.20) / 6 - 0.014, 0.93), materials["steel"], 0.010)
        parts.box((x0 + 0.019, cabinet_y, 0.919), (0.022, 0.108, 0.018), materials["brass"], 0.004)
    return physical_asset(parts, collection, spec), display_levels


def stool(collection, spec, materials):
    x, y, ground = fit_anchor(spec)
    seat = Parts(f"Stool {spec['id'][-1]} finished asset", (x, y, ground))
    for dx in (-1, 1):
        for dy in (-1, 1):
            foot = (x + dx * 0.173, y + dy * 0.201, ground + 0.026)
            lip = (x + dx * 0.128, y + dy * 0.144, ground + 0.611)
            seat.rod(foot, lip, 0.0123, materials["steel"], 8)
            seat.lathe((foot[0], foot[1], ground),
                       ((0.002, 0.015), (0.008, 0.017), (0.055, 0.014)), materials["brass"], sides=8)
    for dy in (-1, 1):
        seat.rod((x - 0.160, y + dy * 0.177, ground + 0.214),
                 (x + 0.160, y + dy * 0.177, ground + 0.214), 0.010, materials["steel"])
    seat.rod((x + 0.158, y - 0.178, ground + 0.223),
             (x + 0.158, y + 0.178, ground + 0.223), 0.014, materials["brass"])
    seat.rod((x - 0.157, y - 0.176, ground + 0.215),
             (x - 0.157, y + 0.176, ground + 0.215), 0.011, materials["steel"])
    seat.lathe((x, y, ground), ((0.608, 0.159), (0.617, 0.175), (0.647, 0.179), (0.669, 0.161)),
               materials["leather"], ellipse=(0.94, 1.08), sides=16)
    seat.lathe((x, y, ground), ((0.620, 0.173), (0.623, 0.179), (0.628, 0.179)),
               materials["piping"], ellipse=(0.95, 1.08), sides=16, close=False)
    for dy in (-1, 1):
        seat.rod((x - 0.116, y + dy * 0.126, ground + 0.588),
                 (x - 0.153, y + dy * 0.122, ground + 0.725), 0.010, materials["steel"])
    seat.box((x - 0.150, y, ground + 0.732), (0.051, 0.275, 0.071), materials["leather"], 0.023)
    seat.box((x - 0.174, y, ground + 0.733), (0.010, 0.232, 0.028), materials["piping"], 0.004)
    obj = physical_asset(seat, collection, spec)
    obj["ar2_facing"] = [1.0, 0.0, 0.0]
    return obj


def bottle_label(parts, radius, low, high, ellipse, materials):
    angles = (2.40, 2.70, pi, 3.58, 3.91)
    for begin, end in zip(angles, angles[1:]):
        x0, y0 = (radius + 0.0019) * ellipse[0] * cos(begin), (radius + 0.0019) * ellipse[1] * sin(begin)
        x1, y1 = (radius + 0.0019) * ellipse[0] * cos(end), (radius + 0.0019) * ellipse[1] * sin(end)
        parts.poly(((x0, y0, low), (x1, y1, low), (x1, y1, high), (x0, y0, high)), ((0, 1, 2, 3),), materials["paper"])
    x = -(radius + 0.0030) * ellipse[0]
    for index, (width, height) in enumerate(((0.043, 0.0052), (0.030, 0.0038), (0.025, 0.0026))):
        z = high - (index + 1) * 0.013
        parts.box((x, 0, z), (0.0021, min(width, radius * 0.88), height), materials["ink"])


def asset_prototype(parts, kind):
    obj = parts.make()
    obj.asset_mark()
    obj.use_fake_user = True
    obj.asset_data.author = "FIRST STAGE"
    obj.asset_data.description = "Original, unbranded bar prop. Local origin is the center of the base; units are meters."
    obj.asset_data.tags.new("ART-02")
    obj.asset_data.tags.new(kind)
    obj["ar2_asset_kind"] = kind
    return obj


def bottle_asset(name, form, radius, height, body, materials):
    parts = Parts(name)
    variant = {
        "square": (8, (0.92, 1.05), 0.68, 0.40),
        "tall": (12, (0.89, 1.02), 0.63, 0.38),
        "round": (12, (1.00, 1.0), 0.72, 0.43),
        "flask": (12, (0.74, 1.10), 0.68, 0.42),
    }
    sides, ellipse, shoulder, neck = variant[form]
    parts.lathe((0, 0, 0), ((0, radius * 0.82), (0.006, radius),
                           (height * 0.075, radius), (height * shoulder, radius),
                           (height * (shoulder + 0.075), radius * 0.85), (height * 0.83, radius * neck),
                           (height * 0.95, radius * neck), (height * 0.974, radius * neck * 0.92)),
                materials[body], sides=sides, ellipse=ellipse)
    parts.lathe((0, 0, 0), ((height * 0.945, radius * neck),
                           (height * 0.951, radius * neck * 1.19),
                           (height * 0.982, radius * neck * 1.19),
                           (height, radius * neck * 1.04)), materials["brass"], sides=12, ellipse=ellipse)
    bottle_label(parts, radius, height * 0.19, height * 0.43, ellipse, materials)
    return asset_prototype(parts, "Bottle")


def glass_asset(name, shape, materials):
    parts = Parts(name)
    if shape == "coupe":
        parts.lathe((0, 0, 0), ((0, 0.037), (0.005, 0.040), (0.010, 0.033), (0.016, 0.010),
                               (0.090, 0.006), (0.099, 0.015)), materials["rim"])
        profile = ((0.095, 0.013), (0.104, 0.026), (0.128, 0.046), (0.155, 0.057),
                   (0.157, 0.056), (0.156, 0.052), (0.128, 0.041), (0.108, 0.022), (0.103, 0.012))
        sides = 16
    elif shape == "highball":
        profile = ((0, 0.029), (0.006, 0.031), (0.138, 0.036), (0.142, 0.037), (0.144, 0.034),
                   (0.139, 0.032), (0.011, 0.026))
        sides = 12
    else:
        profile = ((0, 0.034), (0.005, 0.038), (0.075, 0.044), (0.085, 0.044), (0.086, 0.041),
                   (0.082, 0.039), (0.013, 0.033))
        sides = 8
    parts.lathe((0, 0, 0), profile, materials["glass"], sides=sides)
    top, radius = max(profile)
    parts.lathe((0, 0, 0), ((top - 0.004, radius), (top - 0.001, radius + 0.0008), (top, radius)),
                materials["rim"], sides=sides, close=False)
    if shape == "tumbler":
        parts.lathe((0, 0, 0), ((0.002, 0.034), (0.006, 0.0386), (0.011, 0.0383)),
                    materials["rim"], sides=sides, close=False)
    return asset_prototype(parts, "Glass")


def serveware_assets(materials):
    return {
        "amber": bottle_asset("Amber sculpted decanter", "square", 0.048, 0.254, "amber", materials),
        "green": bottle_asset("Olive tall bottle", "tall", 0.038, 0.292, "green", materials),
        "smoke": bottle_asset("Smoky round bottle", "round", 0.048, 0.216, "smoke", materials),
        "ceramic": bottle_asset("Ivory ceramic flask", "flask", 0.046, 0.279, "ceramic", materials),
        "tumbler": glass_asset("Faceted rocks tumbler", "tumbler", materials),
        "highball": glass_asset("Rimmed highball", "highball", materials),
        "coupe": glass_asset("Stemmed coupe", "coupe", materials),
    }


def assemble_shelf_props(collection, spec, levels, assets):
    x, y, ground = fit_anchor(spec)
    y0, y1 = spec["min"][1], spec["max"][1]
    span = (y1 - y0 - 0.07) / 3
    random = Random(558257)
    parts = Parts("Curated shelf bottles and glasses", (x, y, ground))
    placements = []
    arrangements = (("amber", "amber", "green", "amber"), ("green", "green", "smoke", "ceramic"),
                    ("smoke", "amber", "amber", "green"), ("ceramic", "green", "smoke", "smoke"))
    for tier, level in enumerate(levels):
        for bay in range(3):
            origin = y0 + 0.035 + bay * span
            for column in range(8):
                y_position = origin + span * (0.11 + column * 0.107) + random.uniform(-0.009, 0.009)
                variant = arrangements[(bay + tier) % len(arrangements)][column % 4]
                if tier == 0 and bay == 0 and column < 3:
                    variant = ("tumbler", "highball", "coupe")[column]
                position = (x - 0.022 + random.uniform(-0.010, 0.021), y_position, level)
                parts.instance(assets[variant], position, scale=random.uniform(0.90, 1.025),
                               rotation=random.uniform(-0.18, 0.18))
                placements.append({"prototype": assets[variant].name, "position": list(position)})
    obj = parts.make(collection)
    obj["ar2_fit_ids"] = [spec["id"]]
    obj["ar2_placement"] = "Bottles and glasses sit on the authored shelf treads inside BarShelf."
    return obj, placements


def bar_lamp(parts, position, materials):
    parts.lathe(position, ((0, 0.062), (0.006, 0.072), (0.014, 0.071), (0.022, 0.062),
                           (0.029, 0.018), (0.205, 0.013), (0.210, 0.039)), materials["brass"], sides=12)
    parts.lathe(position, ((0.199, 0.059), (0.203, 0.081), (0.219, 0.088), (0.228, 0.087)),
                materials["diffuser"], close=False, sides=16)
    parts.lathe(position, ((0.224, 0.088), (0.241, 0.085), (0.269, 0.072), (0.296, 0.045),
                           (0.303, 0.017), (0.309, 0.009)), materials["brass"], sides=16)


def assemble_counter_props(collection, spec, assets, materials):
    x, y, ground = fit_anchor(spec)
    top = spec["max"][2]
    parts = Parts("Grouped counter service items and lamps", (x, y, ground))
    placements = []
    for variant, dx, dy, rotation in (("smoke", 0.16, -1.28, 0.37), ("coupe", -0.02, -1.19, 0.0),
                                      ("tumbler", 0.09, -0.74, 0.0), ("tumbler", 0.04, -0.55, 0.19),
                                      ("amber", 0.178, 0.42, 0.16), ("highball", 0.028, 0.55, 0.13),
                                      ("coupe", 0.033, 1.18, 0.0), ("tumbler", 0.108, 1.30, 0.0)):
        position = (x + dx, y + dy, top)
        parts.instance(assets[variant], position, rotation=rotation)
        placements.append({"prototype": assets[variant].name, "position": list(position)})
    for dy in (-1.70, 1.78):
        bar_lamp(parts, (x + 0.079, y + dy, top), materials)
    for dy in (0.08, 0.286):
        parts.lathe((x + 0.16, y + dy, top), ((0, 0.029), (0.045, 0.022),
                                             (0.095, 0.032), (0.102, 0.030)),
                    materials["brass"], sides=12)
    obj = parts.make(collection)
    obj["ar2_fit_ids"] = [spec["id"]]
    obj["ar2_fit_mode"] = "countertop"
    obj["ar2_placement"] = "Props have their base at the service worktop, above the BarCounter proxy."
    return obj, placements


def build_bar(scene, plan):
    """Add only the bar art and prop assets to the scene; callers own legacy replacement."""
    parent = next((item for item in scene.collection.children_recursive if item.name == "Bar"), None)
    if parent is None:
        raise ValueError("The target scene does not have its existing Bar collection")
    specs = {item["id"]: item for item in plan["collision_boxes"]}
    expected = ("BarCounter", "BarShelf", *(f"BarStool{index}" for index in range(1, 5)))
    missing = [identifier for identifier in expected if identifier not in specs]
    if missing:
        raise ValueError(f"The plan is missing the bar furniture proxies: {', '.join(missing)}")

    art = group(parent, "Interior")
    counter_collection = group(art, "Service Counter")
    shelf_collection = group(art, "Back Shelving")
    stools_collection = group(art, "Stools")
    materials = bar_materials()
    assets = serveware_assets(materials)
    counter = service_counter(counter_collection, specs["BarCounter"], materials)
    shelves, levels = back_shelf(shelf_collection, specs["BarShelf"], materials)
    seat_objects = [stool(stools_collection, specs[identifier], materials) for identifier in expected[2:]]
    shelf_props, shelf_placements = assemble_shelf_props(shelf_collection, specs["BarShelf"], levels, assets)
    counter_props, counter_placements = assemble_counter_props(counter_collection, specs["BarCounter"], assets, materials)

    return {
        "collections": [item.name for item in (art, counter_collection, shelf_collection, stools_collection)],
        "fit_groups": {obj["related_collision_id"]: obj.name for obj in (counter, shelves, *seat_objects)},
        "decor": {
            shelf_props.name: {"placements": shelf_placements, "fit": "within BarShelf"},
            counter_props.name: {"placements": counter_placements, "fit": "within BarCounter XY; objects rest above the worktop"},
        },
        "prototypes": [
            {"object": obj.name, "mesh": obj.data.name, "kind": obj["ar2_asset_kind"], "origin": "center of base"}
            for obj in assets.values()
        ],
        "materials": [material.name for material in materials.values()],
    }
