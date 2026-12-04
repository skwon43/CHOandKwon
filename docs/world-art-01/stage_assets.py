"""Original stage gear for WORLD-ART-01, using only locally generated geometry and PBR."""

from array import array
from math import cos, pi, radians, sin, sqrt

import bpy
from mathutils import Euler, Vector


Z_UP = Vector((0, 0, 1))
BOX_FACES = ((3, 2, 1, 0), (0, 1, 5, 4), (1, 2, 6, 5),
             (2, 3, 7, 6), (3, 0, 4, 7), (4, 5, 6, 7))
STAGE_PALETTE = {
    "Stage Powder Coat": ((0.058, 0.067, 0.076), 0.27, 0.57),
    "Stage Cabinet": ((0.026, 0.030, 0.036), 0.04, 0.74),
    "Stage Brushed Alloy": ((0.149, 0.165, 0.172), 0.77, 0.38),
    "Stage Machined Edge": ((0.237, 0.260, 0.282), 0.70, 0.33),
    "Stage Graphite": ((0.020, 0.023, 0.027), 0.17, 0.56),
    "Stage Rubber": ((0.014, 0.016, 0.020), 0.00, 0.83),
    "Stage Hardware": ((0.267, 0.276, 0.292), 0.72, 0.41),
    "Stage Display Glass": ((0.022, 0.042, 0.060), 0.15, 0.30),
}
SIGNALS = {
    "Stage Teal Indicator": ((0.048, 0.60, 0.61), 1.6),
    "Stage Violet Indicator": ((0.48, 0.23, 0.76), 1.3),
    "Stage Amber Indicator": ((0.83, 0.47, 0.14), 1.15),
    "Stage Ice Indicator": ((0.55, 0.75, 0.82), 1.1),
}


def pbr(name, rgba, metallic, roughness, emission=0.0):
    material = bpy.data.materials.new(name)
    material.diffuse_color = (*rgba, 1)
    material.use_nodes = True
    shader = next(node for node in material.node_tree.nodes if node.type == "BSDF_PRINCIPLED")
    shader.inputs["Base Color"].default_value = (*rgba, 1)
    shader.inputs["Metallic"].default_value = metallic
    shader.inputs["Roughness"].default_value = roughness
    if emission:
        shader.inputs["Emission Color"].default_value = (*rgba, 1)
        shader.inputs["Emission Strength"].default_value = emission
    return material


def packed_grille():
    material = pbr("Stage Microperforated Grille", (0.066, 0.075, 0.078), 0.47, 0.67)
    width = 192
    image = bpy.data.images.new("Stage original staggered perforation", width, width, alpha=False)
    pixels = array("f")
    for y in range(width):
        row = y / 16
        fy = row % 1 - 0.5
        for x in range(width):
            fx = (x / 16 + (int(row) % 2) * 0.5) % 1 - 0.5
            distance = sqrt(fx * fx + fy * fy)
            rim = max(0.0, 1 - abs(distance - 0.31) * 14)
            solid = max(0.0, min(1.0, (distance - 0.274) * 21))
            shade = 0.058 + solid * 0.18 + rim * 0.052
            pixels.extend((shade * 0.91, shade * 0.98, shade, 1.0))
    image.pixels.foreach_set(pixels)
    image.update()
    image.pack()
    nodes = material.node_tree.nodes
    texture = nodes.new("ShaderNodeTexImage")
    texture.label = "Original packed microperforation tile"
    texture.image = image
    texture.extension = "REPEAT"
    shader = next(node for node in nodes if node.type == "BSDF_PRINCIPLED")
    material.node_tree.links.new(texture.outputs["Color"], shader.inputs["Base Color"])
    return material


def stage_materials(overrides):
    values = dict(overrides)
    for name, (color, metallic, roughness) in STAGE_PALETTE.items():
        if name not in values:
            values[name] = pbr(name, color, metallic, roughness)
    for name, (color, power) in SIGNALS.items():
        if name not in values:
            values[name] = pbr(name, color, 0.04, 0.40, power)
    if "Stage Grille" not in values:
        values["Stage Grille"] = packed_grille()
    if "Stage LED" not in values:
        values["Stage LED"] = pbr("Stage LED Placeholder", (0.12, 0.16, 0.25), 0.13, 0.42, 0.22)
    return values


