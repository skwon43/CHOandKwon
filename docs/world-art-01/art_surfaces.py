"""Local texture sources and architectural finishing for the WORLD-ART-01 club."""

from hashlib import sha256

import bpy
import numpy as np


SEED = 820431
FLOOR_TILE_METERS = (7.5, 7.5)
CAST_TILE_METERS = (2.36, 3.10)
STEEL_TILE_METERS = (1.10, 1.10)
FLOOR_KEY = "Honed charcoal slab"
CAST_KEY = "Board-formed concrete"
STEEL_KEY = "Powder-coated structural steel"
NOSING_KEY = "Burnished stair nosing"


def field(random, size, x_cells, y_cells):
    """Smooth periodic noise whose wrapped tile boundaries match."""
    grid = random.uniform(-1.0, 1.0, (y_cells, x_cells)).astype(np.float32)
    x = np.arange(size, dtype=np.float32) * (x_cells / size)
    y = np.arange(size, dtype=np.float32) * (y_cells / size)
    ix, iy = x.astype(np.intp), y.astype(np.intp)
    tx, ty = x - ix, y - iy
    tx = (tx * tx * (3.0 - 2.0 * tx)).astype(np.float32)[None, :]
    ty = (ty * ty * (3.0 - 2.0 * ty)).astype(np.float32)[:, None]
    left, right = ix[None, :], ((ix + 1) % x_cells)[None, :]
    bottom, top = iy[:, None], ((iy + 1) % y_cells)[:, None]
    a = grid[bottom, left] * (1 - tx) + grid[bottom, right] * tx
    b = grid[top, left] * (1 - tx) + grid[top, right] * tx
    return a * (1 - ty) + b * ty


def coordinates(size):
    axis = (np.arange(size, dtype=np.float32) + 0.5) / size
    return axis[None, :], axis[:, None]


def normal_map(height, strength):
    dx = (np.roll(height, -1, axis=1) - np.roll(height, 1, axis=1)) * strength
    dy = (np.roll(height, -1, axis=0) - np.roll(height, 1, axis=0)) * strength
    length = np.sqrt(dx * dx + dy * dy + 1)
    return np.stack(((1 - dx / length) * 0.5, (1 - dy / length) * 0.5, (1 + 1 / length) * 0.5), axis=-1)


def rgb_tone(base, variation):
    return np.clip(np.asarray(base, dtype=np.float32)[None, None, :] + variation[:, :, None], 0, 1)


def floor_maps(size):
    random = np.random.default_rng(SEED)
    broad_stains = field(random, size, 4, 5)
    sealer = field(random, size, 11, 18)
    aggregate = field(random, size, 128, 139)
    pores = np.square(np.maximum(0, field(random, size, 242, 267) - 0.60))
    flow = field(random, size, 16, 38)
    brightness = 0.053 * broad_stains + 0.027 * sealer + 0.012 * flow + 0.014 * aggregate - 0.085 * pores
    color = rgb_tone((0.335, 0.352, 0.382), brightness)
    roughness = np.clip(0.407 + 0.052 * broad_stains - 0.055 * sealer + 0.022 * flow + 0.018 * aggregate, 0.30, 0.52)
    height = 0.26 * aggregate + 0.16 * flow - 0.55 * pores
    return color, normal_map(height, 0.58), roughness


