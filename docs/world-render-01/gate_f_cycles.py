"""Render matching Gate F camera and cue states in Blender Cycles."""

from argparse import ArgumentParser
from math import cos, pi, sin
from pathlib import Path
import sys

import bpy
from mathutils import Vector
from mathutils.bvhtree import BVHTree
import numpy as np

HERE = Path(__file__).resolve().parent
sys.dont_write_bytecode = True
sys.path.insert(0, str(HERE))

from gate_f_bake import practicals_for_gate_f
from render_offline import (ART, CANONICAL_CAMERAS, Glb, blender, collection, configure_render,
                            create_camera, digest, read, render_png, set_up_import, write_json)

PHASE = 3.2
ENVIRONMENT = .8
PRESETS = {"STANDBY": (.22, .32, 2.15, .44), "LIVE": (.85, .78, 4.35, .87)}
# Three.js stage control order, aim coordinates, and palette from world-stage-lighting.ts.
ORDER = (1, 2, 3, 4, 8, 9, 5, 6, 7, 10, 11)
AIMS = ((.34, .011, -2.51), (-4.03, .011, -1.1), (1.23, .011, -2.35),
        (-1.35, .761, -7.99), (.15, .761, -9.06), (1.9, .011, 4.45), (-1.66, .011, 3.8))
FLOOR = {8: (-3.65, (-1.03, 4.28, -10.82), False), 9: (3.65, (1.03, 4.28, -10.82), True),
         10: (-4.58, (-3.38, 4.45, -10.91), True), 11: (4.58, (3.38, 4.45, -10.91), False)}


def srgb(hex_value):
    parts = np.frombuffer(bytes.fromhex(hex_value), dtype=np.uint8) / 255
    return np.where(parts <= .04045, parts / 12.92, ((parts + .055) / 1.055) ** 2.4)


def smooth(low, high, value):
    t = np.clip((value - low) / (high - low), 0, 1)
    return t * t * (3 - 2 * t)


def fract(value):
    return value - np.floor(value)


def hash21(x, y):
    a, b = fract(x * .1031), fract(y * .1031)
    offset = a * (b + 33.33) + b * (a + 33.33) + a * (a + 33.33)
    return fract((a + b + 2 * offset) * (a + offset))


def noise(x, y):
    i, j = np.floor(x), np.floor(y)
    u, v = smooth(0, 1, fract(x)), smooth(0, 1, fract(y))
    low = (1-u) * hash21(i, j) + u * hash21(i+1, j)
    high = (1-u) * hash21(i, j+1) + u * hash21(i+1, j+1)
    return (1-v) * low + v * high


def led_pixels(width, height, level, side=0):
    # Blender image rows start at the bottom; glTF vertex UVs use top-origin v.
    u, v = np.meshgrid((np.arange(width)+.5)/width, 1-(np.arange(height)+.5)/height)
    violet, teal = srgb("a06aff"), srgb("24d9ff")
    if side:
        width_mask = 1 - smooth(.19, .5, abs(u-.5))
        ends = smooth(0, .023, v) * (1-smooth(.977, 1, v))
        mix = .06 + .38 * (.5 + .5 * np.sin(v*4.6 + side*.76 - PHASE*.32))
        tube = violet + (teal - violet) * mix[..., None]
        core = tube + (np.array((.78, .81, 1)) - tube) * (.43 * width_mask[..., None])
        return tube * .05 + core * (width_mask * ends * (.39 + level*.86))[..., None]
    x, y = (u-.5)*3.5, v-.5
    drift = PHASE * .28
    wavering = np.sin(x*2.12 + drift)
    first = .23*wavering + .11*np.sin(x*4.10 - drift*.76)
    second = -.27*np.sin(x*1.63 - .9 - drift*.55) + .09*np.cos(x*5.10 + drift*.58)
    fold = np.sin(x*9.5 - drift*.56 + y*6)
    channel = y + (noise(x*5.3 - drift*.61, y*12 + drift*.24)-.5)*.089
    web = np.abs(np.stack((channel-first, channel-first-.068*fold, channel-second+.038*fold), axis=-1))
    veil = 1-smooth(.01, np.array((.14, .13, .17)), web)
    wire = 1-smooth(.0018, np.array((.013, .010, .015)), web)
    a, b, c = np.moveaxis(veil, -1, 0)
    d, e, f = np.moveaxis(wire, -1, 0)
    color = violet*(a*.22+b*.15+d*.99+e*.76)[..., None] + teal*(c*.29+f*1.31)[..., None]
    color += np.array((.55, .71, .93))*(d*f + .22*e*f)[..., None]
    filaments = (1-smooth(.001, .007, abs(web[:, :, 0]-.037*np.sin(x*14.8-2.1*drift))))*(.4+.6*abs(wavering))
    dust_x, dust_y = x*43-.56*drift, y*67+.12*drift
    dust = (hash21(np.floor(dust_x), np.floor(dust_y)) >= .947) * (1-smooth(.05, .31, np.hypot(fract(dust_x)-.5, fract(dust_y)-.5)))
    color += (teal*.52+violet*.48)*(.38*filaments+.28*dust)[..., None]
    frame = (1-smooth(.90, 1, abs(u-.5)*2))*(1-smooth(.93, 1, abs(v-.5)*2))
    return np.array((.003, .008, .022)) + color*(level*frame)[..., None]


