"""Compare lounge bakes, then pack a local Cycles layer beside the approved UV1 atlas."""

import argparse
from collections import Counter
from hashlib import sha256
import json
from math import pi
from pathlib import Path
from shutil import copyfile
import sys

import bpy
from mathutils import Quaternion, Vector
import numpy as np

HERE = Path(__file__).resolve().parent
sys.dont_write_bytecode = True
sys.path.insert(0, str(HERE))
from build_venue import finish_practicals, receiver_zone
from bake_house import (Glb, UV_NAME, add_uv_attributes, assemble_receivers, bake_light, image_values,
                        linear_to_srgb, source_light_nodes)
from bake_polish_house import POINT_NAMES, set_up_import
from glb_candidate import GLB, compact
from lighting import area_light
from pack_hdr import pack_hdr

PILOT = {"AR2 WestSofa3", "AR2 WestTable3", "AR2 Lamp WestTable3", "Walk_WestDeck", "Walk_WestSeatingRibbon", "Solid_OuterWest"}
PLANAR = {f"Walk_{side}{part}" for side in ("East", "West") for part in ("Deck", "SeatingRibbon")}
MARKS = np.linspace(-1.32, .32, 134)
UV_MARGIN = .0025
FLOOR_FILTER = {
    "version": 2,
    "longitudinalSigmaTexels": 6.5,
    "crosswiseSigmaTexels": 2.1,
    "continuitySigmaTexels": 13.0,
    "continuityMix": .28,
    "lumaShoulder": .72,
    "lumaHeadroom": .30,
}
LUMA = np.array((.2126, .7152, .0722), dtype=np.float32)


def layer_for(name):
    zone = receiver_zone(name)
    if name.startswith("Ceiling_"):
        return "ceiling"
    if name in PLANAR or name in {"Solid_OuterWest", "Solid_OuterEast"}:
        return "lounge-surfaces"
    if zone in {"lounge-interior", "bar"}:
        return zone
    return None


def practicals_for_gate_f(scene, model, plan):
    entries = finish_practicals(scene, model, plan)
    for row in entries:
        name = row["name"]
        light = scene.objects[name]
        if name.endswith("shadowline"):
            # Move the broad, low-energy emitter away from the opaque sofa curb.
            side = -1 if light.location.x > 0 else 1
            light.location.x += side * .12
            light.location.z += .074
            roll = light.rotation_quaternion @ Vector((1, 0, 0))
            light.rotation_quaternion = (Vector((side * .48, 0, -1)).to_track_quat("-Z", "Y") @
                                         Quaternion((0, 0, 1), pi / 2 if abs(roll.y) > abs(roll.x) else 0))
            light.data.size *= 1.48
            light.data.size_y = .065
            light.data.energy *= .74
            light.data.color = (1, .53, .235)
        elif name.endswith("opal"):
            light.location.z += .015
            light.data.size = .14
            light.data.size_y = .11
            light.data.energy *= .91
        elif "Back-bar shelf" in name:
            index = int(name[-1]) - 1
            light.location = (11.545, -13.065, (1.770, 2.332, 2.967)[index])
            light.rotation_quaternion = (Vector((.30, 0, -1)).to_track_quat("-Z", "Y") @
                                         Quaternion((0, 0, 1), pi / 2))
            light.data.color = (1, .52, .26)
            light.data.size = 4.18
            light.data.size_y = .038
            light.data.energy = (8.5, 9.5, 10.5)[index]
        elif name == "Bake | Bar toe-kick":
            light.data.energy = 9.5
        elif name.startswith("Bake | Brass pendant"):
            light.data.energy = (18, 21, 18)[int(name[-1]) - 1]
        elif name == "Bake | Stage ceiling edge":
            light.data.energy = 11
            light.data.color = (.45, .39, .53)
            light.data.size = 4.8
        elif name == "Bake | Main room ceiling bounce":
            light.data.energy = 12
            light.data.color = (.48, .49, .53)
        row.update(position=list(light.location), powerWatts=light.data.energy, color=list(light.data.color),
                   size=[light.data.size, light.data.size_y])

    for side in (-1, 1):
        for end, y, width in (("stage", 5.05, 6.0), ("entry", -4.4, 12.6)):
            name = f"Bake | Gate F lounge {side} {end} recessed fill"
            light = area_light(scene, name, (side * 10.99, y, .565), (-side * .42, 0, -1),
                               (1, .56, .29), width * .52, (width, .026), pi / 2)
            entries.append({"name": name, "type": "area", "position": list(light.location),
                            "powerWatts": light.data.energy, "color": list(light.data.color), "size": [width, .026]})

    # Control the broad baked bounce, independently from the live LED and shafts.
    for obj in scene.objects:
        if obj.type == "LIGHT" and "LED violet spill" in obj.name:
            obj.data.energy *= .52
            obj.data.color = (.59, .36, .80)
    return entries


