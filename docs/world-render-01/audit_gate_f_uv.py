"""Audit the shipped lightmap geometry and pilot floor samples without rendering."""

from argparse import ArgumentParser
from collections import Counter
import csv
import json
import math
from pathlib import Path
import sys

import bpy
import numpy as np

sys.path.insert(0, str(Path(__file__).resolve().parents[1] / "world-opt-01"))
from bake_house import Glb, digest, image_values, world_nodes


ATLAS_SIZES = (1024, 2048)
PILOT_RECEIVERS = ("Walk_WestSeatingRibbon", "Walk_WestDeck")
LUMA = np.array((0.2126, 0.7152, 0.0722))
PERCENTILES = (5, 10, 50, 90, 95)


def uv_cross(a, b):
    return a[..., 0] * b[..., 1] - a[..., 1] * b[..., 0]


def area_percentiles(density, area):
    order = np.argsort(density)
    values = density[order]
    cumulative = np.cumsum(area[order])
    return {f"p{p}": float(values[np.searchsorted(cumulative, cumulative[-1] * p / 100)])
            for p in PERCENTILES}


def area_report(world_area, uv_area, sizes):
    valid = world_area > 1e-12
    real, uv = world_area[valid], uv_area[valid]
    if not len(real):
        raise ValueError("Receiver has no nondegenerate world triangles")
    linear = np.sqrt(uv / real)
    result = {
        "triangles": len(world_area), "worldDegenerate": int((~valid).sum()),
        "uvDegenerate": int((uv_area < 1e-14).sum()),
        "worldAreaM2": float(world_area.sum()), "normalizedUvArea": float(uv_area.sum()),
        "sizes": {},
    }
    for label, (width, height) in sizes.items():
        scale = math.sqrt(width * height)
        result["sizes"][label] = {
            "areaEquivalentTexelsPerM": float(scale * np.sqrt(uv.sum() / real.sum())),
            "areaWeightedMeanTexelsPerM": float(np.average(linear, weights=real) * scale),
            "areaWeightedTexelsPerM": area_percentiles(linear * scale, real),
        }
    return result


def chart_ids(positions, uv, triangles):
    # A GLB can split vertex attributes at a visually continuous chart edge.
    # Match both world position and UV before joining those duplicate corners.
    coordinates = np.round(np.hstack((positions, uv)), decimals=7)
    _, points = np.unique(coordinates, axis=0, return_inverse=True)
    triangles = points[triangles]
    parent = list(range(len(triangles)))

    def root(index):
        while index != parent[index]:
            parent[index] = parent[parent[index]]
            index = parent[index]
        return index

    edges = {}
    for index, (a, b, c) in enumerate(triangles.tolist()):
        for first, second in ((a, b), (b, c), (c, a)):
            if first == second:
                continue
            edge = (min(first, second), max(first, second))
            previous = edges.setdefault(edge, index)
            parent[root(index)] = root(previous)

    _, labels = np.unique([root(index) for index in range(len(parent))], return_inverse=True)
    return labels + 1


def inspect_receivers(asset, expected):
    primitives, hits = [], Counter()
    next_chart = 0
    for _, node, pose in world_nodes(asset.model):
        name = node.get("name")
        if name not in expected:
            continue
        hits[name] += 1
        matrix = np.asarray(pose, dtype=np.float64)
        for index, primitive in enumerate(asset.model["meshes"][node["mesh"]]["primitives"]):
            if primitive.get("mode", 4) != 4:
                raise ValueError(f"Non-triangle primitive {name}/{index}")
            attrs = primitive["attributes"]
            positions = asset.read(attrs["POSITION"]) @ matrix[:3, :3].T + matrix[:3, 3]
            uv = asset.read(attrs["TEXCOORD_1"]).astype(np.float64)
            indices = asset.read(primitive["indices"]).ravel() if "indices" in primitive else np.arange(len(positions))
            triangles = indices.reshape((-1, 3))
            world_tris, uv_tris = positions[triangles], uv[triangles]
            if not np.isfinite(uv_tris).all() or (uv_tris < 0).any() or (uv_tris > 1).any():
                raise ValueError(f"Non-finite or out-of-atlas UV in {name}/{index}")
            a, b = world_tris[:, 1] - world_tris[:, 0], world_tris[:, 2] - world_tris[:, 0]
            world_area = np.linalg.norm(np.cross(a, b), axis=-1) * .5
            uv_area = np.abs(uv_cross(uv_tris[:, 1] - uv_tris[:, 0], uv_tris[:, 2] - uv_tris[:, 0])) * .5
            chart = chart_ids(positions, uv, triangles)
            primitives.append({"name": name, "index": index, "material": asset.model["materials"][primitive["material"]]["name"],
                               "worldArea": world_area, "uvArea": uv_area, "uv": uv_tris,
                               "world": world_tris if name in PILOT_RECEIVERS else None,
                               "chart": chart + next_chart})
            next_chart += int(chart.max())
    if hits != Counter(expected):
        raise ValueError(f"Receiver list is not unique and complete: {hits - Counter(expected)}, {Counter(expected) - hits}")
    return primitives, next_chart