def cast_maps(size):
    random = np.random.default_rng(SEED + 41)
    u, v = coordinates(size)
    broad = field(random, size, 5, 4)
    mineral = field(random, size, 31, 40)
    grain = field(random, size, 132, 133)
    pitting = np.square(np.maximum(0, field(random, size, 211, 231) - 0.43))
    streaks = field(random, size, 55, 5)
    form_line = np.exp(-np.square(np.minimum(v, 1 - v) / 0.0020))
    form_line = form_line + 0.72 * np.exp(-np.square((v - 0.47) / 0.0017))
    ties = np.zeros((size, size), dtype=np.float32)
    rims = np.zeros_like(ties)
    for tile_x, tile_y in ((0.23, 0.24), (0.73, 0.24), (0.24, 0.73), (0.74, 0.73)):
        distance = np.sqrt(np.square((u - tile_x) * 2.36) + np.square((v - tile_y) * 3.10))
        ties += np.exp(-np.power(distance / 0.020, 3))
        rims += np.exp(-np.square((distance - 0.026) / 0.007))
    brightness = (
        0.059 * broad + 0.033 * mineral + 0.025 * streaks + 0.015 * grain
        - 0.19 * pitting - 0.23 * ties + 0.031 * rims - 0.068 * form_line
    )
    color = rgb_tone((0.487, 0.475, 0.465), brightness)
    roughness = np.clip(0.77 + 0.044 * mineral + 0.05 * streaks + 0.026 * grain + 0.12 * pitting, 0.65, 0.89)
    height = 0.19 * grain + 0.07 * streaks + 0.16 * mineral - 0.71 * pitting - 1.40 * ties + 0.13 * rims - 0.29 * form_line
    return color, normal_map(height, 0.67), roughness


def steel_maps(size):
    random = np.random.default_rng(SEED + 83)
    rolls = field(random, size, 70, 8)
    paint = field(random, size, 127, 144)
    variance = field(random, size, 9, 10)
    color = rgb_tone((0.208, 0.225, 0.253), 0.013 * rolls + 0.008 * paint + 0.017 * variance)
    roughness = np.clip(0.48 + 0.043 * paint + 0.040 * variance, 0.39, 0.57)
    return color, normal_map(0.27 * paint + 0.065 * rolls, 0.28), roughness


def packed_image(name, rgb, *, color=False):
    size = rgb.shape[0]
    image = bpy.data.images.new(name, width=size, height=size, alpha=False)
    image.colorspace_settings.name = "sRGB" if color else "Non-Color"
    pixels = np.ones((size, size, 4), dtype=np.float32)
    pixels[:, :, :3] = rgb
    image.pixels.foreach_set(pixels.ravel())
    image.update()
    image.pack()
    if image.packed_file is None:
        raise RuntimeError(f"Could not pack {name}")
    return image


def plain_material(name, color, roughness, metallic=0):
    material = bpy.data.materials.new(f"ART | {name}")
    material.use_nodes = True
    material.diffuse_color = (*color, 1.0)
    shader = material.node_tree.nodes["Principled BSDF"]
    shader.inputs["Base Color"].default_value = (*color, 1.0)
    shader.inputs["Roughness"].default_value = roughness
    shader.inputs["Metallic"].default_value = metallic
    return material


def mapped_material(key, fallback, map_factory, resolution, metallic=0):
    material = plain_material(key, fallback, 0.48, metallic)
    color, normal, roughness = map_factory(resolution)
    orm = np.stack((np.ones_like(roughness), roughness, np.full_like(roughness, metallic)), axis=-1)
    images = (
        packed_image(f"ART {key} Base Color", color, color=True),
        packed_image(f"ART {key} Normal", normal),
        packed_image(f"ART {key} Roughness Metallic", orm),
    )
    nodes = material.node_tree.nodes
    links = material.node_tree.links
    textures = []
    for index, image in enumerate(images):
        texture = nodes.new("ShaderNodeTexImage")
        texture.location = (-650, 380 - 260 * index)
        texture.label = image.name
        texture.image = image
        texture.extension = "REPEAT"
        textures.append(texture)
    bsdf = nodes["Principled BSDF"]
    normal_node = nodes.new("ShaderNodeNormalMap")
    normal_node.location = (-350, 120)
    packed_node = nodes.new("ShaderNodeSeparateColor")
    packed_node.location = (-350, -145)
    links.new(textures[0].outputs["Color"], bsdf.inputs["Base Color"])
    links.new(textures[1].outputs["Color"], normal_node.inputs["Color"])
    links.new(normal_node.outputs["Normal"], bsdf.inputs["Normal"])
    links.new(textures[2].outputs["Color"], packed_node.inputs["Color"])
    links.new(packed_node.outputs["Green"], bsdf.inputs["Roughness"])
    links.new(packed_node.outputs["Blue"], bsdf.inputs["Metallic"])
    return material, images


