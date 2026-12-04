"""Original LED artwork and a metered stage/passage lighting rig."""

from math import radians

import bpy
import numpy as np


PURPLE = (0.42, 0.095, 1.0)
TEAL = (0.037, 0.75, 0.98)
AMBER = (1.0, 0.49, 0.20)


def packed_image(name, rgb, alpha=None):
    height, width, _ = rgb.shape
    image = bpy.data.images.new(name, width=width, height=height, alpha=alpha is not None)
    rgba = np.empty((height, width, 4), dtype=np.float32)
    rgba[:, :, :3] = np.clip(rgb, 0.0, 1.0)
    rgba[:, :, 3] = 1.0 if alpha is None else np.clip(alpha, 0.0, 1.0)
    image.pixels.foreach_set(rgba.ravel())
    image.pack()
    image.update()
    return image


def coherent_noise(u, v, rng, cols, rows):
    grid = rng.random((rows + 1, cols + 1), dtype=np.float32)
    x = np.clip(u, 0, 0.999999) * cols
    y = np.clip(v, 0, 0.999999) * rows
    ix = x.astype(np.int32)
    iy = y.astype(np.int32)
    a = x - ix
    b = y - iy
    a = a * a * (3 - 2 * a)
    b = b * b * (3 - 2 * b)
    upper = grid[iy, ix] * (1 - a) + grid[iy, ix + 1] * a
    lower = grid[iy + 1, ix] * (1 - a) + grid[iy + 1, ix + 1] * a
    return upper * (1 - b) + lower * b


def led_art():
    """Procedural wide-format light ribbons with a fine LED matrix."""
    width, height = 1536, 448
    u, v = np.meshgrid(np.linspace(0, 1, width, dtype=np.float32),
                       np.linspace(0, 1, height, dtype=np.float32))
    rng = np.random.default_rng(219904)
    warp = coherent_noise(u, v, rng, 9, 4) - 0.5
    curl = coherent_noise(u, v, rng, 17, 8) - 0.5
    grain = coherent_noise(u, v, rng, 92, 39)
    drift = 0.09 * warp + 0.025 * curl
    rgb = np.zeros((height, width, 3), dtype=np.float32)
    rgb[:, :, :] = (0.021, 0.023, 0.082)
    halo = 0.25 + 0.75 * coherent_noise(u, v, rng, 6, 4)
    rgb += (halo * np.sin(np.pi * np.clip(v, 0, 1)) ** 0.65)[:, :, None] * (0.022, 0.050, 0.107)
    fields = (
        (0.31, 0.24, 0.8, 0.32, (0.54, 0.25, 0.98)),
        (0.52, 0.20, 2.4, 0.58, (0.105, 0.74, 0.91)),
        (0.66, 0.18, 5.2, 0.72, (0.18, 0.57, 0.96)),
        (0.58, 0.28, 3.4, 0.17, (0.52, 0.29, 0.95)),
    )
    for index, (band, amplitude, phase, center, tint) in enumerate(fields):
        track = (band + amplitude * np.sin(5.7 * u + phase)
                 + 0.084 * np.sin(13.7 * u + 1.2 * phase)
                 + 0.021 * np.sin(34.0 * u - phase))
        distance = np.abs(v + (1.1 + index * 0.30) * drift - track)
        spread = np.exp(-2.8 * (u - center) ** 2) * (0.43 + 0.57 * halo)
        fine = (0.6 + 0.4 * grain) * np.exp(-distance * 54.0)
        filament = np.exp(-np.abs(distance - (0.021 + 0.028 * warp)) * 72.0)
        spread *= 0.48 + 0.52 * np.maximum(np.sin(np.pi * u), 0) ** 0.65
        energy = spread * (0.58 * fine + 0.22 * filament + 0.41 * np.exp(-distance * 11.0))
        wisps = np.cos(distance * 151.0 - 10.0 * curl + phase) ** 6
        rgb += (energy * (0.81 + 0.19 * wisps))[:, :, None] * tint
    dot_matrix = 0.955 + 0.045 * np.cos(u * width * np.pi * 0.50) * np.cos(v * height * np.pi * 0.50)
    vignette = 0.68 + 0.32 * np.maximum(np.sin(np.pi * v), 0) ** 0.33
    rgb *= (dot_matrix * vignette)[:, :, None]
    return packed_image("ART LED · Liminal currents", rgb)