def texture(name, rgb):
    height, width, _ = rgb.shape
    image = bpy.data.images.new(name, width, height, alpha=True, float_buffer=True)
    image.colorspace_settings.name = "Non-Color"
    packed = np.ones((height, width, 4), np.float32)
    packed[:, :, :3] = rgb
    image.pixels.foreach_set(packed.ravel())
    image.update()
    return image


def emission_material(name, color=(1, 1, 1), image=None):
    material = bpy.data.materials.new(name)
    material.use_nodes = True
    nodes = material.node_tree.nodes
    source = nodes.new("ShaderNodeEmission")
    source.inputs["Color"].default_value = (*color, 1)
    if image:
        pixels = nodes.new("ShaderNodeTexImage")
        pixels.image = image
        material.node_tree.links.new(pixels.outputs["Color"], source.inputs["Color"])
    material.node_tree.links.new(source.outputs[0], next(node for node in nodes if node.type == "OUTPUT_MATERIAL").inputs["Surface"])
    return material


def stage_surfaces(scene):
    vertices, triangles = [], []
    for obj in scene.objects:
        if obj.type != "MESH" or not obj.name.startswith(("Walk_", "Solid_", "Ceiling_")):
            continue
        points = len(vertices)
        obj.data.calc_loop_triangles()
        vertices.extend(obj.matrix_world @ vertex.co for vertex in obj.data.vertices)
        triangles.extend(tuple(points + index for index in tri.vertices) for tri in obj.data.loop_triangles)
    return BVHTree.FromPolygons(vertices, triangles, all_triangles=True)


def stage_beam(group, origin, axis, length, radius, color, strength, index):
    name = f"Gate F | Shaft {index:02}"
    vertices = []
    segments = 16
    for z, r in ((0, .066), (length, radius)):
        for i in range(segments):
            angle = 2*pi*i/segments
            vertices.append((r*cos(angle), r*sin(angle), z))
    faces = [tuple(reversed(range(segments))), tuple(range(segments, segments*2))]
    faces.extend((i, (i+1)%segments, (i+1)%segments+segments, i+segments) for i in range(segments))
    mesh = bpy.data.meshes.new(name)
    mesh.from_pydata(vertices, [], faces)
    beam = bpy.data.objects.new(name, mesh)
    group.objects.link(beam)
    beam.location = origin
    beam.rotation_euler = axis.to_track_quat("Z", "Y").to_euler()
    material = bpy.data.materials.new(name)
    material.use_nodes = True
    nodes = material.node_tree.nodes
    output = next(node for node in nodes if node.type == "OUTPUT_MATERIAL")
    links = material.node_tree.links
    for link in tuple(output.inputs["Surface"].links):
        links.remove(link)
    volume = nodes.new("ShaderNodeVolumePrincipled")
    volume.inputs["Color"].default_value = (*color, 1)
    volume.inputs["Density"].default_value = .018
    volume.inputs["Anisotropy"].default_value = .18
    volume.inputs["Emission Color"].default_value = (*color, 1)
    generated = nodes.new("ShaderNodeTexCoord")
    local = nodes.new("ShaderNodeSeparateXYZ")
    ramp = nodes.new("ShaderNodeValToRGB")
    ramp.color_ramp.interpolation = "EASE"
    for position, gain in ((.075, .78), (.30, .55), (.76, .31)):
        entry = ramp.color_ramp.elements.new(position)
        entry.color = (gain*strength,)*3 + (1,)
    ramp.color_ramp.elements[0].color = (.50*strength,)*3 + (1,)
    ramp.color_ramp.elements[-1].color = (0, 0, 0, 1)
    links.new(generated.outputs["Generated"], local.inputs[0])
    links.new(local.outputs["Z"], ramp.inputs[0])
    links.new(ramp.outputs[0], volume.inputs["Emission Strength"])
    links.new(volume.outputs[0], output.inputs["Volume"])
    mesh.materials.append(material)