def image_array(path):
    image = bpy.data.images.load(str(path.resolve(strict=True)), check_existing=False)
    try:
        image.colorspace_settings.name = "Non-Color"
        return image_values(image)
    finally:
        bpy.data.images.remove(image)


def save_png(array, path):
    height, width, _ = array.shape
    image = bpy.data.images.new(path.stem, width=width, height=height, alpha=False)
    image.colorspace_settings.name = "Non-Color"
    image.pixels.foreach_set(array.ravel())
    image.filepath_raw = str(path)
    image.file_format = "PNG"
    image.save()
    bpy.data.images.remove(image)


def check_uv_bounds(values, description):
    if not len(values) or not np.isfinite(values).all() or np.any((values < 0) | (values > 1)):
        raise ValueError(f"{description} contains invalid atlas UV coordinates")


def check_uv_layer(receiver, description):
    layer = receiver.data.uv_layers[UV_NAME].uv
    values = np.empty(len(layer) * 2, dtype=np.float32)
    layer.foreach_get("vector", values)
    check_uv_bounds(values, description)


def floor_uv(x, y):
    return .024 + (y + 10.6) * .043, .025 + (abs(x) - 8.1) * .039 + (.18 if x > 0 else 0)


def assign_coordinates(model, receiver, primitives, names_by_id, mode):
    mesh = receiver.data
    layer = mesh.uv_layers[UV_NAME].uv
    ranges = []
    for primitive, start, triangles, _ in primitives:
        is_floor = names_by_id[id(primitive)] in PLANAR
        old = model.read(primitive["attributes"]["TEXCOORD_1"]) if mode == "global" else None
        for offset, triangle in enumerate(triangles):
            face = mesh.polygons[start + offset]
            band = mode == "zone" and is_floor and face.normal.z > .99 and abs(face.center.z - .45) < .018
            for index, loop in zip(triangle, face.loop_indices):
                if old is not None:
                    layer[loop].vector = (old[index][0], 1 - old[index][1])
                elif band:
                    x, y, _ = mesh.vertices[mesh.loops[loop].vertex_index].co
                    layer[loop].vector = floor_uv(x, y)
                else:
                    u, v = layer[loop].vector
                    layer[loop].vector = (u, .375 + .615 * v)
            if band:
                ranges.append(face.index)
    check_uv_layer(receiver, f"{mode} receiver layer")
    return ranges