def led_material():
    material = bpy.data.materials.new("ART | Liminal currents LED")
    material.diffuse_color = (0.094, 0.24, 0.56, 1)
    material.use_nodes = True
    nodes = material.node_tree.nodes
    shader = next(node for node in nodes if node.type == "BSDF_PRINCIPLED")
    shader.inputs["Base Color"].default_value = (0.006, 0.009, 0.026, 1)
    shader.inputs["Roughness"].default_value = 0.30
    shader.inputs["Emission Strength"].default_value = 1.85
    image = nodes.new("ShaderNodeTexImage")
    image.image = led_art()
    image.interpolation = "Linear"
    image.extension = "EXTEND"
    image.location = (-340, 80)
    material.node_tree.links.new(image.outputs["Color"], shader.inputs["Emission Color"])
    return material


def pbr(name, color, roughness, metallic=0, emission=0):
    material = bpy.data.materials.new(name)
    material.diffuse_color = (*color, 1)
    material.use_nodes = True
    shader = next(node for node in material.node_tree.nodes if node.type == "BSDF_PRINCIPLED")
    shader.inputs["Base Color"].default_value = (*color, 1)
    shader.inputs["Roughness"].default_value = roughness
    shader.inputs["Metallic"].default_value = metallic
    shader.inputs["Emission Color"].default_value = (*color, 1)
    shader.inputs["Emission Strength"].default_value = emission
    return material


def point(club, name, position, color, energy, distance=0, radius=0.17):
    data = bpy.data.lights.new(name, "POINT")
    object = bpy.data.objects.new(name, data)
    club.collections["Lighting"].objects.link(object)
    object.location = position
    data.color = color
    data.energy = energy
    data.shadow_soft_size = radius
    if distance > 0:
        data.use_custom_distance = True
        data.cutoff_distance = distance
    return object


def spot(club, name, position, target, color, energy, angle, length, opacity):
    data = bpy.data.lights.new(name, "SPOT")
    object = bpy.data.objects.new(name, data)
    club.collections["Lighting"].objects.link(object)
    object.location = position
    club.world_transform(object, target)
    data.color = color
    data.energy = energy
    data.shadow_soft_size = 0.11
    data.spot_size = radians(angle)
    data.spot_blend = 0.50
    data.use_custom_distance = True
    data.cutoff_distance = 22
    if length > 0:
        object["art_beam_length"] = length
        object["art_beam_opacity"] = opacity
    return object


def floor_wash_material():
    """A small, static approximation of colored bounce used by the web variant."""
    u, v = np.meshgrid(np.linspace(0, 1, 512, dtype=np.float32), np.linspace(0, 1, 512, dtype=np.float32))
    rng = np.random.default_rng(12107)
    x = 14.0 * (u - 0.5)
    y = 17.9 * v - 10.45
    rgb = np.zeros((512, 512, 3), dtype=np.float32)
    alpha = np.zeros_like(x)
    noise = coherent_noise(u, v, rng, 20, 54)
    streak = coherent_noise(u, v, rng, 38, 7)
    for px, py, sx, sy, gain, tint in (
        (-3.5, 4.3, 1.35, 2.9, 0.33, (0.49, 0.34, 0.90)),
        (0.95, 4.2, 1.55, 2.65, 0.32, (0.14, 0.66, 0.83)),
        (4.25, 3.5, 1.30, 2.3, 0.30, (0.47, 0.24, 0.90)),
        (-3.0, -1.9, 1.00, 2.1, 0.25, (0.19, 0.57, 0.77)),
        (2.9, -3.1, 1.04, 1.83, 0.22, (0.48, 0.28, 0.79)),
        (-5.6, -7.0, 0.44, 2.55, 0.18, (0.80, 0.50, 0.23)),
        (5.6, -7.0, 0.44, 2.55, 0.18, (0.80, 0.50, 0.23)),
    ):
        profile = np.exp(-0.85 * ((x - px) / sx) ** 2 - ((y - py) / sy) ** 2)
        strength = gain * profile * (0.32 + 0.68 * noise) * (0.66 + 0.34 * streak)
        alpha += strength
        rgb += strength[:, :, None] * tint
    edge = np.minimum(np.minimum(u, 1 - u) * 22, np.minimum(v, 1 - v) * 14).clip(0, 1)
    colors = rgb / np.maximum(0.01, alpha[:, :, None])
    image = packed_image("ART static floor color bounce", colors, alpha * edge)
    material = pbr("ART | Static floor color bounce", (0, 0, 0), 1.0, emission=0.57)
    material.surface_render_method = "BLENDED"
    shader = next(node for node in material.node_tree.nodes if node.type == "BSDF_PRINCIPLED")
    texture = material.node_tree.nodes.new("ShaderNodeTexImage")
    texture.image = image
    texture.extension = "CLIP"
    texture.location = (-340, 70)
    material.node_tree.links.new(texture.outputs["Color"], shader.inputs["Emission Color"])
    material.node_tree.links.new(texture.outputs["Alpha"], shader.inputs["Alpha"])
    return material


