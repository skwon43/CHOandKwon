"""Bake scoped Cycles practicals and furniture contact shading for the west lounge."""

import argparse
import json
from pathlib import Path
import sys

import bpy
import numpy as np

sys.dont_write_bytecode = True
sys.path.insert(0, str(Path(__file__).resolve().parent))
from lighting import (
    MODEL, PILOT_LIGHTS, REFINED_PILOT_LIGHTS, ROOT, add_pilot_lights, encoded_to_linear,
)
from bake_house import (
    Glb, UV_NAME, add_uv_attributes, assemble_receivers, digest, filter_isolated_peaks, image_values,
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
FURNITURE = {"AR2 WestSofa3", "AR2 WestTable3"}
# The pilot is the WestSofa3 / WestTable3 bay. Positions use Blender metres.
REGION = (-12.02, -2.03, -8.92, 2.37)
FEATHER_METRES = 0.43
WALL_HEIGHT = (0.42, 2.86)


def existing_receiver_uvs(model, scene, names):
    receiver, primitives, _ = assemble_receivers(
        model, scene, zone_for=lambda name: "west-lounge-pilot" if name in names else None,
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


def project_pilot_mask(model, resolution, names, scoped_receivers):
    zone = np.zeros((resolution, resolution), np.float32)
    target = np.zeros_like(zone, dtype=bool)
    unchanged = np.zeros_like(target)
    occupancy = np.zeros_like(zone, dtype=np.uint16)
    owner = np.zeros_like(zone, dtype=np.uint8)
    scoped_ids = {name: i for i, name in enumerate(sorted(scoped_receivers), 1)}
    receiver_counts = {}
    min_x, min_y, max_x, max_y = REGION
    touched = set()
    for _, node, pose in world_nodes(model.model):
        name = node["name"]
        if name not in names or "mesh" not in node:
            continue
        pilot = name in scoped_receivers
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
                owner[row, column] = scoped_ids[name]
                if name in FURNITURE:
                    zone[row, column] = 1
                    continue
                first, second, third = positions[indices]
                world = first + b[:, None] * (second - first) + c[:, None] * (third - first)
                x, y, z = world.T
                longitudinal = np.minimum(y - min_y, max_y - y)
                if name == "Solid_OuterWest" and FURNITURE.issubset(scoped_receivers):
                    # The interior face lies on the edge of the floor mask.
                    wall_band = np.minimum(z - WALL_HEIGHT[0], WALL_HEIGHT[1] - z)
                    distance = np.where(x > -12.04, np.minimum(longitudinal, wall_band), 0)
                else:
                    distance = np.minimum(np.minimum(x - min_x, max_x - x), longitudinal)
                gain = np.clip(distance / FEATHER_METRES, 0, 1)
                gain = gain * gain * (3 - 2 * gain)
                zone[row, column] = np.maximum(zone[row, column], gain)
        if pilot:
            receiver_counts[name] = count
    if touched != scoped_receivers:
        raise ValueError(f"Missing west lightmap receivers: {scoped_receivers - touched}")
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
    return zone, occupancy, owner, scoped_ids, {
        "receiverTriangleTexelHits": receiver_counts,
        "targetAndUnaffectedReceiverTexelOverlap": int((target & unchanged).sum()),
        "targetCoveredTexelsWithMultipleTriangles": int((target & (occupancy > 1)).sum()),
        "oneTexelGutter": int(padded.sum()),
    }


def reserve_furniture_slot(occupancy, base):
    blocked = (occupancy > 0) | np.any(base[..., :3] > 0.5 / 255, axis=2)
    integral = np.pad(blocked.astype(np.int32), ((1, 0), (1, 0))).cumsum(0).cumsum(1)
    guard = 5
    for width, height in ((144, 248), (192, 144), (128, 224), (144, 144), (96, 160)):
        w, h = width + 2 * guard, height + 2 * guard
        occupied = integral[h:, w:] - integral[:-h, w:] - integral[h:, :-w] + integral[:-h, :-w]
        clear = np.argwhere(occupied == 0)
        if len(clear):
            y, x = (int(value) + guard for value in clear[0])
            return (x, y, width, height)
    raise ValueError("No padded unused region fits the two pilot furniture charts")


def graft_furniture_uvs(model, scene, resolution, slot):
    furniture_nodes = [node for node in model.model["nodes"] if node.get("name") in FURNITURE]
    if {node["name"] for node in furniture_nodes} != FURNITURE:
        raise ValueError("Both immutable pilot furniture node names are required")
    if any(
        "TEXCOORD_1" in primitive["attributes"]
        for node in furniture_nodes for primitive in model.model["meshes"][node["mesh"]]["primitives"]
    ):
        raise ValueError("Provide the unbaked furniture GLB to generate the pilot charts")
    obj, primitives, _ = assemble_receivers(
        model, scene, zone_for=lambda name: "west-lounge-furniture" if name in FURNITURE else None,
    )
    x, y, width, height = slot
    for loop in obj.data.uv_layers[UV_NAME].uv:
        u, v = loop.vector
        loop.vector = ((x + u * width) / resolution, (y + v * height) / resolution)
    duplicates = add_uv_attributes(model, obj, primitives)
    bpy.data.objects.remove(obj, do_unlink=True)
    for node in furniture_nodes:
        node.setdefault("extras", {})["wb1_refined_lightmap"] = True
    return len(primitives), duplicates


def prepare_pilot_bake(scene, lamps, samples, threads):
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
    scene.cycles.diffuse_bounces = 2
    scene.cycles.max_bounces = 4
    scene.render.bake.use_pass_color = False
    scene.render.bake.margin = 2
    scene.render.bake.margin_type = "EXTEND"


def bake_pass(scene, receiver, resolution, layer):
    occlusion = layer == "occlusion"
    scene.render.bake.use_pass_direct = layer == "direct"
    scene.render.bake.use_pass_indirect = layer == "indirect"
    image = bpy.data.images.new(f"Gate B pilot {layer}", width=resolution, height=resolution,
                                alpha=True, float_buffer=True)
    image.colorspace_settings.name = "Non-Color"
    for material in receiver.data.materials:
        texture = material.node_tree.nodes.new("ShaderNodeTexImage")
        texture.image = image
        material.node_tree.nodes.active = texture
        if occlusion:
            nodes = material.node_tree.nodes
            links = material.node_tree.links
            ao = nodes.new("ShaderNodeAmbientOcclusion")
            ao.inputs["Distance"].default_value = 0.23
            emission = nodes.new("ShaderNodeEmission")
            links.new(ao.outputs["AO"], emission.inputs["Color"])
            output = next(node for node in nodes if node.type == "OUTPUT_MATERIAL")
            links.new(emission.outputs["Emission"], output.inputs["Surface"])
    print(f"WORLD_BLENDER_PILOT_BAKE_LAYER {layer}", flush=True)
    if bpy.ops.object.bake(type="EMIT" if occlusion else "DIFFUSE", uv_layer=UV_NAME) != {"FINISHED"}:
        raise RuntimeError(f"Cycles did not finish the west pilot {layer} bake")
    return image_values(image)


def main(args):
    if args.samples < 4 or args.threads < 1:
        raise ValueError("Use at least four samples and positive threads")
    args.model = args.model.resolve()
    args.output_dir = args.output_dir.resolve()
    args.base_atlas = args.base_atlas.resolve()
    manifest = json.loads(args.base_manifest.read_bytes())
    if args.refined and "pilotOverlay" in manifest:
        raise ValueError("Refinement needs the original pre-pilot atlas, not a stacked overlay")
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
    old_names = set(manifest["receiverNodes"])
    scoped = RECEIVERS | FURNITURE if args.refined else RECEIVERS
    input_pixels = image_values(base)
    input_model_hash = digest(args.model)
    slot = None
    duplicates = primitive_count = 0
    if args.refined:
        _, previous_occupancy, _, _, _ = project_pilot_mask(model, width, old_names, RECEIVERS)
        slot = reserve_furniture_slot(previous_occupancy, input_pixels)
        print(f"WORLD_BLENDER_PILOT_NEW_UV_RECT {slot}", flush=True)
        primitive_count, duplicates = graft_furniture_uvs(model, scene, width, slot)
    receiver_names = old_names | scoped
    mask, _, owner, ids, uv_facts = project_pilot_mask(model, width, receiver_names, scoped)
    receivers = existing_receiver_uvs(model, scene, scoped)
    lamps = add_pilot_lights(scene, refined=args.refined)
    prepare_pilot_bake(scene, lamps, args.samples, args.threads)
    direct = bake_pass(scene, receivers, width, "direct")
    active = (mask > 0) & (direct[:, :, 3] > 0.90)
    delta = np.nan_to_num(direct[:, :, :3], nan=0.0, posinf=0.0, neginf=0.0).clip(0)
    indirect_weight = 0.42 if args.refined else 0.0
    if indirect_weight:
        bounce = bake_pass(scene, receivers, width, "indirect")
        delta += indirect_weight * np.nan_to_num(bounce[..., :3], nan=0.0, posinf=0.0).clip(0)
        ambient = bake_pass(scene, receivers, width, "occlusion")
        ao_amount = (1.0 - np.clip(ambient[..., 0], 0, 1)) * (ambient[..., 3] > 0.90)
    filtered = filter_isolated_peaks(delta, active)
    delta *= mask[:, :, None]
    if not np.any(delta[active] > 1e-4):
        raise RuntimeError("The local Cycles sources did not reach a preserved atlas receiver")
    output_pixels = input_pixels.copy()
    previous_radiance = encoded_to_linear(input_pixels[active, :3]) * scale
    direct_delta = delta[active]
    if args.refined:
        # Roll off the brightest direct highlights to fit the retained shared radiance scale.
        peak = direct_delta.max(axis=1)
        headroom = np.maximum(scale - previous_radiance.max(axis=1), 1e-5)
        knee = headroom * 0.67
        shoulder = headroom - knee
        compressed = np.where(peak > knee,
                              knee - shoulder * np.expm1(-np.maximum(peak - knee, 0) / shoulder),
                              peak)
        direct_delta *= (compressed / np.maximum(peak, 1e-8))[:, None]
        contact_mix = 1.0 - 0.29 * mask[active] * ao_amount[active]
        radiance = (previous_radiance + direct_delta) * contact_mix[:, None]
    else:
        radiance = previous_radiance + direct_delta
    output_pixels[active, :3] = linear_to_srgb(np.minimum(radiance / scale, 1.0))
    output_pixels[:, :, 3] = 1
    output = args.output_dir / "house-lightmap.png"
    pending_atlas = output.with_suffix(".pending.png")
    atlas = bpy.data.images.new("Gate B west lounge atlas", width=width, height=height, alpha=False)
    atlas.colorspace_settings.name = "Non-Color"
    atlas.pixels.foreach_set(np.ascontiguousarray(output_pixels).ravel())
    atlas.file_format = "PNG"
    atlas.filepath_raw = str(pending_atlas)
    atlas.save()
    encoded = bpy.data.images.load(str(pending_atlas), check_existing=False)
    encoded.colorspace_settings.name = "Non-Color"
    changed = np.any(np.rint(image_values(encoded)[..., :3] * 255) !=
                     np.rint(input_pixels[..., :3] * 255), axis=2)
    external = int((changed & ~active).sum())
    if external or not changed.any():
        raise RuntimeError(f"Pilot output altered {external} outside pixels or had no visible delta")
    luma_weights = np.asarray((0.2126, 0.7152, 0.0722), dtype=np.float32)
    luma = (radiance - previous_radiance) @ luma_weights
    receiver_metrics = {}
    for name, owner_id in ids.items():
        affected = owner[active] == owner_id
        if not np.any(affected):
            continue
        receiver_metrics[name] = {
            "activeTexels": int(affected.sum()),
            "changedTexels": int((changed & (owner == owner_id)).sum()),
            "deltaLinearLumaP95": float(np.percentile(luma[affected], 95)),
            "deltaLinearLumaMedian": float(np.median(luma[affected])),
            "negativeContactLumaTexels": int((luma[affected] < -1e-4).sum()),
        }
    if args.refined and any(receiver_metrics.get(name, {}).get("changedTexels", 0) == 0
                            for name in scoped):
        raise RuntimeError("A scoped receiver did not receive visible refined lighting")
    output_model = args.model
    if args.refined:
        output_model = args.output_dir / MODEL.name
        pending = output_model.with_suffix(".pending.glb")
        model.write(pending)
        pending.replace(output_model)
    pending_atlas.replace(output)
    evidence = {
        "method": (
            "Separate Cycles direct, indirect and ambient occlusion layers at the original atlas radiance scale"
            if args.refined else "Cycles direct-only diffuse overlay on exact original UV1 and radiance scale"
        ),
        "sourceAtlasSha256": digest(args.base_atlas),
        "pilotAtlasSha256": digest(output),
        "inputUnbakedModelSha256": input_model_hash,
        "pilotModelSha256": digest(output_model),
        "atlasSize": [width, height],
        "samples": args.samples,
        "regionBlenderMetres": REGION,
        "wallHeightBandMetres": WALL_HEIGHT if args.refined else None,
        "featherMetres": FEATHER_METRES,
        "receivers": sorted(scoped),
        "addedFurnitureReceivers": sorted(FURNITURE) if args.refined else [],
        "allocatedFurnitureRectBottomLeftPixels": slot,
        "duplicatedFurnitureSeamVertices": duplicates,
        "sources": list(REFINED_PILOT_LIGHTS if args.refined else PILOT_LIGHTS),
        "retainedIndirect": "Original atlas preserved outside the scoped pilot",
        "newIndirectWeight": indirect_weight,
        "contactOcclusionDistanceM": 0.23 if args.refined else None,
        "localContactOcclusionWeight": 0.29 if args.refined else None,
        "receiverMeasurements": receiver_metrics,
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
        "sourceSha256": digest(output_model),
        "receiverNodes": sorted(receiver_names),
        "primitiveCount": manifest["primitiveCount"] + primitive_count,
        "pilotOverlay": evidence,
    })
    for name, body in (("house-bake.json", manifest), ("pilot-bake.json", evidence)):
        (args.output_dir / name).write_text(json.dumps(body, indent=2) + "\n", encoding="utf-8", newline="\n")


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--model", type=Path, required=True)
    parser.add_argument("--base-atlas", type=Path, default=BASE / "house-lightmap.png")
    parser.add_argument("--base-manifest", type=Path, default=BASE / "house-bake.json")
    parser.add_argument("--output-dir", type=Path, default=OUTPUT)
    parser.add_argument("--samples", type=int, default=20)
    parser.add_argument("--threads", type=int, default=4)
    parser.add_argument("--refined", action="store_true")
    main(parser.parse_args(sys.argv[sys.argv.index("--") + 1:]))
