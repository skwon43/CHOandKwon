"""Reference-oriented social seating and side-lounge modules fitted to the approved proxies."""

from math import cos, pi, sin
from random import Random

import bpy
import numpy as np
from mathutils import Vector

from art_surfaces import field, normal_map, packed_image
from stage_assets import Batch, pbr, rectangular_loop


def mapped_finish(name, fallback, color, relief, roughness):
    material = pbr(name, fallback, 0, roughness)
    tree = material.node_tree
    surface = next(node for node in tree.nodes if node.type == "BSDF_PRINCIPLED")
    base = tree.nodes.new("ShaderNodeTexImage")
    base.image = packed_image(f"{name} · Color", color, color=True)
    normal_texture = tree.nodes.new("ShaderNodeTexImage")
    normal_texture.image = packed_image(f"{name} · Normal", normal_map(relief, 0.86))
    normal = tree.nodes.new("ShaderNodeNormalMap")
    normal.inputs["Strength"].default_value = 0.46
    tree.links.new(base.outputs["Color"], surface.inputs["Base Color"])
    tree.links.new(normal_texture.outputs["Color"], normal.inputs["Color"])
    tree.links.new(normal.outputs["Normal"], surface.inputs["Normal"])
    return material


def finish_palette():
    rng = np.random.default_rng(20197)
    size = 256
    n1 = field(rng, size, 56, 62)
    n2 = field(rng, size, 103, 98)
    n3 = field(rng, size, 5, 7)
    creases = np.maximum(0, 0.75 * n1 - 0.08) ** 1.9
    leather_value = 0.009 * n1 + 0.010 * n2 + 0.020 * n3 - 0.043 * creases
    leather_color = np.asarray((0.215, 0.185, 0.164), dtype=np.float32) + leather_value[..., None]
    leather = mapped_finish("AR2 | Black leather", (0.037, 0.032, 0.029),
                            leather_color, 0.27 * n2 - 0.30 * creases, 0.42)
    grain = field(rng, size, 48, 43)
    clouds = field(rng, size, 6, 5)
    threads = field(rng, size, 11, 12)
    x, y = np.meshgrid(np.arange(size) / size, np.arange(size) / size)
    band = np.abs(np.sin(2 * pi * (2 * x + y + 0.10 * threads)))
    veins = np.maximum(0, 1 - 19 * band) ** 2
    stone_value = 0.019 * grain + 0.054 * clouds + 0.069 * veins
    stone_color = np.asarray((0.205, 0.211, 0.217), dtype=np.float32) + stone_value[..., None]
    stone = mapped_finish("AR2 | Honed black stone", (0.040, 0.044, 0.047),
                          stone_color, 0.062 * grain + 0.027 * veins, 0.29)
    smoke = pbr("AR2 | Smoke glass", (0.18, 0.123, 0.082), 0.10, 0.29)
    surface = next(node for node in smoke.node_tree.nodes if node.type == "BSDF_PRINCIPLED")
    surface.inputs["Alpha"].default_value = 0.43
    smoke.diffuse_color = (0.18, 0.123, 0.082, 0.43)
    palette = {
        "Leather": leather,
        "Stone": stone,
        "Smoke": smoke,
        "Seam": pbr("AR2 | Leather piping", (0.049, 0.039, 0.031), 0, 0.56),
        "Pillow": pbr("AR2 | Taupe woven textile", (0.103, 0.078, 0.061), 0, 0.78),
        "Metal": pbr("AR2 | Darkened steel", (0.047, 0.054, 0.060), 0.69, 0.37),
        "Bronze": pbr("AR2 | Burnished bronze", (0.216, 0.123, 0.063), 0.64, 0.35),
        "Lamp": pbr("AR2 | Amber opal", (0.93, 0.46, 0.12), 0.05, 0.44, 3.25),
        "Shade": pbr("AR2 | Satin brass shade", (0.37, 0.207, 0.088), 0.58, 0.37),
        "Clay": pbr("AR2 | Charcoal ceramic", (0.057, 0.056, 0.049), 0.11, 0.60),
        "Earth": pbr("AR2 | Planter soil", (0.035, 0.023, 0.017), 0, 0.93),
        "Leaf": pbr("AR2 | Rubber plant olive", (0.055, 0.102, 0.035), 0, 0.49),
        "LeafTip": pbr("AR2 | Rubber plant leaf edge", (0.086, 0.133, 0.044), 0, 0.53),
    }
    return palette