def subgroup(parent, name):
    group = bpy.data.collections.new(f"ART Stage | {name}")
    parent.children.link(group)
    group["module"] = name
    return group


def rectangular_loop(x, y, radius):
    output = []
    for quarter, (sx, sy) in enumerate(((1, 1), (-1, 1), (-1, -1), (1, -1))):
        for step in range(3):
            angle = (quarter / 2 + step / 4) * pi
            output.append((sx * (x - radius) + radius * cos(angle),
                           sy * (y - radius) + radius * sin(angle)))
    return output


class Batch:
    """A movable module stored as one mesh, with material slots shared across details."""

    def __init__(self, collection, materials, name, origin=(0, 0, 0)):
        self.collection = collection
        self.materials = materials
        self.name = name
        self.origin = Vector(origin)
        self.verts = []
        self.faces = []
        self.face_info = []

    def poly(self, vertices, faces, mat, *, smooth=False, uv=None):
        base = len(self.verts)
        self.verts.extend(Vector(vertex) - self.origin for vertex in vertices)
        self.faces.extend(tuple(base + index for index in face) for face in faces)
        self.face_info.extend((mat, smooth, uv) for _ in faces)

    def shape(self, points, faces, pos, mat, rotation=None, *, smooth=False):
        center = Vector(pos)
        if isinstance(rotation, Euler):
            rotation = rotation.to_matrix()
        vertices = [center + (rotation @ Vector(point) if rotation else Vector(point))
                    for point in points]
        self.poly(vertices, faces, mat, smooth=smooth)

    def box(self, pos, size, mat, rotation=None):
        x, y, z = (side / 2 for side in size)
        self.shape(((-x, -y, -z), (x, -y, -z), (x, y, -z), (-x, y, -z),
                    (-x, -y, z), (x, -y, z), (x, y, z), (-x, y, z)),
                   BOX_FACES, pos, mat, rotation)

    def softened(self, pos, size, mat, bevel, rotation=None):
        x, y, z = (side / 2 for side in size)
        bevel = min(bevel, x * 0.62, y * 0.62, z * 0.62)
        rings = []
        for height, inset in ((-z, bevel), (-z + bevel, 0), (z - bevel, 0), (z, bevel)):
            loop = rectangular_loop(x - inset, y - inset, max(bevel * 0.60, 0.001))
            rings.extend((px, py, height) for px, py in loop)
        sides = len(rings) // 4
        faces = [tuple(reversed(range(sides))), tuple(range(sides * 3, sides * 4))]
        for ring in range(3):
            base = sides * ring
            for item in range(sides):
                after = (item + 1) % sides
                faces.append((base + item, base + after, base + sides + after, base + sides + item))
        self.shape(rings, faces, pos, mat, rotation)

    def profile(self, pos, profile, mat, axis=Z_UP, sides=16):
        spin = Vector(axis).to_track_quat("Z", "Y")
        points = [(radius * cos(index * 2 * pi / sides), radius * sin(index * 2 * pi / sides), height)
                  for height, radius in profile for index in range(sides)]
        faces = [tuple(reversed(range(sides))), tuple(range(len(points) - sides, len(points)))]
        for level in range(len(profile) - 1):
            start = level * sides
            for index in range(sides):
                after = (index + 1) % sides
                faces.append((start + index, start + after, start + sides + after, start + sides + index))
        self.shape(points, faces, pos, mat, spin)

    def cylinder(self, pos, radius, depth, mat, axis=Z_UP, sides=12):
        self.profile(pos, ((-depth / 2, radius), (depth / 2, radius)), mat, axis, sides)

    def beam(self, start, end, width, mat):
        start, end = Vector(start), Vector(end)
        delta = end - start
        self.box((start + end) / 2, (width, width, delta.length), mat, delta.to_track_quat("Z", "Y"))

    def screen(self, pos, width, height, mat, rotation=None, repeat=(1, 1)):
        x, z = width / 2, height / 2
        center = Vector(pos)
        if isinstance(rotation, Euler):
            rotation = rotation.to_matrix()
        corners = [Vector(point) for point in ((-x, 0, -z), (x, 0, -z), (x, 0, z), (-x, 0, z))]
        self.poly([center + (rotation @ point if rotation else point) for point in corners],
                  [(0, 1, 2, 3)], mat,
                  uv=((0, 0), (repeat[0], 0), repeat, (0, repeat[1])))

    def make(self):
        mesh = bpy.data.meshes.new(f"{self.name} Mesh")
        mesh.from_pydata(self.verts, [], self.faces)
        mesh.update()
        slots = {}
        uv = mesh.uv_layers.new(name="UVMap") if any(face[2] for face in self.face_info) else None
        for polygon, (name, smooth, coordinates) in zip(mesh.polygons, self.face_info):
            if name not in slots:
                slots[name] = len(mesh.materials)
                mesh.materials.append(self.materials[name])
            polygon.material_index = slots[name]
            polygon.use_smooth = smooth
            if coordinates:
                for index, pair in zip(polygon.loop_indices, coordinates):
                    uv.uv[index].vector = pair
        obj = bpy.data.objects.new(self.name, mesh)
        obj.location = self.origin
        obj["asset_module"] = self.collection.name
        self.collection.objects.link(obj)
        return obj