def denoise_bands(data):
    """Filter sampling noise only inside the separated continuous floor charts."""
    out = data.copy()
    width = data.shape[1]
    bottom = int(.37 * width)
    colors = data[:bottom, :, :3]
    coverage = data[:bottom, :, 3] > .95
    luma = colors @ np.array([.2126, .7152, .0722])
    rgb = np.pad(colors, ((2, 2), (2, 2), (0, 0)), mode="edge")
    weights = np.pad(coverage, 2, mode="edge")
    brightness = np.pad(luma, 2, mode="edge")
    total = np.zeros_like(colors)
    norm = np.zeros_like(luma)
    for dy in range(5):
        for dx in range(5):
            region = np.s_[dy:dy + bottom, dx:dx + width]
            difference = (brightness[region] - luma) / (.027 + .18 * luma)
            weight = np.exp(-.36 * ((dx - 2) ** 2 + (dy - 2) ** 2) - .5 * difference ** 2) * weights[region]
            total += rgb[region] * weight[..., None]
            norm += weight
    out[:bottom, :, :3] = np.where(coverage[..., None], total / np.maximum(norm[..., None], 1e-10), colors)
    return out


def gaussian_axis(data, sigma, axis):
    radius = int(np.ceil(3 * sigma))
    sample = np.moveaxis(data, axis, 0)
    pads = ((radius, radius),) + ((0, 0),) * (sample.ndim - 1)
    padded = np.pad(sample, pads, mode="constant")
    offsets = np.arange(-radius, radius + 1)
    weights = np.exp(-.5 * (offsets / sigma) ** 2)
    weights /= weights.sum()
    out = np.zeros_like(sample)
    for start, weight in enumerate(weights):
        out += weight * padded[start:start + len(sample)]
    return np.moveaxis(out, 0, axis)


def smooth_floor(baked):
    """Remove sub-footprint Cycles noise only from each planar lounge chart."""
    out = baked.copy()
    width = baked.shape[1]
    split, end = int(.18 * width), int(.37 * width)
    for region in (slice(0, split), slice(split, end)):
        source = baked[region]
        coverage = source[:, :, 3] > .95
        colors = source[:, :, :3]
        luma = colors @ LUMA
        shoulder, headroom = FLOOR_FILTER["lumaShoulder"], FLOOR_FILTER["lumaHeadroom"]
        compressed = shoulder + headroom * -np.expm1(-np.maximum(luma - shoulder, 0) / headroom)
        toned = colors * np.minimum(1, compressed / np.maximum(luma, 1e-12))[:, :, None]

        # U follows the sofa row. Smooth more along its length than toward
        # the lounge deck so the glow remains close to the furniture.
        weighted = np.dstack((toned, np.ones_like(luma))) * coverage[:, :, None]
        crosswise = gaussian_axis(weighted, FLOOR_FILTER["crosswiseSigmaTexels"], axis=0)
        local = gaussian_axis(crosswise, FLOOR_FILTER["longitudinalSigmaTexels"], axis=1)
        continuous = gaussian_axis(crosswise, FLOOR_FILTER["continuitySigmaTexels"], axis=1)
        mix = FLOOR_FILTER["continuityMix"]
        filtered = (1 - mix) * local + mix * continuous
        rgb = filtered[:, :, :3] / np.maximum(filtered[:, :, 3:4], 1e-12)
        out[region, :, :3] = np.where(coverage[:, :, None], rgb, colors)
    return out


def encode_atlas(data, scale):
    ldr = data.copy()
    ldr[:, :, :3] = linear_to_srgb(np.maximum(0, np.minimum(ldr[:, :, :3] / scale, 1)))
    ldr[:, :, 3] = 1
    return ldr


def write_hdr(data, output):
    raw_exr = output / "combined-float.exr"
    height, width, _ = data.shape
    image = bpy.data.images.new("Gate F combined HDR", width=width, height=height, alpha=True, float_buffer=True)
    image.colorspace_settings.name = "Non-Color"
    image.pixels.foreach_set(data.ravel())
    image.file_format = "OPEN_EXR"
    image.filepath_raw = str(raw_exr)
    image.save()
    bpy.data.images.remove(image)
    pack_hdr(raw_exr, output / "house-lightmap-source.exr")


