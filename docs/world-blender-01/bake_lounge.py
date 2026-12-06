"""Add two scoped Cycles practicals to existing west-lounge lightmap texels."""

import argparse
import json
from pathlib import Path
import sys

import bpy
import numpy as np

sys.dont_write_bytecode = True
sys.path.insert(0, str(Path(__file__).resolve().parent))
from lighting import MODEL, PILOT_LIGHTS, ROOT, add_pilot_lights, encoded_to_linear
from bake_house import (
    Glb, UV_NAME, assemble_receivers, digest, filter_isolated_peaks, image_values,
    linear_to_srgb, transform_vertices, world_nodes,
)
from bake_polish_house import set_up_import

BASE = MODEL.parent / "art-03"
OUTPUT = ROOT / ".data/world-blender-01/gate-b"
RECEIVERS = {
    "Walk_WestDeck",
    "Walk_WestSeatingRibbon",
    "Solid_OuterWest",
}
# The pilot is the WestSofa3 / WestTable3 bay. Positions use Blender metres.
REGION = (-12.02, -2.03, -8.92, 2.37)
FEATHER_METRES = 0.43


def existing_receiver_uvs(model, scene):
    receiver, primitives, _ = assemble_receivers(
        model, scene, zone_for=lambda name: "west-lounge-pilot" if name in RECEIVERS else None,
    )
    atlas = receiver.data.uv_layers[UV_NAME].uv
    for primitive, start, triangles, _ in primitives:
        old_uv = model.read(primitive["attributes"]["TEXCOORD_1"])
        for offset, triangle in enumerate(triangles):
            for vertex, loop in zip(triangle, receiver.data.polygons[start + offset].loop_indices):
                u, v = old_uv[vertex]
                atlas[loop].vector = (u, 1.0 - v)
    return receiver


def points_in_triangle(uv, resolution):
    texel = uv * resolution - 0.5
    minimum = np.maximum(np.floor(texel.min(axis=0)).astype(int), 0)
    maximum = np.minimum(np.ceil(texel.max(axis=0)).astype(int), resolution - 1) + 1
    origin, first, second = texel
    first, second = first - origin, second - origin
    area = first[0] * second[1] - first[1] * second[0]
    if abs(area) < 1e-8 or np.any(maximum <= minimum):
        return None
    x, y = np.meshgrid(np.arange(minimum[0], maximum[0]), np.arange(minimum[1], maximum[1]))
    dx, dy = x - origin[0], y - origin[1]
    b = (dx * second[1] - dy * second[0]) / area
    c = (first[0] * dy - first[1] * dx) / area
    inside = (b > 1e-5) & (c > 1e-5) & ((b + c) < 1.0 - 1e-5)
    return y[inside], x[inside], b[inside], c[inside]