def dj_booth(collection, materials):
    booth = Batch(collection, materials, "ART DJ Booth", (0, 9.92, 0.75))
    booth.softened((0, 9.93, 1.285), (4.10, 0.82, 0.99), "Stage Powder Coat", 0.072)
    booth.softened((0, 9.925, 1.84), (4.36, 0.985, 0.125), "Stage Brushed Alloy", 0.051)
    booth.softened((0, 9.927, 1.899), (4.26, 0.920, 0.048), "Stage Graphite", 0.017)
    booth.softened((0, 9.918, 0.817), (3.98, 0.765, 0.117), "Stage Cabinet", 0.038)
    booth.softened((0, 9.502, 1.289), (3.89, 0.075, 0.758), "Stage Machined Edge", 0.032)
    booth.softened((0, 9.449, 1.291), (3.81, 0.040, 0.690), "Stage Cabinet", 0.019)
    for panel in (-1, 0, 1):
        cx = panel * 1.249
        booth.screen((cx, 9.426, 1.285), 1.219, 0.625, "Stage Grille", repeat=(7, 4))
        for z in (0.971, 1.597):
            booth.box((cx, 9.425, z), (1.238, 0.022, 0.015), "Stage Powder Coat")
        for dx in (-0.577, 0.577):
            for z in (1.012, 1.565):
                booth.cylinder((cx + dx, 9.411, z), 0.010, 0.011, "Stage Hardware", (0, -1, 0), 8)
    for sign in (-1, 1):
        booth.softened((sign * 1.965, 9.453, 1.285), (0.092, 0.075, 0.756), "Stage Brushed Alloy", 0.020)
    booth.box((0, 9.413, 1.691), (3.87, 0.030, 0.017), "Stage Machined Edge")
    return booth.make()