def sample_linear(data, u, v):
    height, width = data.shape[:2]
    s = np.clip(u * width - .5, 0, width - 1.001)
    t = np.clip(v * height - .5, 0, height - 1.001)
    i, j = int(s), int(t)
    fx, fy = s - i, t - j
    top = data[j, i, :3] * (1 - fx) + data[j, i + 1, :3] * fx
    bottom = data[j + 1, i, :3] * (1 - fx) + data[j + 1, i + 1, :3] * fx
    return top * (1 - fy) + bottom * fy


def describe_profile(colors):
    linear = np.asarray(colors) @ LUMA
    if len(linear) != len(MARKS):
        raise RuntimeError(f"Incomplete sofa sample line: {len(linear)}")
    core = linear[17:-17]
    smooth = np.convolve(linear, np.ones(9) / 9, mode="same")[17:-17]
    return {"samples": colors, "median": float(np.median(core)),
            "p10ToMedian": float(np.percentile(core, 10) / max(np.median(core), 1e-9)),
            "localResidualRms": float(np.sqrt(np.mean((core - smooth) ** 2)))}


def planar_profile(data):
    return {str(x): describe_profile([sample_linear(data, *floor_uv(x, y)).tolist() for y in MARKS])
            for x in (-10.87, -10.61)}


def line_profile(receiver, data, face_indices):
    mesh = receiver.data
    uv = mesh.uv_layers[UV_NAME].uv
    output = {}
    for x in (-10.87, -10.61):
        colors = []
        for y in MARKS:
            for index in face_indices:
                face = mesh.polygons[index]
                if face.normal.z < .99:
                    continue
                a, b, c = np.array([tuple(mesh.vertices[i].co)[:2] for i in face.vertices])
                if min(a[0], b[0], c[0]) > x or max(a[0], b[0], c[0]) < x:
                    continue
                try:
                    f, g = np.linalg.solve(np.stack((b - a, c - a), axis=1), (x, y) - a)
                except np.linalg.LinAlgError:
                    continue
                if min(f, g, 1 - f - g) < -1e-6:
                    continue
                u, v = np.array([1 - f - g, f, g]) @ np.array([tuple(uv[i].vector) for i in face.loop_indices])
                colors.append(sample_linear(data, u, v).tolist())
                break
        output[str(x)] = describe_profile(colors)
    return output


def prepare(args, pilot, improved):
    scene = set_up_import(args.model)
    model = Glb(args.model)
    plan = json.loads(args.plan.read_bytes())
    lights = (practicals_for_gate_f if improved else finish_practicals)(scene, model.model, plan)
    source = source_light_nodes(model.model)
    bake_sources = [light for light in source if light["name"] not in POINT_NAMES] + lights
    realtime = [light for light in source if light["name"] in POINT_NAMES]
    pick = (lambda name: "pilot" if name in PILOT else None) if pilot else layer_for
    names = {id(primitive): node["name"] for node in model.model["nodes"] if "mesh" in node and pick(node["name"])
             for primitive in model.model["meshes"][node["mesh"]]["primitives"]}
    # Fractional Smart Project margins must fit thousands of existing charts.
    # A larger margin can finish successfully with coordinates far beyond 1.
    receiver, primitives, zones = assemble_receivers(model, scene, zone_for=pick, uv_margin=UV_MARGIN)
    check_uv_layer(receiver, "Smart Project receiver layer")
    top = [face for primitive, start, triangles, _ in primitives if names[id(primitive)] == "Walk_WestSeatingRibbon"
           for face in range(start, start + len(triangles))]
    return scene, model, receiver, primitives, zones, names, bake_sources, realtime, top