def project_pilot_mask(model, resolution, names):
    zone = np.zeros((resolution, resolution), np.float32)
    target = np.zeros_like(zone, dtype=bool)
    unchanged = np.zeros_like(target)
    occupancy = np.zeros_like(zone, dtype=np.uint16)
    receiver_counts = {}
    min_x, min_y, max_x, max_y = REGION
    touched = set()
    for _, node, pose in world_nodes(model.model):
        name = node["name"]
        if name not in names or "mesh" not in node:
            continue
        pilot = name in RECEIVERS
        if pilot:
            touched.add(name)
        count = 0
        for primitive in model.model["meshes"][node["mesh"]]["primitives"]:
            attrs = primitive["attributes"]
            uv = model.read(attrs["TEXCOORD_1"])
            uv[:, 1] = 1 - uv[:, 1]
            triangle_indices = (
                model.read(primitive["indices"]).ravel() if "indices" in primitive
                else np.arange(len(uv))
            ).reshape((-1, 3))
            positions = transform_vertices(model.read(attrs["POSITION"]), pose) if pilot else None
            for indices in triangle_indices:
                hit = points_in_triangle(uv[indices], resolution)
                if hit is None:
                    continue
                row, column, b, c = hit
                count += len(row)
                occupancy[row, column] += 1
                if not pilot:
                    unchanged[row, column] = True
                    continue
                target[row, column] = True
                first, second, third = positions[indices]
                world = first + b[:, None] * (second - first) + c[:, None] * (third - first)
                x, y = world[:, 0], world[:, 1]
                distance = np.minimum(np.minimum(x - min_x, max_x - x), np.minimum(y - min_y, max_y - y))
                gain = np.clip(distance / FEATHER_METRES, 0, 1)
                gain = gain * gain * (3 - 2 * gain)
                zone[row, column] = np.maximum(zone[row, column], gain)
        if pilot:
            receiver_counts[name] = count
    if touched != RECEIVERS:
        raise ValueError(f"Missing original west lightmap receivers: {RECEIVERS - touched}")
    # Reuse the old padding without tinting an adjacent chart or an unchanged texel.
    padding = np.pad(zone, 1)
    adjacent = np.maximum.reduce([
        padding[y:y + resolution, x:x + resolution]
        for y in range(3) for x in range(3) if (y, x) != (1, 1)
    ])
    safely_unoccupied = occupancy == 0
    padded = safely_unoccupied & (adjacent > 0)
    zone[padded] = adjacent[padded]
    zone[unchanged | (occupancy > 1)] = 0
    return zone, {
        "receiverTriangleTexelHits": receiver_counts,
        "targetAndUnaffectedReceiverTexelOverlap": int((target & unchanged).sum()),
        "targetCoveredTexelsWithMultipleTriangles": int((target & (occupancy > 1)).sum()),
        "oneTexelGutter": int(padded.sum()),
    }


def bake_pilot_direct(scene, receiver, lamps, resolution, samples, threads):
    for obj in scene.objects:
        if obj.type == "LIGHT":
            obj.hide_render = obj not in lamps
    scene.world.use_nodes = True
    trees = [scene.world.node_tree, *(material.node_tree for material in bpy.data.materials)]
    for tree in trees:
        if tree is None:
            continue
        for node in tree.nodes:
            if node.type not in {"BSDF_PRINCIPLED", "EMISSION", "BACKGROUND"}:
                continue
            socket = node.inputs["Emission Strength" if node.type == "BSDF_PRINCIPLED" else "Strength"]
            for link in list(socket.links):
                tree.links.remove(link)
            socket.default_value = 0
    scene.render.engine = "CYCLES"
    scene.cycles.device = "CPU"
    scene.cycles.samples = samples
    scene.cycles.seed = 22
    scene.cycles.use_denoising = True
    scene.cycles.caustics_reflective = False
    scene.cycles.caustics_refractive = False
    scene.render.threads_mode = "FIXED"
    scene.render.threads = threads
    scene.render.bake.use_pass_direct = True
    scene.render.bake.use_pass_indirect = False
    scene.render.bake.use_pass_color = False
    scene.render.bake.margin = 2
    scene.render.bake.margin_type = "EXTEND"
    image = bpy.data.images.new("Gate B pilot direct RGB", width=resolution, height=resolution,
                                alpha=True, float_buffer=True)
    image.colorspace_settings.name = "Non-Color"
    for material in receiver.data.materials:
        texture = material.node_tree.nodes.new("ShaderNodeTexImage")
        texture.image = image
        material.node_tree.nodes.active = texture
    if bpy.ops.object.bake(type="DIFFUSE", uv_layer=UV_NAME) != {"FINISHED"}:
        raise RuntimeError("Cycles did not finish the west pilot direct bake")
    return image_values(image)


