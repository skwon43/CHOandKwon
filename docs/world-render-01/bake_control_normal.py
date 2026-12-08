"""Bake a repeatable anodized-equipment normal tile from physical mesh relief."""

from argparse import ArgumentParser
from array import array
from hashlib import sha256
import json
from math import cos, exp, sin, tau
from pathlib import Path
import struct
import sys

import bpy

HERE = Path(__file__).resolve().parent
OUTPUT = HERE.parents[1] / ".data/world-render-01/normal/control-normal.png"


def wrapped_distance(value, center):
    return (value - center + .5) % 1 - .5


def surface_height(u, v):
    warp = .11 * sin(tau * (2 * u + v)) + .07 * cos(tau * (3 * u - 2 * v))
    brush = (.00019 * sin(tau * (61 * v + warp)) +
             .00011 * sin(tau * (43 * v - .8 * warp)) +
             .00007 * cos(tau * (83 * v + u + warp)))
    channels = 0
    for center_u, center_v, skew, width in ((.29, .24, .02, .113), (.71, .62, .034, .082)):
        span = wrapped_distance(u, center_u)
        center = center_v + skew * sin(tau * span)
        distance = wrapped_distance(v, center)
        ends = exp(-(span / width) ** 8)
        trench = exp(-(distance / .0042) ** 2)
        lip = exp(-((abs(distance) - .0072) / .0037) ** 2)
        channels += ends * (.00020 * lip - .00054 * trench)
    return .0014 + brush * (.79 + .21 * cos(tau * u)) + channels


def mesh_object(name, points, faces, group):
    mesh = bpy.data.meshes.new(name)
    mesh.from_pydata(points, [], faces)
    mesh.update()
    obj = bpy.data.objects.new(name, mesh)
    group.objects.link(obj)
    return obj


def build_high(group):
    subdivisions = 320
    pitch = subdivisions + 1
    # A small guard band keeps the edge texels covered by the selected source.
    positions = [-.508 + 1.016 * i / subdivisions for i in range(pitch)]
    points = [(x, y, surface_height(x + .5, y + .5)) for y in positions for x in positions]
    faces = [(j * pitch + i, j * pitch + i + 1, (j + 1) * pitch + i + 1, (j + 1) * pitch + i)
             for j in range(subdivisions) for i in range(subdivisions)]
    result = mesh_object("HIGH · machined control relief", points, faces, group)
    for polygon in result.data.polygons:
        polygon.use_smooth = True
    return result


def build_low(group, image):
    points = [(-.5, -.5, 0), (.5, -.5, 0), (.5, .5, 0), (-.5, .5, 0)]
    plane = mesh_object("LOW · control-surface tile", points, [(0, 1, 2, 3)], group)
    atlas_uv = plane.data.uv_layers.new(name="UVMap")
    for slot, uv in zip(atlas_uv.uv, ((0, 0), (1, 0), (1, 1), (0, 1)), strict=True):
        slot.vector = uv
    material = bpy.data.materials.new("WR01 | Control relief bake target")
    material.use_nodes = True
    image_node = material.node_tree.nodes.new("ShaderNodeTexImage")
    image_node.image = image
    material.node_tree.nodes.active = image_node
    plane.data.materials.append(material)
    return plane


def quantify(image, output):
    # Inspect the delivered PNG, independently of how its in-memory bake was encoded.
    bitmap = bpy.data.images.load(str(output), check_existing=False)
    bitmap.colorspace_settings.name = "Non-Color"
    if tuple(bitmap.size) != tuple(image.size):
        raise ValueError("The exported normal tile dimensions are incorrect")
    values = array("f", [0]) * len(bitmap.pixels)
    bitmap.pixels.foreach_get(values)
    channels = [values[axis::4] for axis in range(3)]
    total = len(channels[0])
    covered = sum(blue > .89 for blue in channels[2])
    nonflat = sum(abs(red - .5) > .009 or abs(green - .5) > .009
                  for red, green in zip(channels[0], channels[1], strict=True))
    if covered != total or nonflat < total * .30:
        raise ValueError(f"Invalid normal bake coverage or relief: {covered}/{total}, {nonflat} nonflat")
    rms_error = (sum(
        (sum((2 * value - 1) ** 2 for value in normal) ** .5 - 1) ** 2
        for normal in zip(*channels, strict=True)
    ) / total) ** .5
    if rms_error > .016:
        raise ValueError(f"The baked tangent normals have incorrect length: {rms_error}")
    png = output.read_bytes()
    depth, color_type = struct.unpack_from(">BB", png, 24)
    return {
        "width": image.size[0], "height": image.size[1], "coveredPixels": covered, "nonflatPixels": nonflat,
        "encodedChannelRanges": [[round(min(channel), 6), round(max(channel), 6)] for channel in channels],
        "normalLengthRmsError": rms_error, "pngBitDepth": depth, "pngColorType": color_type,
        "bytes": len(png), "sha256": sha256(png).hexdigest(),
    }


def run(args):
    bpy.ops.wm.read_factory_settings(use_empty=True)
    scene = bpy.context.scene
    scene.render.engine = "CYCLES"
    scene.cycles.device = "CPU"
    scene.cycles.samples = 1
    scene.render.threads_mode = "FIXED"
    scene.render.threads = args.threads
    image = bpy.data.images.new("WR01 · Control normal tangent +Y", width=args.size,
                                height=args.size, alpha=True, float_buffer=False)
    image.colorspace_settings.name = "Non-Color"
    group = scene.collection
    high = build_high(group)
    low = build_low(group, image)
    high.select_set(True)
    low.select_set(True)
    bpy.context.view_layer.objects.active = low
    bpy.context.view_layer.update()
    settings = {
        "type": "NORMAL", "normal_space": "TANGENT",
        "normal_r": "POS_X", "normal_g": "POS_Y", "normal_b": "POS_Z",
        "use_selected_to_active": True, "use_cage": False,
        "cage_extrusion": .012, "max_ray_distance": .024,
        "margin": 2, "use_clear": True,
    }
    if bpy.ops.object.bake(**settings) != {"FINISHED"}:
        raise RuntimeError("Cycles failed to bake the selected high-poly relief onto the low plane")
    args.output.parent.mkdir(parents=True, exist_ok=True)
    image.file_format = "PNG"
    image.filepath_raw = str(args.output.resolve())
    image.save()
    report = {
        "engine": "Blender Cycles", "normalEncoding": "Tangent RGB +X/+Y/+Z, Non-Color",
        "selectedToActive": True, "highVertices": len(high.data.vertices),
        "highQuads": len(high.data.polygons), "lowQuads": len(low.data.polygons),
        "cageExtrusionMetres": settings["cage_extrusion"],
        "maxRayDistanceMetres": settings["max_ray_distance"],
        **quantify(image, args.output),
    }
    args.output.with_suffix(".json").write_text(json.dumps(report, indent=2) + "\n", encoding="utf-8")
    print("WORLD_RENDER_CONTROL_NORMAL", json.dumps(report), flush=True)


if __name__ == "__main__":
    parser = ArgumentParser(description=__doc__)
    parser.add_argument("--output", type=Path, default=OUTPUT)
    parser.add_argument("--size", type=int, choices=(256, 512), default=256)
    parser.add_argument("--threads", type=int, default=2)
    run(parser.parse_args(sys.argv[sys.argv.index("--") + 1:]))