def project_uv(obj, tile_sizes):
    mesh = obj.data
    layer = mesh.uv_layers.active or mesh.uv_layers.new(name="UVMap")
    digest = sha256(obj.get("plan_id", obj.name).encode()).digest()
    jitter = (digest[0] / 255, digest[1] / 255)
    for polygon in mesh.polygons:
        material = mesh.materials[polygon.material_index]
        if material.name not in tile_sizes:
            continue
        size = tile_sizes[material.name]
        normal = polygon.normal
        if abs(normal.z) >= max(abs(normal.x), abs(normal.y)):
            u_axis, v_axis = 0, 1
        elif abs(normal.x) >= abs(normal.y):
            u_axis, v_axis = 1, 2
        else:
            u_axis, v_axis = 0, 2
        offset = (0, 0) if material.name == f"ART | {FLOOR_KEY}" else jitter
        for loop_index in polygon.loop_indices:
            point = mesh.vertices[mesh.loops[loop_index].vertex_index].co
            layer.uv[loop_index].vector = (
                point[u_axis] / size[0] + offset[0],
                point[v_axis] / size[1] + offset[1],
            )


def stage_walk_material(obj, floor, concrete):
    mesh = obj.data
    mesh.materials.clear()
    mesh.materials.append(floor)
    mesh.materials.append(concrete)
    for polygon in mesh.polygons:
        polygon.material_index = 0 if polygon.normal.z > 0.65 else 1


def finish_existing_architecture(club, materials, tile_sizes):
    floor, concrete, steel, nosing = materials
    source_finishes = {
        "Concrete": concrete,
        "Concrete Dark": concrete,
        "Ceiling": concrete,
        "Terrace": concrete,
        "Dance Floor": floor,
        "Steel": steel,
        "Metal Edge": nosing,
    }
    changed = []
    for collection in ("Architecture", "Ceiling"):
        for obj in list(club.collections[collection].objects):
            if obj.type != "MESH":
                continue
            if obj.name.startswith("Walk_"):
                stage_walk_material(obj, floor, concrete)
            else:
                for index, material in enumerate(obj.data.materials):
                    if material.name in source_finishes:
                        obj.data.materials[index] = source_finishes[material.name]
                if obj.name.startswith(("Solid_", "Ceiling_Facade", "Ceiling_Outer")):
                    bevel = obj.modifiers.new("Small formwork edge break", "BEVEL")
                    bevel.width = 0.012
                    bevel.segments = 2
                    bevel.harden_normals = True
            project_uv(obj, tile_sizes)
            changed.append(obj.name)
    for obj in club.collections["Stage"].objects:
        if obj.name.startswith("Walk_Stage"):
            stage_walk_material(obj, floor, concrete)
            project_uv(obj, tile_sizes)
            changed.append(obj.name)
        elif obj.name == "Stage safety edge and landing trims":
            for index, material in enumerate(obj.data.materials):
                if material.name == "Restricted":
                    obj.data.materials[index] = nosing
            changed.append(obj.name)
    return changed


def finish_floor_joints(club, plan, finish):
    zone = next(item for item in plan["zones"] if item["id"] == "Dance")
    x0, y0, x1, y1 = zone["bounds"]
    joints = club.parts("Architecture", "ART | Sealed slab control joints")
    for y in (-6.2, -1.15, 4.05):
        joints.box(((x0 + x1) / 2, y, 0.004), (x1 - x0 - 0.06, 0.008, 0.002), finish)
    for x in (-3.44, 3.44):
        joints.box((x, (y0 + y1) / 2, 0.004), (0.008, y1 - y0 - 0.04, 0.002), finish)
    obj = joints.make()
    obj["visual_only"] = True
    return obj