def stage_lens(group, origin, axis, color, gain, index):
    name = f"Gate F | Lens {index:02}"
    vertices = [(.086*cos(2*pi*i/16), .086*sin(2*pi*i/16), 0) for i in range(16)]
    mesh = bpy.data.meshes.new(name)
    mesh.from_pydata(vertices, [], [tuple(range(16))])
    lens = bpy.data.objects.new(name, mesh)
    group.objects.link(lens)
    lens.location = origin + axis*.002
    lens.rotation_euler = axis.to_track_quat("Z", "Y").to_euler()
    lens.visible_diffuse = False
    lens.visible_shadow = False
    mesh.materials.append(emission_material(name, color + (1-color)*(.48+gain*.17)))


def place_stage(preset, surfaces, authored_lights, panels):
    movement, power, haze, display = PRESETS[preset]
    group = collection(f"MATCHED_STAGE_{preset}")
    for panel, side in panels:
        size = (64, 256) if side else (768, 256)
        name = f"Gate F | {preset} LED {side}"
        panel.data.materials[0] = emission_material(name, image=texture(name, led_pixels(*size, display, side)))
    metadata = []
    for index in ORDER:
        physical = index < 8
        if physical:
            light, original_power = authored_lights[index]
            origin = light.matrix_world.translation.copy()
            target, opacity, violet = list(AIMS[index-1]), light.get("art_beam_opacity", .11), index%2 == 1
        else:
            x, to, violet = FLOOR[index]
            target, opacity = list(to), .104
            origin = blender((x, 1.075, -8.04))
        phase = PHASE*(.31 + (index%3)*.043) + index*1.51
        target[0] += sin(phase)*(1.26 if physical else .84)*movement
        target[2] += cos(phase*.83+index)*(1.04 if physical else .62)*movement
        aim = blender(target)
        vector = aim-origin
        length = vector.length
        axis = vector.normalized()
        ray_far = length + (.86/max(-axis.z, .25) if physical else .03)
        hit, _, _, distance = surfaces.ray_cast(origin + axis*.055, axis, ray_far-.055)
        if hit is not None:
            length = max(.055, distance + .055 - .018)
        start, finish = ("aa4aef", "bd74ff") if violet else ("1ccfe8", "21a6ec")
        tint = .5 + .5*sin(PHASE*.21 + index*.74)
        color = srgb(start)*(1-tint) + srgb(finish)*tint
        gain = power*(.94 + .06*sin(phase*.7))
        shaft_opacity = min(.48, opacity*haze*.74)
        stage_beam(group, origin, axis, length, .066 + length*(.098 if physical else .086), color, shaft_opacity*1.85, index)
        stage_lens(group, origin, axis, color, gain, index)
        if index in ORDER[:2]:
            light.hide_render = False
            light.rotation_mode = "XYZ"
            light.rotation_euler = axis.to_track_quat("-Z", "Y").to_euler()
            light.data.spot_size = min(2*.145, light.data.spot_size)
            light.data.color = color
            light.data.energy = original_power*gain*(.28 if violet else .31)
        metadata.append({"fixture": index, "lengthMetres": length, "aimGltfMetres": target, "nominalWebOpacity": shaft_opacity})
    return group, metadata


def import_avatar(scene):
    initial = set(scene.objects)
    bpy.ops.import_scene.gltf(filepath=str(ART.parent/"b03.glb"))
    imported = [obj for obj in scene.objects if obj not in initial]
    rig = next(obj for obj in imported if obj.type == "ARMATURE")
    rig.location = blender((0, 0, 14.75))
    rig.rotation_mode = "XYZ"
    rig.rotation_euler.z = pi
    rig.scale = (1.75/1.76142,)*3
    idle = next(action for action in bpy.data.actions if action.name.startswith("Idle"))
    animation = rig.animation_data_create()
    for track in tuple(animation.nla_tracks):
        animation.nla_tracks.remove(track)
    animation.action = idle
    animation.action_slot = idle.slots[0]
    scene.frame_set(round(PHASE*scene.render.fps) + 1)