def chart_clearance(owner, max_gap=4):
    # Walk only half the symmetric offsets. Bin each pair by the nearest
    # separation of two occupied texel centres observed up to max_gap.
    separation = {}
    height, width = owner.shape
    for dy in range(max_gap + 1):
        for dx in range(1 if dy == 0 else -max_gap, max_gap + 1):
            distance = dx * dx + dy * dy
            if distance > max_gap * max_gap:
                continue
            start, stop = max(0, -dx), min(width, width - dx)
            first = owner[:height - dy, start:stop]
            second = owner[dy:, start + dx:stop + dx]
            diff = (first != 0) & (second != 0) & (first != second)
            pairs = np.unique(np.sort(np.column_stack((first[diff], second[diff])), axis=1), axis=0)
            for a, b in pairs.tolist():
                key = (a, b)
                separation[key] = min(distance, separation.get(key, distance))
    return {
        "scannedSeparationLimitTexels": max_gap,
        "minimumCenterSeparationTexels": math.sqrt(min(separation.values())) if separation else None,
        "distinctChartPairsAtOrBelow": {p: sum(d <= p * p for d in separation.values()) for p in range(1, max_gap + 1)},
    }


def atlas_packing(primitives, dimensions, charts):
    width, height = dimensions
    shape = (height, width)
    owner = np.zeros(shape, dtype=np.int32)
    overlaps = np.zeros(shape, dtype=bool)
    separate = np.zeros(shape, dtype=bool)
    for primitive in primitives:
        for triangle, label in zip(primitive["uv"] * dimensions, primitive["chart"]):
            edge1, edge2 = triangle[1] - triangle[0], triangle[2] - triangle[0]
            area2 = uv_cross(edge1, edge2)
            if abs(area2) < 1e-12:
                continue
            x0, y0 = np.clip(np.ceil(triangle.min(axis=0) - .5).astype(int), 0, dimensions)
            x1, y1 = np.clip(np.floor(triangle.max(axis=0) - .5).astype(int) + 1, 0, dimensions)
            if x1 <= x0 or y1 <= y0:
                continue
            x = np.arange(x0, x1)[None, :] + .5 - triangle[0, 0]
            y = np.arange(y0, y1)[:, None] + .5 - triangle[0, 1]
            s = (x * edge2[1] - y * edge2[0]) / area2
            t = (edge1[0] * y - edge1[1] * x) / area2
            inside = (s > 1e-7) & (t > 1e-7) & (s + t < 1 - 1e-7)
            patch = np.s_[y0:y1, x0:x1]
            previous = owner[patch]
            previous_coverage = inside & (previous != 0)
            overlaps[patch] |= previous_coverage
            separate[patch] |= previous_coverage & (previous != label)
            previous[inside & (previous == 0)] = label
    rows, cols = np.nonzero(owner)
    return {
        "pixelsCovered": len(rows), "coveredFraction": len(rows) / (width * height),
        "centresCoveredMoreThanOnce": int(overlaps.sum()), "centresSharedBetweenCharts": int(separate.sum()),
        "chartsWithInteriorTexel": int(np.count_nonzero(np.bincount(owner.ravel(), minlength=charts + 1)[1:])),
        "edgeClearanceTexels": [int(cols.min()), int(rows.min()), int(width - 1 - cols.max()), int(height - 1 - rows.max())],
        **chart_clearance(owner),
    }