class Furnish(Batch):
    """Extend the preceding art pass's mesh batch with textured padded lofts."""

    def projected_poly(self, vertices, faces, material, *, smooth=False, tile=0.36):
        start = len(self.face_info)
        self.poly(vertices, faces, material, smooth=smooth)
        if material not in {"Leather", "Stone"}:
            return
        for index, face in enumerate(faces):
            pts = [Vector(vertices[i]) for i in face]
            normal = (pts[1] - pts[0]).cross(pts[2] - pts[0])
            depth_axis = 2 if abs(normal.z) < max(abs(normal.x), abs(normal.y)) else 1
            across_axis = 1 if depth_axis == 2 and abs(normal.x) > abs(normal.y) else 0
            uv = tuple((point[across_axis] / tile, point[depth_axis] / tile) for point in pts)
            self.face_info[start + index] = (material, smooth, uv)

    def loft(self, bands, material, *, smooth=True, tile=0.36):
        points = [point for band in bands for point in band]
        count = len(bands[0])
        sides = []
        for level in range(len(bands) - 1):
            start = count * level
            for index in range(count):
                next_index = (index + 1) % count
                sides.append((start + index, start + next_index, start + count + next_index,
                              start + count + index))
        self.projected_poly(points, sides, material, smooth=smooth, tile=tile)
        cap_start = len(points) - count
        self.projected_poly(points[:count], [tuple(reversed(range(count)))], material, tile=tile)
        self.projected_poly(points[cap_start:], [tuple(range(count))], material, tile=tile)

    def upholstered(self, position, size, material, padding, *, lean=0.0, bow=None):
        x, y, z = position
        width, depth, height = size
        padding = min(padding, width * 0.19, depth * 0.22)
        bands = []
        for level, tuck in ((0, 0.54), (0.13, 0.23), (0.37, 0), (0.70, 0),
                            (0.92, 0.19), (1, 0.51)):
            inset = tuck * padding
            loop = rectangular_loop(width / 2 - inset, depth / 2 - inset, padding)
            bands.append([(x + u, y + v + lean * level + (bow(x + u) if bow else 0), z + level * height)
                          for u, v in loop])
        self.loft(bands, material)

    def tabletop(self, width, depth, height, oval):
        bands = []
        for z, inset in ((height - 0.057, 0.010), (height - 0.044, 0),
                         (height - 0.012, 0), (height, 0.006)):
            if oval:
                points = [((width / 2 - inset) * cos(i * pi / 24),
                           (depth / 2 - inset) * sin(i * pi / 24)) for i in range(48)]
            else:
                points = rectangular_loop(width / 2 - inset, depth / 2 - inset, 0.052)
            bands.append([(x, y, z) for x, y in points])
        self.loft(bands, "Stone", tile=0.62)


def subset(parent, name):
    group = bpy.data.collections.new(f"AR2 Lounge | {name}")
    parent.children.link(group)
    group.asset_mark()
    group.asset_data.description = "Original WORLD-ART-02 lounge furniture, authored in metres."
    group.asset_data.tags.new("Underground Club")
    return group


def room_dimensions(spec, angle):
    lo, hi = spec["min"], spec["max"]
    span = [b - a for a, b in zip(lo, hi)]
    anchor = ((lo[0] + hi[0]) / 2, (lo[1] + hi[1]) / 2, lo[2])
    width, depth = span[:2] if abs(angle) < 0.01 else span[1::-1]
    return anchor, width, depth, span[2]


def link_asset(data, group, name, anchor, angle, *, fit=None, decor=None):
    obj = bpy.data.objects.new(name, data)
    obj.location = anchor
    obj.rotation_euler.z = angle
    group.objects.link(obj)
    if fit:
        obj["related_collision_id"] = fit
        obj["ar2_furniture"] = True
    if decor:
        obj["ar2_decoration"] = True
        obj["ar2_decor_for"] = decor
    return obj


def mesh_from(batch):
    obj = batch.make()
    data = obj.data
    bpy.data.objects.remove(obj, do_unlink=True)
    return data