def experiments(args):
    results = {}
    scene, model, receiver, primitives, zones, names, sources, realtime, top = prepare(args, True, False)
    for label, size, samples, mode in (("global1024", 1024, 8, "global"), ("global2048", 2048, 8, "global"),
                                        ("zone1024-low", 1024, 8, "zone"), ("zone1024-high", 1024, 24, "zone")):
        # Reset the original packed UVs before projecting alternative bands.
        if label == "global1024":
            layer = receiver.data.uv_layers[UV_NAME].uv
            packed = [item.vector.copy() for item in layer]
        for item, coord in zip(layer, packed):
            item.vector = coord
        assign_coordinates(model, receiver, primitives, names, mode)
        image = bake_light(scene, receiver, sources, size, samples, args.threads)
        data = image_values(image)
        bpy.data.images.remove(image)
        results[label] = {"atlas": [size, size], "samples": samples, "profile": line_profile(receiver, data, top)}
        if label == "zone1024-high":
            results["zone1024-filtered"] = {"atlas": [size, size], "samples": samples,
                                                "profile": line_profile(receiver, denoise_bands(data), top)}
    scene, model, receiver, primitives, zones, names, sources, realtime, top = prepare(args, True, True)
    assign_coordinates(model, receiver, primitives, names, "zone")
    image = bake_light(scene, receiver, sources, 1024, 24, args.threads)
    results["zone1024-gate-f"] = {"atlas": [1024, 1024], "samples": 24,
                                  "profile": line_profile(receiver, denoise_bands(image_values(image)), top)}
    (args.output / "lounge-experiments.json").write_text(json.dumps(results, indent=2) + "\n", encoding="utf-8")


def pack_atlas_coordinates(model, receiver_names, rebaked):
    if not rebaked.keys() <= receiver_names:
        raise ValueError("Gate F bake selected an undeclared lightmap receiver")
    seen = set()
    for node in model.model["nodes"]:
        name = node["name"]
        if name not in receiver_names:
            continue
        seen.add(name)
        for primitive in model.model["meshes"][node["mesh"]]["primitives"]:
            attr = primitive["attributes"]
            uv = model.read(attr["TEXCOORD_1"])
            check_uv_bounds(uv, f"GLB receiver {name}")
            # The new atlas is below the retained atlas in PNG file order.
            uv[:, 1] = uv[:, 1] * .5 + (.5 if name in rebaked else 0)
            attr["TEXCOORD_1"] = model.append(uv, 5126, "VEC2", 34962)
    if seen != receiver_names:
        raise ValueError(f"Gate F GLB is missing lightmap receivers: {sorted(receiver_names - seen)}")


def install_candidate(args):
    meta = json.loads((args.base / "house-bake.json").read_bytes())
    scene, model, receiver, primitives, zones, names, sources, realtime, top = prepare(args, False, True)
    assign_coordinates(model, receiver, primitives, names, "zone")
    for primitive, *_ in primitives:
        primitive["attributes"].pop("TEXCOORD_1", None)
    added = add_uv_attributes(model, receiver, primitives)
    pack_atlas_coordinates(model, set(meta["receiverNodes"]), zones)
    baked = bake_light(scene, receiver, sources, 1024, args.samples, args.threads)
    indirect = bake_light(scene, receiver, realtime, 1024, args.samples, args.threads, direct=False)
    direct_data, bounced = image_values(baked), image_values(indirect)
    direct_profile = line_profile(receiver, direct_data, top)
    direct_data[:, :, :3] += .6 * bounced[:, :, :3]
    direct_data[:, :, 3] = np.maximum(direct_data[:, :, 3], bounced[:, :, 3])
    combined = smooth_floor(denoise_bands(direct_data))
    floor_profile = line_profile(receiver, combined, top)
    live = meta["linearRadianceScale"]
    covered = combined[:, :, 3] > .95
    clipped = float((combined[:, :, :3][covered] > live).mean())
    ldr = encode_atlas(combined, live)
    save_png(np.concatenate((ldr, image_array(args.base / "house-lightmap.png")), axis=0), args.output / "house-lightmap.png")

    glb_path = args.output / "underground_club_art_03.glb"
    packed = GLB(args.model)
    packed.doc, packed.data = model.model, model.data
    compact(packed)
    packed.write(glb_path)

    hdr = np.concatenate((combined, image_array(args.base / "house-lightmap-source.exr")), axis=0)
    write_hdr(hdr, args.output)

    meta.update(sourceSha256=sha256(glb_path.read_bytes()).hexdigest(), atlasSize=[1024, 2048],
                gateF={"zones": dict(Counter(zones.values())), "receiverNodes": sorted(zones), "size": [1024, 1024],
                       "samples": args.samples, "chartPaddingFraction": UV_MARGIN, "seamVertices": added,
                       "selectedClippedChannelFraction": clipped, "retainedBaseAtlasHalf": "top", "floorFilter": FLOOR_FILTER,
                       "practicals": sources})
    (args.output / "house-bake.json").write_text(json.dumps(meta, indent=2) + "\n", encoding="utf-8", newline="\n")
    (args.output / "lounge-final-profile.json").write_text(json.dumps({"directAndBakeGI": direct_profile,
        "withRetainedLightIndirect": floor_profile}, indent=2) + "\n", encoding="utf-8")