def load_atlas(path):
    image = bpy.data.images.load(str(path.resolve()), check_existing=False)
    try:
        image.colorspace_settings.name = "Non-Color"
        # Blender exposes PNG rows bottom-up. glTF TEXCOORD_1, like the Three
        # lightMap configured with flipY=false, has V=0 at the PNG top row.
        encoded = image_values(image)[::-1, :, :3].copy()
    finally:
        bpy.data.images.remove(image)
    linear = np.where(encoded <= .04045, encoded / 12.92, ((encoded + .055) / 1.055) ** 2.4)
    mips = [linear]
    while min(mips[-1].shape[:2]) > 1:
        height, width, _ = mips[-1].shape
        mips.append(mips[-1].reshape(height // 2, 2, width // 2, 2, 3).mean(axis=(1, 3)))
    return encoded, mips


def sample_texel(image, uv, *, nearest=False):
    height, width, _ = image.shape
    u, v = uv * (width, height)
    if nearest:
        return image[min(int(v), height - 1), min(int(u), width - 1)]
    x, y = math.floor(u - .5), math.floor(v - .5)
    fx, fy = u - .5 - x, v - .5 - y
    x0, x1 = np.clip([x, x + 1], 0, width - 1)
    y0, y1 = np.clip([y, y + 1], 0, height - 1)
    top = image[y0, x0] * (1 - fx) + image[y0, x1] * fx
    bottom = image[y1, x0] * (1 - fx) + image[y1, x1] * fx
    return top * (1 - fy) + bottom * fy


def top_hits(primitives, name, point):
    for primitive in primitives:
        if primitive["name"] != name:
            continue
        world = primitive["world"]
        plane = world[:, :, (0, 2)]
        edge1, edge2 = plane[:, 1] - plane[:, 0], plane[:, 2] - plane[:, 0]
        relative = point - plane[:, 0]
        signed = uv_cross(edge1, edge2)
        # A positive Y cross-product is a floor top, -X/Z signed area.
        valid = signed < -1e-10
        denominator = np.where(valid, signed, 1)
        u, v = uv_cross(relative, edge2) / denominator, uv_cross(edge1, relative) / denominator
        triangles = np.flatnonzero(valid & (u >= -1e-7) & (v >= -1e-7) & (u + v <= 1 + 1e-7))
        for index in triangles:
            weights = np.array((1 - u[index] - v[index], u[index], v[index]))
            yield float(weights @ world[index, :, 1]), weights @ primitive["uv"][index], int(primitive["chart"][index])


def pilot_profile(primitives, plan, image, mips, intensity):
    sofa = next(item for item in plan["collision_boxes"] if item["id"] == "WestSofa3")
    ribbon = next(item for item in plan["walk_surfaces"] if item["id"] == "WestSeatingRibbon")
    front_x = sofa["max"][0]
    z_mid = -(sofa["min"][1] + sofa["max"][1]) / 2
    seam_x = ribbon["bounds"][2]
    x_samples = [front_x + offset for offset in (-.20, -.10, -.04, .015, .04, .08, .14, .22, .34, .48, .64, .82, .98)]
    x_samples += [seam_x + offset for offset in (-.07, -.025, -.005, .005, .025, .07, .22, .50, .82, 1.20)]
    entries = []
    for z_offset in (-.66, -.33, 0, .33, .66):
        z = z_mid + z_offset
        for x in sorted(x_samples):
            receiver = PILOT_RECEIVERS[0 if x < seam_x else 1]
            y, uv, chart = max(top_hits(primitives, receiver, (x, z)), key=lambda hit: hit[0])
            nearest_encoded = sample_texel(image, uv, nearest=True)
            nearest = sample_texel(mips[0], uv, nearest=True) * intensity
            bilinear = sample_texel(mips[0], uv) * intensity
            row = {"receiver": receiver, "x": x, "y": y, "z": z, "frontOffsetM": x - front_x,
                   "u": float(uv[0]), "v": float(uv[1]), "chart": chart,
                   "r8": round(float(nearest_encoded[0]) * 255), "g8": round(float(nearest_encoded[1]) * 255),
                   "b8": round(float(nearest_encoded[2]) * 255), "rLinear": float(nearest[0]),
                   "gLinear": float(nearest[1]), "bLinear": float(nearest[2]),
                   "nearestLuma": float(nearest @ LUMA), "bilinearLuma": float(bilinear @ LUMA)}
            for level in (.5, 1.5, 2.5):
                index = int(level)
                filtered = (sample_texel(mips[index], uv) + sample_texel(mips[index + 1], uv)) * .5 * intensity
                row[f"trilinearLod{level}Luma"] = float(filtered @ LUMA)
            entries.append(row)
    return entries


def write_csv(path, rows):
    with path.open("w", newline="", encoding="utf-8") as stream:
        writer = csv.DictWriter(stream, fieldnames=list(rows[0]))
        writer.writeheader()
        writer.writerows(rows)


def main(args):
    meta, plan = (json.loads(path.read_bytes()) for path in (args.metadata, args.plan))
    model_sha = digest(args.model)
    if model_sha != meta["sourceSha256"]:
        raise ValueError("Model and lightmap metadata SHA-256 do not match")
    primitives, charts = inspect_receivers(Glb(args.model), meta["receiverNodes"])
    if len(meta["receiverNodes"]) != 98 or len(primitives) != meta["primitiveCount"] or len(primitives) != 237:
        raise ValueError("Expected the Gate F contract of 98 receivers and 237 primitives")
    sizes = {str(size): (size, size) for size in ATLAS_SIZES}
    width, height = meta["atlasSize"]
    if (width, height) not in sizes.values():
        sizes[f"{width}x{height}"] = (width, height)

    def summarize(items):
        world_area = np.concatenate([primitive["worldArea"] for primitive in items])
        uv_area = np.concatenate([primitive["uvArea"] for primitive in items])
        return area_report(world_area, uv_area, sizes)

    receivers = {name: summarize([p for p in primitives if p["name"] == name]) for name in meta["receiverNodes"]}
    overall = summarize(primitives)
    if overall["triangles"] != meta["receiverTriangles"]:
        raise ValueError("Receiver triangle count does not match bake metadata")
    image, mips = load_atlas(args.atlas)
    if list(image.shape[:2][::-1]) != meta["atlasSize"]:
        raise ValueError("Atlas image dimensions do not match bake metadata")
    pilot = pilot_profile(primitives, plan, image, mips, meta["atlasIntensity"])
    filters = [key for key in pilot[0] if key.endswith("Luma") and key != "nearestLuma"]
    report = {
        "modelSha256": model_sha, "atlasSha256": digest(args.atlas), "metadataSha256": digest(args.metadata),
        "receiverCount": len(receivers), "primitiveCount": len(primitives), "chartCount": charts,
        "actualAtlasSize": meta["atlasSize"], "overall": overall, "receivers": receivers,
        "relativeSampling": "Top floor geometry only; idealized isotropic linear RGB filtering and fixed LOD, without runtime derivative or anisotropy estimates.",
        "chartEvidence": "Charts inferred from shared world+UV edges within each GLB primitive. Interior pixel centres only; distances are between centres, without bake dilation. Does not rule out subtexel intersections.",
        "packing": {label: atlas_packing(primitives, dimensions, charts) for label, dimensions in sizes.items()},
        "pilotSamples": len(pilot),
        "pilotFilterAbsoluteLumaDifference": {key: dict(zip(("median", "p95", "max"), np.percentile(
            [abs(row[key] - row["nearestLuma"]) for row in pilot], (50, 95, 100)).tolist())) for key in filters},
    }
    args.output.mkdir(parents=True, exist_ok=True)
    (args.output / "uv-audit.json").write_text(json.dumps(report, indent=2) + "\n", encoding="utf-8")
    write_csv(args.output / "west-sofa-floor-profile.csv", pilot)
    write_csv(args.output / "receiver-primitives.csv", [dict(receiver=p["name"], primitive=p["index"],
        material=p["material"], triangles=len(p["worldArea"]), worldAreaM2=float(p["worldArea"].sum()),
        normalizedUvArea=float(p["uvArea"].sum()), chartCount=len(np.unique(p["chart"]))) for p in primitives])
    print(json.dumps({key: report[key] for key in ("receiverCount", "primitiveCount", "overall", "packing", "pilotSamples", "pilotFilterAbsoluteLumaDifference")}, indent=2))


if __name__ == "__main__":
    parser = ArgumentParser(description=__doc__)
    for name in ("model", "metadata", "atlas", "plan", "output"):
        parser.add_argument(f"--{name}", type=Path, required=True)
    main(parser.parse_args(sys.argv[sys.argv.index("--") + 1:]))