def floor_wash(club):
    mesh = bpy.data.meshes.new("ART floor color bounce UV")
    mesh.from_pydata([(-7, -10.45, 0.011), (7, -10.45, 0.011), (7, 7.45, 0.011), (-7, 7.45, 0.011)],
                     [], [(0, 1, 2, 3)])
    uv = mesh.uv_layers.new(name="Floor wash")
    for loop, coord in zip(uv.data, ((0, 0), (1, 0), (1, 1), (0, 1))):
        loop.uv = coord
    mesh.materials.append(floor_wash_material())
    object = bpy.data.objects.new("ART Floor Color Bounce", mesh)
    object["art_static_bounce"] = True
    object.hide_render = True
    club.collections["Architecture"].objects.link(object)


def practicals(club):
    club.materials["ART Practical"] = pbr("ART | Honey practical strip", (1.0, 0.56, 0.25), 0.35, emission=2.45)
    club.materials["ART Black Brass"] = pbr("ART | Aged bronze fixture", (0.105, 0.077, 0.045), 0.35, metallic=0.71)
    body = club.parts("Architecture", "ART Column and portal practical strips")
    for sign in (-1, 1):
        for y in (-9.2, -3.8, 1.6, 6.55):
            x = sign * 7.9
            body.box((x, y - 0.252, 0.89), (0.07, 0.025, 1.07), "ART Black Brass")
            body.box((x, y - 0.266, 0.89), (0.018, 0.010, 0.95), "ART Practical")
            point(club, f"ART Column wash {sign} {y}", (sign * 8.03, y - 0.64, 0.54), AMBER, 62, 4.4)
        for y in (-13.38, -15.95):
            x = 2.37 * sign
            body.box((x, y, 1.55), (0.038, 0.030, 2.66), "ART Practical")
        point(club, f"ART Entry wash {sign}", (2.03 * sign, -13.55, 1.1), AMBER, 92, 6.2)
    body.make()
    point(club, "ART Lounge umbrella", (-9.7, -13.05, 3.05), AMBER, 130, 9)
    point(club, "ART Bar umbrella", (10.0, -12.65, 3.18), AMBER, 160, 9)


def volume(club):
    haze = pbr("ART | Thin atmosphere", (0, 0, 0), 1)
    nodes = haze.node_tree.nodes
    output = next(node for node in nodes if node.type == "OUTPUT_MATERIAL")
    shader = next(node for node in nodes if node.type == "BSDF_PRINCIPLED")
    nodes.remove(shader)
    fog = nodes.new("ShaderNodeVolumeScatter")
    fog.inputs["Color"].default_value = (0.59, 0.67, 0.86, 1)
    fog.inputs["Density"].default_value = 0.018
    fog.inputs["Anisotropy"].default_value = 0.41
    haze.node_tree.links.new(fog.outputs[0], output.inputs["Volume"])
    club.materials["ART Thin atmosphere"] = haze
    box = club.box("Lighting", "ART Blender atmosphere", (0, 2.1, 2.82), (14.3, 22.5, 5.63), "ART Thin atmosphere")
    box["art_blender_only"] = True
    box.hide_set(True)