def run(args):
    scene = set_up_import(args.model)
    configure_render(scene, args.threads)
    scene.cycles.samples = args.samples
    scene.cycles.volume_bounces = 0
    scene.cycles.volume_step_rate = 2
    scene.render.resolution_x, scene.render.resolution_y = args.width, args.width*9//16
    scene.view_settings.view_transform = "AgX"
    scene.world.use_nodes = True
    background = next(node for node in scene.world.node_tree.nodes if node.type == "BACKGROUND")
    background.inputs["Color"].default_value = (.29, .27, .36, 1)
    background.inputs["Strength"].default_value = .025*ENVIRONMENT
    practicals = practicals_for_gate_f(scene, Glb(args.model).model, read(args.plan))
    authored_lights, panels = {}, []
    for obj in scene.objects:
        identifier = obj.get("objectId", "")
        if obj.type == "LIGHT" and obj.data.type == "SPOT":
            obj.hide_render = True
            if identifier.startswith("stage.light.spot-"):
                authored_lights[int(identifier.rsplit("-", 1)[1])] = (obj, obj.data.energy)
        if identifier == "stage.led.wall" and obj.type == "MESH":
            panels.append((obj, 0))
        if obj.get("stage_led_bar") in {"L", "R"} and obj.type == "MESH":
            panels.append((obj, -1 if obj["stage_led_bar"] == "L" else 1))
        if obj.name.startswith("Marker_") or obj.get("art_blender_only") or obj.get("ar2_web_only"):
            obj.hide_render = True
    if len(authored_lights) != 7 or len(panels) != 3:
        raise RuntimeError(f"Expected all stage emitters and screens; received {len(authored_lights)} and {len(panels)}")
    surfaces = stage_surfaces(scene)
    import_avatar(scene)
    group = collection("MATCHED_VIEWS")
    definitions = {row["id"]: row for row in read(CANONICAL_CAMERAS)["cameras"]}
    cameras = {key: create_camera(record, group) for key, record in definitions.items()}
    views = args.views or list(definitions)
    index = args.output/"cycles-review.json"
    result = {"modelSha256": digest(args.model), "resolution": [args.width, args.width*9//16],
              "engine": "Cycles CPU", "viewTransform": "AgX", "samples": args.samples, "threads": args.threads,
              "phaseSeconds": PHASE, "pattern": "Energy Flow", "nominalWebEnvironmentScale": ENVIRONMENT,
              "avatarGltfSpawn": [0, 0, 14.75], "staticPracticalCount": len(practicals),
              "differences": ["Physical Cycles room lighting and AgX; browser uses baked irradiance and ACES filmic.",
                              "Energy Flow formula sampled offline without the browser's derivative-dependent scan mask.",
                              "Closed local Cycles volumes approximate real-time source-over shafts at the same aim/phase.",
                              "Physical specular response and source spots replace screen-space reflection and pool overlays."],
              "presets": {}}
    for preset in (args.presets or PRESETS):
        folder = args.output/preset.lower()
        folder.mkdir(parents=True, exist_ok=True)
        stage, fixtures = place_stage(preset, surfaces, authored_lights, panels)
        frames = {}
        result["presets"][preset] = {"frames": frames, "fixtures": fixtures}
        for key in views:
            path = folder/f"{key}.png"
            render_png(scene, cameras[key], path)
            frames[key] = {"file": path.relative_to(args.output).as_posix(), "camera": definitions[key], "sha256": digest(path)}
            write_json(index, result)
        stage.hide_render = True


if __name__ == "__main__":
    parser = ArgumentParser(description=__doc__)
    parser.add_argument("--model", type=Path, required=True)
    parser.add_argument("--output", type=Path, required=True)
    parser.add_argument("--plan", type=Path, default=ART/"club_plan.json")
    parser.add_argument("--width", type=int, default=768)
    parser.add_argument("--samples", type=int, default=4)
    parser.add_argument("--threads", type=int, default=2)
    parser.add_argument("--views", nargs="+", choices=[f"REF-{i:02}" for i in range(1, 9)])
    parser.add_argument("--presets", nargs="+", choices=PRESETS)
    options = parser.parse_args(sys.argv[sys.argv.index("--") + 1:])
    options.model = options.model.resolve(strict=True)
    options.output = options.output.resolve()
    options.output.mkdir(parents=True, exist_ok=True)
    run(options)