def dj_controls(collection, materials):
    controls = Batch(collection, materials, "ART Decks and Mixer", (0, 9.94, 1.90))
    for sign, accent in ((-1, "Stage Violet Indicator"), (1, "Stage Teal Indicator")):
        x = sign * 1.02
        controls.softened((x, 9.945, 1.961), (0.902, 0.683, 0.102), "Stage Cabinet", 0.036)
        controls.softened((x, 9.945, 2.015), (0.861, 0.637, 0.021), "Stage Graphite", 0.007)
        platter = (x - sign * 0.094, 9.881, 2.034)
        controls.profile(platter, ((-0.004, 0.221), (0.009, 0.221),
                                   (0.016, 0.211), (0.019, 0.204)),
                         "Stage Machined Edge", sides=32)
        controls.profile((platter[0], platter[1], 2.055), ((-0.002, 0.196), (0.007, 0.193)),
                         "Stage Rubber", sides=32)
        controls.cylinder((platter[0], platter[1], 2.065), 0.087, 0.007, "Stage Graphite", sides=20)
        controls.cylinder((platter[0], platter[1], 2.074), 0.012, 0.008, "Stage Hardware", sides=12)
        for marker in range(12):
            theta = marker * 2 * pi / 12
            controls.box((platter[0] + 0.157 * cos(theta), platter[1] + 0.157 * sin(theta), 2.064),
                         (0.007, 0.013, 0.003), "Stage Machined Edge", Euler((0, 0, theta + pi / 2)))
        controls.softened((x - sign * 0.013, 10.174, 2.043), (0.501, 0.120, 0.052),
                          "Stage Display Glass", 0.013)
        for bar in range(15):
            h = 0.008 + 0.016 * abs(sin(bar * 0.76))
            controls.box((x - 0.198 + 0.026 * bar, 10.174, 2.071), (0.015, h, 0.002), accent)
        for row in range(2):
            for column in range(3):
                controls.softened((x + sign * (0.204 + column * 0.063), 9.748 + row * 0.068, 2.032),
                                  (0.050, 0.048, 0.016),
                                  accent if column == 0 else "Stage Rubber", 0.005)
        for index in range(3):
            controls.cylinder((x + sign * 0.334, 9.920 + 0.076 * index, 2.043),
                              0.023, 0.038, "Stage Brushed Alloy", sides=10)
        controls.box((x + sign * 0.207, 9.942, 2.029), (0.011, 0.235, 0.006), "Stage Rubber")
        controls.softened((x + sign * 0.207, 9.987, 2.039), (0.053, 0.027, 0.014),
                          "Stage Machined Edge", 0.006)
    controls.softened((0, 9.950, 1.967), (0.827, 0.689, 0.111), "Stage Powder Coat", 0.027)
    controls.box((0, 9.954, 2.024), (0.777, 0.627, 0.014), "Stage Graphite")
    for index in range(4):
        x = (index - 1.5) * 0.152
        for row in range(3):
            y = 10.204 - row * 0.095
            controls.profile((x, y, 2.033), ((-0.008, 0.032), (0.012, 0.032),
                                             (0.025, 0.026)), "Stage Rubber", sides=12)
            controls.box((x, y - 0.015, 2.059), (0.006, 0.015, 0.003), "Stage Hardware")
            for lamp in range(3):
                controls.box((x + 0.055, y - 0.025 * lamp, 2.033), (0.009, 0.012, 0.003),
                             "Stage Amber Indicator" if row == 0 else "Stage Teal Indicator")
        controls.box((x, 9.832, 2.029), (0.012, 0.166, 0.005), "Stage Rubber")
        controls.softened((x, 9.799 + 0.018 * index, 2.042), (0.065, 0.032, 0.035),
                          "Stage Brushed Alloy", 0.008)
    controls.box((0, 9.685, 2.032), (0.269, 0.012, 0.006), "Stage Rubber")
    controls.softened((0.045, 9.685, 2.046), (0.029, 0.068, 0.026), "Stage Machined Edge", 0.008)
    return controls.make()