def main(args):
    if args.samples < 4 or args.threads < 1:
        raise ValueError("Use at least four samples and positive threads")
    args.model = args.model.resolve()
    args.output_dir = args.output_dir.resolve()
    args.base_atlas = args.base_atlas.resolve()
    manifest = json.loads(args.base_manifest.read_bytes())
    scale = manifest["linearRadianceScale"]
    if scale <= 0:
        raise ValueError("Invalid original atlas radiance scale")
    model = Glb(args.model)
    args.output_dir.mkdir(parents=True, exist_ok=True)
    scene = set_up_import(args.model)
    base = bpy.data.images.load(str(args.base_atlas), check_existing=False)
    base.colorspace_settings.name = "Non-Color"
    width, height = base.size
    if width != height or list(base.size) != manifest["atlasSize"]:
        raise ValueError("Pilot reuse requires the existing square atlas resolution")
    mask, uv_facts = project_pilot_mask(model, width, set(manifest["receiverNodes"]))
    receivers = existing_receiver_uvs(model, scene)
    lamps = add_pilot_lights(scene)
    samples = bake_pilot_direct(scene, receivers, lamps, width, args.samples, args.threads)
    active = (mask > 0) & (samples[:, :, 3] > 0.90)
    delta = np.nan_to_num(samples[:, :, :3], nan=0.0, posinf=0.0, neginf=0.0).clip(0)
    filtered = filter_isolated_peaks(delta, active)
    delta *= mask[:, :, None]
    if not np.any(delta[active] > 1e-4):
        raise RuntimeError("The local Cycles sources did not reach a preserved atlas receiver")
    input_pixels = image_values(base)
    output_pixels = input_pixels.copy()
    radiance = encoded_to_linear(input_pixels[active, :3]) * scale + delta[active]
    output_pixels[active, :3] = linear_to_srgb(np.minimum(radiance / scale, 1.0))
    output_pixels[:, :, 3] = 1
    output = args.output_dir / "house-lightmap.png"
    atlas = bpy.data.images.new("Gate B west lounge atlas", width=width, height=height, alpha=False)
    atlas.colorspace_settings.name = "Non-Color"
    atlas.pixels.foreach_set(np.ascontiguousarray(output_pixels).ravel())
    atlas.file_format = "PNG"
    atlas.filepath_raw = str(output)
    atlas.save()
    encoded = bpy.data.images.load(str(output), check_existing=False)
    encoded.colorspace_settings.name = "Non-Color"
    changed = np.any(np.rint(image_values(encoded)[..., :3] * 255) !=
                     np.rint(input_pixels[..., :3] * 255), axis=2)
    external = int((changed & ~active).sum())
    if external or not changed.any():
        raise RuntimeError(f"Pilot output altered {external} outside pixels or had no visible delta")
    luma = delta[active] @ np.asarray((0.2126, 0.7152, 0.0722), dtype=np.float32)
    evidence = {
        "method": "Cycles direct-only diffuse overlay on exact original UV1 and radiance scale",
        "sourceAtlasSha256": digest(args.base_atlas),
        "pilotAtlasSha256": digest(output),
        "pilotModelSha256": digest(args.model),
        "atlasSize": [width, height],
        "samples": args.samples,
        "regionBlenderMetres": REGION,
        "featherMetres": FEATHER_METRES,
        "receivers": sorted(RECEIVERS),
        "sources": list(PILOT_LIGHTS),
        "retainedIndirect": "Original atlas, unchanged outside scoped additive overlay",
        "movingSpotlightContribution": False,
        "backgroundAndMeshEmissionDisabled": True,
        "runtimeDynamicPilotLights": False,
        "changedPixels": int(changed.sum()),
        "changedOutsidePilotPixels": external,
        "changedAtlasFraction": float(changed.mean()),
        "coveredPilotTexels": int(active.sum()),
        "deltaLinearLumaP95": float(np.percentile(luma, 95)),
        "deltaLinearLumaMax": float(luma.max()),
        "clippedDeltaChannelFraction": float((radiance > scale).mean()),
        "isolatedPeakPixelsFiltered": filtered,
        **uv_facts,
    }
    manifest.update({
        "sourceSha256": digest(args.model),
        "pilotOverlay": evidence,
    })
    for name, body in (("house-bake.json", manifest), ("pilot-bake.json", evidence)):
        (args.output_dir / name).write_text(json.dumps(body, indent=2) + "\n", encoding="utf-8")


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--model", type=Path, required=True)
    parser.add_argument("--base-atlas", type=Path, default=BASE / "house-lightmap.png")
    parser.add_argument("--base-manifest", type=Path, default=BASE / "house-bake.json")
    parser.add_argument("--output-dir", type=Path, default=OUTPUT)
    parser.add_argument("--samples", type=int, default=20)
    parser.add_argument("--threads", type=int, default=4)
    main(parser.parse_args(sys.argv[sys.argv.index("--") + 1:]))