def finish_stairs(club, plan, nosing_key, reveal_key):
    terrace = club.parts("Architecture", "ART | Lounge treads and step nosing")
    deck = club.parts("Stage", "ART | Stage apron panels and tread joints")
    for step in plan["walk_surfaces"]:
        if step["kind"] != "step":
            continue
        x0, y0, x1, y1 = step["bounds"]
        height = step["z0"]
        if step["id"].startswith("Stage"):
            deck.box(((x0 + x1) / 2, y0 + 0.065, height + 0.003),
                     (x1 - x0 - 0.08, 0.024, 0.004), nosing_key)
        else:
            side = -1 if step["id"].startswith("West") else 1
            edge = x1 if side < 0 else x0
            terrace.box((edge + side * 0.019, (y0 + y1) / 2, height + 0.003),
                        (0.027, y1 - y0 - 0.045, 0.004), nosing_key)
    stage = next(item for item in plan["walk_surfaces"] if item["id"] == "Stage")
    x0, y0, x1, _ = stage["bounds"]
    for x in (-4.2, -2.8, -1.4, 0, 1.4, 2.8, 4.2):
        deck.box((x, y0, 0.38), (0.014, 0.013, 0.53), reveal_key)
    deck.box(((x0 + x1) / 2, y0, 0.075), (x1 - x0 - 0.05, 0.013, 0.016), nosing_key)
    results = (terrace.make(), deck.make())
    for obj in results:
        obj["visual_only"] = True
    return results


def finish_overhead(club, steel_key, plate_key):
    supports = club.parts("Architecture", "ART | Suspended truss brackets and bolted flanges")
    conduits = club.parts("Ceiling", "ART | Overhead service conduits and couplers")
    for y in (-7.6, -1.3, 5.0, 10.3):
        for side in (-1, 1):
            x = side * 7.70
            supports.box((x, y, 5.50), (0.23, 0.43, 0.072), steel_key)
            supports.box((x, y, 5.66), (0.096, 0.24, 0.31), steel_key)
            supports.box((x, y, 5.83), (0.28, 0.37, 0.064), plate_key)
            for dy in (-0.152, 0.152):
                supports.cylinder((x, y + dy, 5.445), 0.024, 0.018, plate_key, sides=6)
    for x in (-8.05, -8.14, 8.05, 8.14):
        conduits.tube((x, -12.7, 5.77), (x, 10.9, 5.77), 0.038, steel_key)
        for y in (-10.8, -5.3, 0.2, 5.7, 10.7):
            conduits.box((x, y, 5.77), (0.066, 0.10, 0.062), plate_key)
    results = (supports.make(), conduits.make())
    for obj in results:
        obj["visual_only"] = True
    return results


def apply_architecture(club, plan):
    """Finish the authored architecture without changing its movement contract."""
    floor, floor_images = mapped_material(FLOOR_KEY, (0.107, 0.118, 0.144), floor_maps, 1024)
    concrete, concrete_images = mapped_material(CAST_KEY, (0.191, 0.176, 0.165), cast_maps, 1024)
    steel, steel_images = mapped_material(STEEL_KEY, (0.041, 0.048, 0.059), steel_maps, 512, 0.28)
    nosing = plain_material(NOSING_KEY, (0.135, 0.147, 0.166), 0.29, 0.72)
    joint = plain_material("Concrete control joint sealant", (0.051, 0.056, 0.065), 0.51)
    plate = plain_material("Dark zinc fasteners and plates", (0.087, 0.099, 0.115), 0.43, 0.62)
    materials = (floor, concrete, steel, nosing, joint, plate)
    for material in materials:
        club.materials[material.name] = material
    tile_sizes = {
        floor.name: FLOOR_TILE_METERS,
        concrete.name: CAST_TILE_METERS,
        steel.name: STEEL_TILE_METERS,
    }
    updated = finish_existing_architecture(club, materials[:4], tile_sizes)
    added = [
        finish_floor_joints(club, plan, joint.name),
        *finish_stairs(club, plan, nosing.name, joint.name),
        *finish_overhead(club, steel.name, plate.name),
    ]
    for obj in added:
        project_uv(obj, tile_sizes)
    images = (*floor_images, *concrete_images, *steel_images)
    return {
        "materials": [material.name for material in materials],
        "images": [
            {"name": image.name, "pixels": list(image.size), "bytes": image.packed_file.size}
            for image in images
        ],
        "updated_meshes": updated,
        "visual_meshes": [obj.name for obj in added],
    }