def sofa_mesh(group, materials, label, width, depth, height, bays, *, crescent=False, tray=False):
    sofa = Furnish(group, materials, label)
    # Exact dimensions are carried by the continuous padded base. Raised cushions follow the arc.
    sofa.upholstered((0, 0, 0.086), (width, depth, 0.249), "Leather", min(depth * 0.17, 0.11))
    sofa.softened((0, -0.008, 0.112), (width - 0.054, depth - 0.070, 0.157), "Metal", 0.024)
    for x in (-width / 2 + 0.105, width / 2 - 0.105):
        for y in (-depth / 2 + 0.106, depth / 2 - 0.106):
            sofa.softened((x, y, 0.047), (0.109, 0.100, 0.094), "Metal", 0.016)
    full_span = width - 0.17 - (0.38 if tray else 0)
    span_start = -width / 2 + 0.085
    bay_width = full_span / bays
    def curve(u):
        return (0.13 if tray else 0.18) * (2 * u / width) ** 2 if crescent else 0.0

    def back_curve(u):
        return curve(u) * 0.78

    depth_pad = depth - (0.39 if crescent else 0.19)
    back_pad = 0.235 if crescent else 0.171
    for index in range(bays):
        u = span_start + (index + 0.5) * bay_width
        v = 0.032 if crescent else 0.045
        sofa.upholstered((u, v, 0.305), (bay_width - 0.015, depth_pad, 0.180),
                         "Leather", 0.075, bow=curve)
        back_y = -depth / 2 + back_pad / 2 + 0.057
        sofa.upholstered((u, back_y, 0.381), (bay_width - 0.011, back_pad, height - 0.381),
                         "Leather", 0.069, lean=-0.027, bow=back_curve)
        seam_y = v + depth_pad / 2 - 0.030
        start, end = u - bay_width / 2 + 0.055, u + bay_width / 2 - 0.055
        sofa.beam((start, seam_y + curve(start), 0.404),
                  (end, seam_y + curve(end), 0.404), 0.0055, "Seam")
        sofa.beam((start, back_y + back_pad / 2 - 0.018 + back_curve(start), height - 0.091),
                  (end, back_y + back_pad / 2 - 0.018 + back_curve(end), height - 0.091),
                  0.005, "Seam")
    for sign in (-1, 1):
        if tray and sign == 1:
            continue
        sofa.upholstered((sign * (width / 2 - 0.082), 0.035, 0.311),
                         (0.148, depth - 0.075, 0.262), "Leather", 0.058)
    if tray:
        # The end cap is a small integrated plant landing inside the footprint.
        sofa.softened((width / 2 - 0.203, 0, 0.356), (0.392, depth - 0.069, 0.059), "Metal", 0.026)
    if crescent:
        for sign in (-1, 1):
            if tray and sign == 1:
                continue
            u = sign * (width / 2 - 0.415)
            sofa.upholstered((u, -depth * 0.149 + back_curve(u), 0.467), (0.31, 0.211, 0.232),
                             "Pillow", 0.048, lean=-0.037)
    return mesh_from(sofa)


def table_mesh(group, materials, label, width, depth, height, *, oval):
    table = Furnish(group, materials, label)
    if oval:
        table.profile((0, 0, 0), ((0, 0.274), (0.022, 0.286), (0.083, 0.219), (0.390, 0.214),
                                    (height - 0.055, 0.238)), "Metal", sides=28)
        table.cylinder((0, 0, 0.045), 0.237, 0.026, "Bronze", sides=28)
    else:
        for x in (-0.27 * width, 0.27 * width):
            for y in (-0.31 * depth, 0.31 * depth):
                table.softened((x, y, (height - 0.03) / 2), (0.054, 0.052, height - 0.03),
                               "Metal", 0.009)
        table.softened((0, 0, 0.083), (width * 0.65, depth * 0.69, 0.027), "Metal", 0.010)
    table.tabletop(width, depth, height, oval)
    return mesh_from(table)


def lamp_mesh(group, materials, label, scale):
    lamp = Furnish(group, materials, label)
    lamp.profile((0, 0, 0), tuple((h * scale, r * scale) for h, r in
                 ((0, 0.085), (0.014, 0.088), (0.036, 0.071), (0.050, 0.042))),
                 "Bronze", sides=20)
    lamp.cylinder((0, 0, 0.107 * scale), 0.017 * scale, 0.125 * scale, "Metal", sides=12)
    lamp.profile((0, 0, 0), tuple((h * scale, r * scale) for h, r in
                 ((0.176, 0.111), (0.180, 0.119), (0.204, 0.114), (0.236, 0.098),
                  (0.263, 0.067), (0.276, 0.030), (0.280, 0.009))), "Shade", sides=24)
    lamp.cylinder((0, 0, 0.176 * scale), 0.106 * scale, 0.014 * scale, "Lamp", sides=24)
    lamp.profile((0, 0, 0), ((0.146 * scale, 0.026 * scale),
                             (0.174 * scale, 0.038 * scale)), "Lamp", sides=14)
    return mesh_from(lamp)