def apply_lighting(club):
    for object in list(club.collections["Lighting"].objects):
        bpy.data.objects.remove(object, do_unlink=True)
    practicals(club)
    show = (
        ("UV 01", (-4.8, 5.02, 4.46), (-2.2, 1.35, 0.05), PURPLE, 420, 23, 5.55, 0.145),
        ("Aqua 02", (-2.4, 5.02, 4.46), (0.15, 5.8, 0.04), TEAL, 335, 22, 5.15, 0.133),
        ("UV 03", (4.8, 5.02, 4.46), (3.18, 2.25, 0.04), PURPLE, 395, 25, 5.35, 0.145),
        ("Aqua 04", (2.4, 10.19, 4.46), (1.32, 6.60, 0.69), TEAL, 360, 25, 5.13, 0.135),
        ("UV 05", (-4.8, 10.19, 4.46), (-3.55, 8.8, 0.75), PURPLE, 390, 26, 4.20, 0.125),
        ("Aqua 06", (4.8, -1.3, 4.74), (-0.17, -2.60, 0.04), TEAL, 300, 20, 6.1, 0.109),
        ("UV 07", (-4.8, -1.3, 4.74), (-3.7, -4.65, 0.04), PURPLE, 290, 22, 5.75, 0.099),
    )
    for label, position, target, color, energy, angle, length, opacity in show:
        spot(club, f"ART Show {label}", position, target, color, energy, angle, length, opacity)
    point(club, "ART LED cyan spill", (2.75, 11.38, 2.55), (0.11, 0.69, 0.92), 280, 14, 0.45)
    point(club, "ART LED violet spill", (-2.62, 11.34, 2.64), (0.53, 0.22, 1), 240, 14, 0.47)
    club.area("ART Blender audience fill", (0.0, -3.8, 5.30), (0.0, 3.5, 0.15), (0.48, 0.57, 0.83), 660, 10)
    club.area("ART Blender front stage fill", (0.0, 5.65, 4.95), (0.0, 10.1, 1.1), (0.62, 0.68, 1), 530, 6)
    for side in (-1, 1):
        club.area(f"ART Blender side bounce {side:+}", (side * 10.40, -2.3, 4.9),
                  (side * 10.3, -1.5, 0.5), (1.0, 0.61, 0.30), 360, 6)
    floor_wash(club)
    volume(club)


def configure_beauty(club, width, samples):
    scene = club.scene
    scene.render.engine = "CYCLES"
    scene.cycles.device = "CPU"
    scene.cycles.samples = samples
    scene.cycles.use_denoising = True
    scene.cycles.adaptive_threshold = 0.032
    scene.cycles.max_bounces = 5
    scene.cycles.volume_bounces = 0
    scene.render.threads_mode = "FIXED"
    scene.render.threads = 8
    scene.render.resolution_x = width
    scene.render.resolution_y = round(width * 9 / 16)
    scene.render.resolution_percentage = 100
    scene.render.image_settings.file_format = "PNG"
    scene.render.image_settings.color_mode = "RGB"
    scene.view_settings.view_transform = "AgX"
    scene.view_settings.look = "AgX - Medium High Contrast"
    scene.view_settings.exposure = 0.1
    scene.world.use_nodes = True
    scene.world.node_tree.nodes.get("Background").inputs["Color"].default_value = (0.53, 0.62, 0.86, 1)
    scene.world.node_tree.nodes.get("Background").inputs["Strength"].default_value = 0.085
    graph = bpy.data.node_groups.new("ART Soft optical glow", "CompositorNodeTree")
    graph.interface.new_socket(name="Image", in_out="OUTPUT", socket_type="NodeSocketColor")
    source = graph.nodes.new("CompositorNodeRLayers")
    glare = graph.nodes.new("CompositorNodeGlare")
    target = graph.nodes.new("NodeGroupOutput")
    glare.inputs["Type"].default_value = "Fog Glow"
    glare.inputs["Quality"].default_value = "High"
    glare.inputs["Threshold"].default_value = 1.45
    glare.inputs["Strength"].default_value = 0.29
    glare.inputs["Size"].default_value = 0.30
    source.location = (-300, 0)
    target.location = (270, 0)
    graph.links.new(source.outputs["Image"], glare.inputs["Image"])
    graph.links.new(glare.outputs["Image"], target.inputs["Image"])
    scene.compositing_node_group = graph