def led_wall(collection, materials):
    frame = Batch(collection, materials, "ART LED Wall Frame", (0, 12.23, 3.17))
    frame.softened((0, 12.243, 3.181), (10.56, 0.228, 3.280), "Stage Cabinet", 0.042)
    for sign in (-1, 1):
        x = sign * 5.207
        frame.softened((x, 12.110, 3.180), (0.109, 0.118, 3.19), "Stage Powder Coat", 0.017)
        frame.box((sign * 5.14, 12.075, 3.180), (0.019, 0.022, 3.064), "Stage Brushed Alloy")
        for z in (1.718, 2.169, 3.180, 4.191, 4.642):
            frame.cylinder((x, 12.045, z), 0.013, 0.009, "Stage Hardware", (0, -1, 0), 8)
        frame.softened((sign * 4.842, 12.392, 2.31), (0.165, 0.107, 3.11),
                       "Stage Powder Coat", 0.024)
        frame.softened((sign * 4.842, 12.310, 0.783), (0.334, 0.349, 0.059),
                       "Stage Brushed Alloy", 0.018)
    for z in (1.613, 4.747):
        frame.softened((0, 12.113, z), (10.404, 0.111, 0.093), "Stage Powder Coat", 0.019)
        frame.box((0, 12.055, z), (10.311, 0.022, 0.015), "Stage Machined Edge")
    for index in range(8):
        x = (index - 3.5) * 1.265
        frame.box((x, 12.051, 1.576), (0.821, 0.019, 0.034), "Stage Rubber")
    frame.box((4.777, 12.051, 1.598), (0.042, 0.012, 0.015), "Stage Teal Indicator")
    frame_obj = frame.make()
    panel = Batch(collection, materials, "ART LED Display", (0, 12.043, 3.180))
    panel.screen((0, 12.043, 3.180), 10.245, 3.04, "Stage LED")
    panel_obj = panel.make()
    panel_obj["display_surface"] = True
    panel_obj["audience_normal"] = (0.0, -1.0, 0.0)
    return frame_obj, panel_obj


def cabinet_placement(x, y, z, index, sign):
    center = Vector((x, y, z))
    angle = Euler((radians(3 + index * 4.2), 0, -sign * radians(4.0)))

    def local(dx, dy, dz):
        return center + angle.to_matrix() @ Vector((dx, dy, dz))

    return angle, local


def line_array(collection, materials, sign):
    x = sign * 5.72
    array_gear = Batch(collection, materials, "ART Line Array " + ("L" if sign < 0 else "R"), (x, 10.02, 3.76))
    for index in range(6):
        z = 4.798 - 0.348 * index
        y = 10.025 - 0.016 * index - 0.006 * index * index
        angle, local = cabinet_placement(x, y, z, index, sign)
        normal = angle.to_matrix() @ Vector((0, -1, 0))
        array_gear.softened(local(0, 0, 0), (0.904, 0.713, 0.332), "Stage Powder Coat", 0.026, angle)
        array_gear.softened(local(0, -0.344, 0.008), (0.829, 0.085, 0.278),
                            "Stage Machined Edge", 0.016, angle)
        array_gear.softened(local(0, -0.389, 0.008), (0.793, 0.017, 0.244),
                            "Stage Cabinet", 0.008, angle)
        array_gear.screen(local(0, -0.400, 0.008), 0.771, 0.222,
                          "Stage Grille", angle, (4.0, 1.5))
        for offset_z in (-0.102, 0.115):
            array_gear.box(local(0, -0.410, offset_z), (0.762, 0.019, 0.011), "Stage Powder Coat", angle)
        for dx in (-0.394, 0.394):
            for dz in (-0.101, 0.111):
                array_gear.cylinder(local(dx, -0.411, dz), 0.012, 0.011,
                                     "Stage Hardware", normal, sides=8)
        for side in (-1, 1):
            array_gear.softened(local(side * 0.461, 0.075, 0.009), (0.035, 0.424, 0.267),
                                "Stage Cabinet", 0.009, angle)
            array_gear.softened(local(side * 0.482, 0.077, -0.024), (0.020, 0.285, 0.055),
                                "Stage Rubber", 0.005, angle)
            for end in (-0.121, 0.234):
                array_gear.cylinder(local(side * 0.489, end, 0.086), 0.023, 0.020,
                                     "Stage Hardware", (side, 0, 0), sides=8)
            if index < 5:
                first = local(side * 0.486, 0.174, -0.127)
                second = local(side * 0.486, 0.156, -0.235)
                array_gear.beam(first, second, 0.048, "Stage Machined Edge")
    array_gear.softened((x, 10.035, 5.023), (1.04, 0.624, 0.112), "Stage Brushed Alloy", 0.024)
    for dx in (-0.318, 0.318):
        array_gear.beam((x + dx, 9.877, 5.059), (x + dx * 0.63, 10.302, 5.495),
                        0.027, "Stage Machined Edge")
        array_gear.beam((x + dx, 10.217, 5.059), (x + dx * 0.63, 10.302, 5.495),
                        0.027, "Stage Machined Edge")
        array_gear.cylinder((x + dx * 0.63, 10.307, 5.495),
                             0.053, 0.058, "Stage Brushed Alloy", (0, 1, 0))
    return array_gear.make()