def refilter_existing(args):
    if args.base.resolve() == args.output:
        raise ValueError("Use a separate output folder for the refiltered atlas")
    meta = json.loads((args.base / "house-bake.json").read_bytes())
    gate = meta["gateF"]
    if "floorFilter" in gate or gate["retainedBaseAtlasHalf"] != "top" or meta["atlasSize"] != [1024, 2048]:
        raise ValueError("Expected the original Gate F combined bake with unprocessed planar bands")
    glb = args.base / "underground_club_art_03.glb"
    if sha256(glb.read_bytes()).hexdigest() != meta["sourceSha256"]:
        raise ValueError("Original Gate F atlas metadata does not match the model")
    raw = image_array(args.base / "combined-float.exr")
    ldr = image_array(args.base / "house-lightmap.png")
    floor_rows = int(.37 * 1024)
    old = raw[:1024].copy()
    filtered = smooth_floor(old)
    raw[:floor_rows] = filtered[:floor_rows]
    ldr[:floor_rows] = encode_atlas(filtered[:floor_rows], meta["linearRadianceScale"])
    save_png(ldr, args.output / "house-lightmap.png")
    write_hdr(raw, args.output)
    copyfile(glb, args.output / glb.name)
    covered = filtered[:, :, 3] > .95
    gate.update(floorFilter=FLOOR_FILTER, selectedClippedChannelFraction=float(
        (filtered[:, :, :3][covered] > meta["linearRadianceScale"]).mean()))
    (args.output / "house-bake.json").write_text(json.dumps(meta, indent=2) + "\n", encoding="utf-8", newline="\n")
    original_profile = json.loads((args.base / "lounge-final-profile.json").read_bytes())
    revised_profile = {"directAndBakeGI": original_profile["directAndBakeGI"],
                       "beforeFloorFilter": planar_profile(old), "withRetainedLightIndirect": planar_profile(filtered)}
    (args.output / "lounge-final-profile.json").write_text(json.dumps(revised_profile, indent=2) + "\n", encoding="utf-8")


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--model", type=Path)
    parser.add_argument("--base", type=Path, required=True)
    parser.add_argument("--plan", type=Path)
    parser.add_argument("--output", type=Path, required=True)
    modes = parser.add_mutually_exclusive_group()
    modes.add_argument("--pilot", action="store_true")
    modes.add_argument("--refilter-existing", action="store_true")
    parser.add_argument("--samples", type=int, default=24)
    parser.add_argument("--threads", type=int, default=6)
    args = parser.parse_args(sys.argv[sys.argv.index("--") + 1:])
    if not args.refilter_existing and (args.model is None or args.plan is None):
        parser.error("--model and --plan are required when creating a bake")
    args.output = args.output.resolve()
    args.output.mkdir(parents=True, exist_ok=True)
    if args.refilter_existing:
        refilter_existing(args)
    elif args.pilot:
        experiments(args)
    else:
        install_candidate(args)