def plant_mesh(group, materials, label, scale, seed):
    plant = Furnish(group, materials, label)
    plant.profile((0, 0, 0), tuple((z * scale, r * scale) for z, r in
                  ((0, 0.073), (0.013, 0.077), (0.147, 0.107), (0.160, 0.108))),
                  "Clay", sides=16)
    plant.cylinder((0, 0, 0.158 * scale), 0.100 * scale, 0.014 * scale, "Earth", sides=16)
    gen = Random(seed)
    for index in range(11):
        angle = 2 * pi * index / 11 + gen.uniform(-0.14, 0.14)
        reach = scale * gen.uniform(0.097, 0.191)
        rise = scale * gen.uniform(0.17, 0.42)
        base_z = 0.151 * scale
        start = (0, 0, base_z)
        attach = (0.22 * reach * cos(angle), 0.22 * reach * sin(angle), base_z + 0.40 * rise)
        plant.beam(start, attach, 0.005 * scale, "LeafTip")
        sections = []
        for i in range(6):
            t = i / 5
            r = (0.22 + 0.78 * t) * reach
            z = base_z + (0.40 + 0.83 * t - 0.29 * t * t) * rise
            half = scale * (0.002 + 0.036 * sin(pi * t))
            x, y = r * cos(angle), r * sin(angle)
            sections.append(((x + half * sin(angle), y - half * cos(angle), z - 0.006 * scale),
                             (x, y, z),
                             (x - half * sin(angle), y + half * cos(angle), z - 0.006 * scale)))
        points = [point for section in sections for point in section]
        faces = []
        for i in range(len(sections) - 1):
            base = i * 3
            faces.extend(((base, base + 3, base + 4, base + 1),
                          (base + 1, base + 4, base + 5, base + 2)))
        plant.poly(points, faces, "Leaf" if index % 3 else "LeafTip", smooth=True)
    return mesh_from(plant)


def partition_mesh(group, materials, label, width, depth, height, *, narrow=False):
    partition = Furnish(group, materials, label)
    outer = -depth / 2 + 0.045
    sections = 7 if narrow else 12
    edge = width / 2 - 0.069
    anchors = []
    for index in range(sections + 1):
        u = -edge + 2 * edge * index / sections
        t = abs(u) / edge
        v = outer + (0.114 if narrow else 0.156) * t ** 3
        anchors.append((u, v))
        partition.softened((u, v, height / 2 + 0.035), (0.023, 0.035, height - 0.070), "Metal", 0.008)
    for index in range(sections):
        u0, v0 = anchors[index]
        u1, v1 = anchors[index + 1]
        partition.beam((u0, v0, 0.279), (u1, v1, 0.279), 0.028, "Metal")
        partition.beam((u0, v0, height), (u1, v1, height), 0.034, "Metal")
        partition.poly([(u0, v0, 0.286), (u1, v1, 0.286),
                        (u1, v1, height - 0.017), (u0, v0, height - 0.017)],
                       [(0, 1, 2, 3)], "Smoke")
        studs = 3 if narrow else 4
        for rib in range(1, studs):
            f = rib / studs
            u = u0 + (u1 - u0) * f
            v = v0 + (v1 - v0) * f
            partition.box((u, v + 0.009, (height + 0.286) / 2),
                          (0.006, 0.013, height - 0.286), "Bronze")
    return mesh_from(partition)


def world_point(origin, angle, xyz):
    x, y, z = xyz
    return (origin[0] + x * cos(angle) - y * sin(angle),
            origin[1] + x * sin(angle) + y * cos(angle), origin[2] + z)


def lamp_placement(data, group, fit_id, anchor, scale, power):
    weight = 1.0 if fit_id.startswith("Front") else 0.60
    obj = link_asset(data, group, f"AR2 Lamp {fit_id}", anchor, 0, decor=fit_id)
    fixture = {
        "id": f"Lounge{fit_id}Amber",
        "position": world_point(anchor, 0, (0, 0, 0.162 * scale)),
        "color": (1.0, 0.58, 0.26),
        "power": power,
        "radius": 0.061 * scale,
        "web_power": power * 0.36 * weight,
        "object": obj.name,
    }
    obj["ar2_practical"] = fixture["id"]
    return fixture