def subwoofers(collection, materials, sign):
    x = sign * 5.72
    subs = Batch(collection, materials, "ART Subwoofer Stack " + ("L" if sign < 0 else "R"), (x, 10.05, 0.75))
    for dx in (-0.475, 0.475):
        for z in (1.023, 1.563):
            center_x = x + dx
            subs.softened((center_x, 10.09, z), (0.924, 0.924, 0.505), "Stage Cabinet", 0.024)
            subs.softened((center_x, 9.608, z), (0.878, 0.114, 0.461), "Stage Brushed Alloy", 0.023)
            subs.softened((center_x, 9.545, z), (0.838, 0.040, 0.423), "Stage Cabinet", 0.013)
            subs.screen((center_x, 9.521, z + 0.001), 0.794, 0.378, "Stage Grille", repeat=(5.5, 2.5))
            subs.box((center_x, 9.515, z - 0.131), (0.758, 0.027, 0.016), "Stage Powder Coat")
            for corner in (-1, 1):
                for edge in (-0.188, 0.188):
                    subs.cylinder((center_x + corner * 0.401, 9.508, z + edge), 0.013, 0.009,
                                  "Stage Hardware", (0, -1, 0), sides=8)
                subs.softened((center_x + corner * 0.451, 10.067, z + 0.019), (0.041, 0.269, 0.195),
                              "Stage Powder Coat", 0.012)
                subs.softened((center_x + corner * 0.477, 10.066, z + 0.021), (0.016, 0.188, 0.134),
                              "Stage Rubber", 0.006)
                subs.box((center_x + corner * 0.488, 10.066, z + 0.022), (0.028, 0.153, 0.029),
                         "Stage Brushed Alloy")
    for dx in (-0.842, 0.842):
        subs.softened((x + dx, 10.064, 0.76), (0.168, 0.661, 0.024), "Stage Rubber", 0.008)
    return subs.make()


def floor_monitors(collection, materials):
    monitors = Batch(collection, materials, "ART Wedge Monitors", (0, 8.44, 0.75))
    for x in (-3.55, -1.82, 1.82, 3.55):
        points = ((-0.34, -0.286, 0.0), (0.34, -0.286, 0.0), (0.34, 0.286, 0.0), (-0.34, 0.286, 0.0),
                  (-0.317, -0.286, 0.322), (0.317, -0.286, 0.322),
                  (0.317, 0.286, 0.147), (-0.317, 0.286, 0.147))
        monitors.shape(points, BOX_FACES, (x, 8.44, 0.75), "Stage Cabinet")
        grille_rotation = Euler((radians(-107), 0, 0))
        grille_center = (x, 8.434, 0.989)
        monitors.screen(grille_center, 0.569, 0.505, "Stage Grille", grille_rotation, (3.7, 2.7))
        for dx in (-0.301, 0.301):
            monitors.beam((x + dx, 8.174, 1.072), (x + dx, 8.711, 0.908), 0.030, "Stage Brushed Alloy")
            monitors.softened((x + dx * 1.091, 8.431, 0.888), (0.041, 0.177, 0.069),
                              "Stage Graphite", 0.010)
        for z in (0.824, 1.025):
            monitors.box((x, 8.149, z), (0.577, 0.021, 0.022), "Stage Brushed Alloy")
        monitors.box((x, 8.134, 0.925), (0.080, 0.013, 0.023), "Stage Hardware")
        monitors.box((x + 0.099, 8.129, 0.924), (0.015, 0.010, 0.014), "Stage Teal Indicator")
    return monitors.make()


def stage_apron(collection, materials):
    fascia = Batch(collection, materials, "ART Stage Service Fascia", (0, 7.51, 0.4))
    openings = [(-4.78 + index * 1.062, -4.78 + (index + 1) * 1.062) for index in range(9)]
    openings.extend([(-6.98, -6.62), (6.62, 6.98)])
    for start, end in openings:
        x = (start + end) / 2
        fascia.softened((x, 7.494, 0.366), (end - start - 0.016, 0.024, 0.609),
                        "Stage Brushed Alloy", 0.006)
        fascia.screen((x, 7.480, 0.366), end - start - 0.076, 0.542,
                      "Stage Grille", repeat=(5.4, 3.6))
    return fascia.make()


def fixture_bank(collection, materials, y, suffix):
    bank = Batch(collection, materials, f"ART Articulated Showlight Housings {suffix}", (0, y, 4.63))
    for index, x in enumerate((-7.2, -4.8, -2.4, 0, 2.4, 4.8, 7.2)):
        shade = "Stage Violet Indicator" if index in (1, 4, 5) else "Stage Teal Indicator"
        bank.softened((x, y, 4.991), (0.341, 0.326, 0.208), "Stage Powder Coat", 0.044)
        bank.softened((x, y, 4.892), (0.354, 0.332, 0.063), "Stage Brushed Alloy", 0.016)
        for sign in (-1, 1):
            bank.softened((x + sign * 0.141, y - 0.015, 4.768), (0.055, 0.172, 0.243),
                          "Stage Powder Coat", 0.019)
            bank.cylinder((x + sign * 0.171, y - 0.021, 4.705), 0.041, 0.028,
                          "Stage Hardware", (sign, 0, 0))
        bulb_axis = Vector((0, -0.505 if y > 8 else 0.246, -0.864)).normalized()
        core = Vector((x, y - 0.025, 4.701))
        bank.profile(core, ((-0.106, 0.100), (-0.082, 0.118), (0.086, 0.142),
                            (0.148, 0.133)), "Stage Cabinet", bulb_axis, sides=16)
        bank.profile(core, ((0.112, 0.143), (0.145, 0.137), (0.158, 0.131)),
                     "Stage Brushed Alloy", bulb_axis, sides=16)
        lens = core + 0.160 * bulb_axis
        bank.cylinder(lens, 0.114, 0.013, "Stage Display Glass", bulb_axis, sides=18)
        bank.cylinder(lens + 0.009 * bulb_axis, 0.077, 0.010, shade, bulb_axis, sides=16)
    return bank.make()


def build_stage_assets(scene, collections, materials, *, add_fixture_housings=True):
    """Place independent equipment groups inside the approved stage envelope.

    Pass the existing stage collection as `collections["Stage"]`. Local namespaced
    materials are supplied automatically. A supplied `materials["Stage LED"]`
    overrides the UV-mapped display's locally generated placeholder material.
    """
    if collections["Stage"] not in scene.collection.children_recursive:
        raise ValueError("The Stage collection must be linked to the target scene")
    parent = collections["Stage"]
    values = stage_materials(materials)
    booth_group = subgroup(parent, "Booth")
    booth = dj_booth(booth_group, values)
    console = dj_controls(booth_group, values)
    led_frame, led_display = led_wall(subgroup(parent, "LED"), values)
    left = subgroup(parent, "Audio L")
    right = subgroup(parent, "Audio R")
    result = {
        "booth": booth,
        "controls": console,
        "led_frame": led_frame,
        "led_display": led_display,
        "audio_left": (line_array(left, values, -1), subwoofers(left, values, -1)),
        "audio_right": (line_array(right, values, 1), subwoofers(right, values, 1)),
        "monitors": floor_monitors(subgroup(parent, "Monitors"), values),
        "apron": stage_apron(subgroup(parent, "Apron"), values),
    }
    if add_fixture_housings:
        fixtures = subgroup(parent, "Fixtures")
        result["fixtures"] = (fixture_bank(fixtures, values, 5.0, "Front"), fixture_bank(fixtures, values, 10.3, "Rear"))
    return result