def build_lounges(scene, plan):
    """Return reusable lounge meshes and matching fixture placements.

    The caller owns removing the preceding pass's visual assets and placing
    practical point lights. This function does not touch approved proxy geometry.
    """
    parent = next(group for group in scene.collection.children_recursive if group.name == "Lounge")
    front = subset(parent, "Front")
    side_bays = subset(parent, "Side Bays")
    practicals = subset(parent, "Practical Fixtures")
    privacy = subset(parent, "Screens and Plants")
    materials = finish_palette()
    specs = {item["id"]: item for item in plan["collision_boxes"] if item["kind"] == "furniture"}
    fits = {}
    fixtures = []

    for identifier, angle, count, tray in (("FrontLoungeRear", 0.0, 5, False),
                                            ("FrontLoungeEnd", -pi / 2, 2, True)):
        anchor, width, depth, height = room_dimensions(specs[identifier], angle)
        seat = sofa_mesh(front, materials, f"AR2 Crescent Sofa {identifier}", width, depth,
                         height, count, crescent=True, tray=tray)
        fits[identifier] = link_asset(seat, front, f"AR2 {identifier}", anchor, angle, fit=identifier)
        partition = partition_mesh(privacy, materials, f"AR2 Privacy Screen {identifier}", width,
                                   depth, 1.36 if not tray else 1.30, narrow=tray)
        link_asset(partition, privacy, f"AR2 Smoke Screen {identifier}", anchor, angle,
                   decor=identifier)
        if tray:
            leaf = plant_mesh(privacy, materials, "AR2 Large Potted Rubber Plant", 1.07, 208)
            pos = world_point(anchor, angle, (width / 2 - 0.203, 0, 0.386))
            link_asset(leaf, privacy, "AR2 Front Side Console Rubber Plant", pos, angle, decor=identifier)

    identifier = "FrontLoungeTable"
    anchor, width, depth, height = room_dimensions(specs[identifier], 0)
    table = table_mesh(front, materials, "AR2 Oval Table Module", width, depth, height, oval=True)
    fits[identifier] = link_asset(table, front, "AR2 Front Oval Coffee Table", anchor, 0, fit=identifier)
    flagship_lamp = lamp_mesh(practicals, materials, "AR2 Brass Opal Table Lamp", 1.07)
    fixture_top = world_point(anchor, 0, (-0.27, -0.011, height))
    fixtures.append(lamp_placement(flagship_lamp, practicals, identifier, fixture_top, 1.07, 13.5))
    plant = plant_mesh(privacy, materials, "AR2 Low Potted Rubber Plant", 0.63, 4279)
    link_asset(plant, privacy, "AR2 Front Table Plant",
               world_point(anchor, 0, (0.69, 0.041, height)), 0, decor=identifier)

    side_sofa = {}
    side_table = {}
    lamp = lamp_mesh(practicals, materials, "AR2 Side Brass Opal Table Lamp", 0.80)
    for side, angle in (("West", -pi / 2), ("East", pi / 2)):
        for index in range(1, 6):
            identifier = f"{side}Sofa{index}"
            anchor, width, depth, height = room_dimensions(specs[identifier], angle)
            dims = tuple(round(value, 5) for value in (width, depth, height))
            if dims not in side_sofa:
                side_sofa[dims] = sofa_mesh(side_bays, materials, "AR2 Side Sofa Module",
                                            *dims, 2)
            fits[identifier] = link_asset(side_sofa[dims], side_bays, f"AR2 {identifier}",
                                         anchor, angle, fit=identifier)
            identifier = f"{side}Table{index}"
            anchor, width, depth, height = room_dimensions(specs[identifier], angle)
            dims = tuple(round(value, 5) for value in (width, depth, height))
            if dims not in side_table:
                side_table[dims] = table_mesh(side_bays, materials, "AR2 Side Table Module", *dims, oval=False)
            fits[identifier] = link_asset(side_table[dims], side_bays, f"AR2 {identifier}",
                                         anchor, angle, fit=identifier)
            anchor_x = -0.117 if index % 2 else 0.117
            lamp_pos = world_point(anchor, angle, (anchor_x, -0.011, height))
            fixtures.append(lamp_placement(lamp, practicals, identifier, lamp_pos, 0.80, 7.1))
            if index in (1, 4):
                plant_pos = world_point(anchor, angle, (-1.75 * anchor_x, 0.018, height))
                link_asset(plant, privacy, f"AR2 {side} Table Plant {index}", plant_pos, angle, decor=identifier)

    for group, pivot in ((front, (-8.49, -13.61, 0.0)), (side_bays, (0, 0, 0.45)),
                         (practicals, (0, 0, 0.48)), (privacy, (-10.04, -14.15, 0.0))):
        group.instance_offset = pivot
    return {"collections": {"front": front, "side_bays": side_bays,
                            "practicals": practicals, "privacy": privacy},
            "fits": fits, "fixtures": fixtures}
