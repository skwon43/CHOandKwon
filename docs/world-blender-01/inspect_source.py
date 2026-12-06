"""Read-only inventory of the exact LOCAL ART-03 handover assets and archived authoring files."""

from argparse import ArgumentParser
from collections import Counter
import hashlib
import json
from pathlib import Path
from statistics import median
import struct
import subprocess
import sys

ROOT = Path(__file__).resolve().parents[2]
BASE = "94053ca54c692f4dcf5c97dee9f41cd96df06b37"
ARCHIVE = "6c223fcdd45965d206ff1ae07cdb1f2f6d1a8fb0"
WORLD = ROOT / "public" / "world"
VISUAL = ROOT / "docs" / "world-visual-01"
sys.dont_write_bytecode = True
sys.path.insert(0, str(ROOT / "docs" / "world-art-03"))
from glb_candidate import GLB

SOURCES = {
    "nativeVenue": [
        "docs/world-opt-01/house-bake-preview.blend",
        "docs/world-art-02/underground_club_art02.blend",
        "docs/world-art-01/underground_club_art.blend",
        "docs/world-01-b/underground_club.blend",
    ],
    "nativeAvatar": ["docs/avatar-01/assets/b03.blend"],
}


def hash_bytes(data):
    return hashlib.sha256(data).hexdigest()


def fingerprint(records):
    return hash_bytes(json.dumps(records, sort_keys=True, separators=(",", ":")).encode())


def read_json(path):
    return json.loads(path.read_bytes())


def file_info(path, show):
    data = path.read_bytes()
    return {"path": show, "bytes": len(data), "sha256": hash_bytes(data)}


def git(*args):
    return subprocess.check_output(["git", *args], cwd=ROOT)


def native_sources(authoring_root):
    inventory = {}
    for label, sources in SOURCES.items():
        items = []
        for path in sources:
            spec = f"{ARCHIVE}:{path}"
            raw = git("show", spec)
            item = {"path": path, "bytes": len(raw), "sha256": hash_bytes(raw),
                    "gitBlob": git("rev-parse", spec).decode().strip()}
            if authoring_root:
                local = authoring_root / path
                item["localCopyMatchesArchive"] = local.is_file() and hash_bytes(local.read_bytes()) == item["sha256"]
            items.append(item)
        inventory[label] = items
    return inventory


def asset_path(reference):
    url = reference["url"]
    assert url.startswith("/world/") and ".." not in url
    return WORLD / url.removeprefix("/world/")


def dimensions_png(data):
    assert data[:8] == b"\x89PNG\r\n\x1a\n" and data[12:16] == b"IHDR"
    return list(struct.unpack_from(">II", data, 16))


def texture_use(value, path=()):
    if not isinstance(value, dict):
        return
    for key, entry in value.items():
        if key.endswith("Texture") and isinstance(entry, dict) and "index" in entry:
            # glTF color or data slots determine decoding of the same PNG bytes.
            slot_space = "sRGB" if key in ("baseColorTexture", "emissiveTexture") else "linear data"
            yield entry["index"], ".".join((*path, key)), slot_space, entry.get("texCoord", 0)
        else:
            yield from texture_use(entry, (*path, key))


def embedded_images(glb):
    doc = glb.doc
    uses = {index: [] for index, _ in enumerate(doc["images"])}
    for material in doc["materials"]:
        for texture, slot, color_space, uv in texture_use(material):
            source = doc["textures"][texture]["source"]
            uses[source].append({"material": material["name"], "slot": slot, "space": color_space, "texCoord": uv})
    records = []
    for index, item in enumerate(doc["images"]):
        view = doc["bufferViews"][item["bufferView"]]
        assert view["buffer"] == 0 and item["mimeType"] == "image/png"
        start = view.get("byteOffset", 0)
        data = glb.data[start:start + view["byteLength"]]
        records.append({
            "index": index, "name": item["name"], "size": dimensions_png(data),
            "bytes": len(data), "sha256": hash_bytes(data), "uses": uses[index],
        })
    return records


def scene_contract(glb, plan, seats, stage, bake):
    doc = glb.doc
    nodes = doc["nodes"]
    named = {node["name"]: node for node in nodes}
    assert len(named) == len(nodes), "Duplicate GLB names weaken later differential checks."
    indexed_metadata = {}
    for key in ("collision_id", "walk_surface_id", "marker_id", "objectId", "stage_led_bar"):
        tagged = [(node["extras"][key], node["name"]) for node in nodes if key in node.get("extras", {})]
        items = dict(tagged)
        assert len(items) == len(tagged), f"Duplicate GLB tag: {key}."
        indexed_metadata[key] = items
    for key, field in (("collision_id", "collision_boxes"), ("walk_surface_id", "walk_surfaces"), ("marker_id", "markers")):
        assert set(indexed_metadata[key]) == {item["id"] for item in plan[field]}
    controls = {point["objectId"]: point["node"] for point in stage["controlPoints"]}
    assert indexed_metadata["objectId"] == controls
    for control in stage["controlPoints"]:
        translation = named[control["node"]].get("translation", (0, 0, 0))
        assert max(abs(left - right) for left, right in zip(translation, control["position"])) < .002
    assert sum(1 for name in bake["replacedLights"] if name in named) == len(bake["replacedLights"])
    receivers = {}
    for name in bake["receiverNodes"]:
        node = named[name]
        mesh = doc["meshes"][node["mesh"]]
        receivers[name] = sum("TEXCOORD_1" in item["attributes"] for item in mesh["primitives"])
        assert receivers[name], f"Lightmap receiver has no TEXCOORD_1: {name}"
    assert sum(receivers.values()) == bake["primitiveCount"]
    seat_ids = [item["seatId"] for item in seats["seats"]]
    assert len(set(seat_ids)) == len(seat_ids) == 31
    assert all(item["collisionId"] in indexed_metadata["collision_id"] for item in seats["seats"])
    assert len(stage["controlPoints"]) == 13 and set(indexed_metadata["stage_led_bar"]) == {"L", "R"}
    indexed_metadata["seatId"] = {item["seatId"]: item["collisionId"] for item in seats["seats"]}
    gltf_cameras = [node["name"] for node in nodes if "camera" in node]
    assert set(gltf_cameras) == {item["id"] for item in plan["cameras"]} | {"AR2-Bar", "AR2-Lounge", "AR2-Terraces"}
    dims = plan["dimensions"]
    main = next(surface for surface in plan["walk_surfaces"] if surface["id"] == "Main")
    counter, shelf = [next(box for box in plan["collision_boxes"] if box["id"] == name)
                      for name in ("BarCounter", "BarShelf")]
    lights = doc["extensions"]["KHR_lights_punctual"]["lights"]
    return {
        "scene": doc["scenes"][doc["scene"]]["name"],
        "asset": doc["asset"],
        "coordinateSystem": "glTF [X east, Y up, Z entrance]; plan/Blender [X east, Y stage, Z up]; metres",
        "dimensionsM": dims,
        "hallPlanBounds": main["bounds"],
        "barServiceGapProxyM": round(shelf["min"][0] - counter["max"][0], 3),
        "roomCounts": {"walkSurfaces": len(plan["walk_surfaces"]),
                       "collisionKinds": dict(Counter(item["kind"] for item in plan["collision_boxes"])),
                       "seatTypes": dict(Counter(item["seatType"] for item in seats["seats"]))},
        "accessBoundaries": [item["id"] for item in plan["collision_boxes"] if item["kind"] == "access"],
        "sceneRoots": len(doc["scenes"][doc["scene"]]["nodes"]),
        "nodesWithChildren": sum(bool(node.get("children")) for node in nodes),
        "nodeLayoutSha256": fingerprint({"nodes": nodes, "scenes": doc["scenes"]}),
        "gltfCounts": {key: len(doc[key]) for key in ("nodes", "meshes", "materials", "images", "textures", "cameras")},
        "primitives": sum(len(mesh["primitives"]) for mesh in doc["meshes"]),
        "vertexAttributes": dict(Counter(key for mesh in doc["meshes"]
                                         for primitive in mesh["primitives"] for key in primitive["attributes"])),
        "extensions": {"used": doc["extensionsUsed"], "required": doc["extensionsRequired"]},
        "gltfCameras": gltf_cameras,
        "gltfPunctualLights": dict(Counter(light["type"] for light in lights)),
        "namedContracts": indexed_metadata,
        "lightmapUvPrimitivesByReceiver": receivers,
    }


def baseline_captures(manifest_hash, references):
    cameras_path = VISUAL / "cameras.json"
    config = read_json(cameras_path)
    prior = VISUAL / "evidence" / "after"
    capture = read_json(prior / "capture.json")
    assert capture["verifiedManifestSha256"] == manifest_hash
    assert {item["url"]: item for item in capture["verifiedAssets"]} == {
        item["url"]: item for item in references.values()
    }
    assert capture["cameraConfigSha256"] == hash_bytes(cameras_path.read_bytes())
    assets = []
    for camera, screenshot in zip(config["cameras"], capture["screenshots"], strict=True):
        assert all(screenshot[key] == camera[key] for key in ("id", "position", "target", "fov"))
        path = prior / screenshot["image"]
        record = file_info(path, path.relative_to(ROOT).as_posix())
        assert record["sha256"] == screenshot["sha256"]
        assets.append({"id": camera["id"], **record})
    return {"cameraConfig": file_info(cameras_path, cameras_path.relative_to(ROOT).as_posix()),
            "treatment": {key: capture[key] for key in ("route", "viewport", "quality", "stage", "gpu")},
            "priorScreenshots": assets}


def benchmark(manifest):
    path = VISUAL / "evidence" / "candidate-performance.json"
    evidence = read_json(path)
    latest = evidence["results"]["polish-candidate"]
    assert evidence["status"] == "PASS" and latest["manifest"] == manifest
    result = []
    for real, synthetic in zip(latest["real"], latest["synthetic"], strict=True):
        buffer = real["buffer"]
        assert synthetic["buffer"] == buffer
        clients = []
        for index, client in enumerate(real["clients"]):
            entry = real["entry"][index]
            repeats = [repeat[index] for repeat in real["timings"]]
            clients.append({
                "browser": client["channel"],
                "fpsMedianOfThree": round(median(repeat["fps"] for repeat in repeats), 2),
                "p95FrameMsMedianOfThree": round(median(repeat["frameP95Ms"] for repeat in repeats), 2),
                "firstFrameMs": entry["navigationToFirstSceneFrameMs"],
                "firstP95FrameMs": entry["frameIntervalMs"]["p95"],
                "firstMaxIntervalMs": entry["frameIntervalMs"]["max"],
            })
        synthetic_fps = {}
        for count in ("10", "30", "50"):
            runs = [item["fps"] for item in synthetic["conditions"] if str(item["count"]) == count]
            assert len(runs) == 3
            synthetic_fps[count] = round(median(runs), 2)
        result.append({"buffer": buffer, "authenticatedClients": clients, "syntheticMedianFps": synthetic_fps})
    return {"evidence": path.relative_to(ROOT).as_posix(), "method": evidence["method"], "results": result}


def main():
    parser = ArgumentParser(description=__doc__)
    parser.add_argument("--authoring-root", type=Path, help="Optional root of the original checkout with .blend copies.")
    parser.add_argument("--output", type=Path, default=Path(__file__).with_name("source-contract.json"))
    args = parser.parse_args()
    manifest_path = WORLD / "art-03" / "manifest.json"
    manifest_data = manifest_path.read_bytes()
    assert manifest_data == git("show", f"{BASE}:public/world/art-03/manifest.json")
    manifest = json.loads(manifest_data)
    references = {**manifest["venue"], "B-03": manifest["avatar"]["model"]}
    verified = {}
    for key, reference in references.items():
        path = asset_path(reference)
        record = file_info(path, reference["url"])
        assert record["bytes"] == reference["bytes"] and record["sha256"] == reference["sha256"]
        verified[key] = record
    model_path = asset_path(references["model"])
    atlas_path = asset_path(references["lightmap"])
    bake = read_json(asset_path(references["lightmapManifest"]))
    assert dimensions_png(atlas_path.read_bytes()) == bake["atlasSize"]
    before_bake = git("show", "117cbb5:public/world/underground_club_art_03.glb")
    assert hash_bytes(before_bake) == bake["sourceSha256"]
    glb = GLB(model_path)
    contract = scene_contract(
        glb, read_json(asset_path(references["plan"])), read_json(asset_path(references["seatAnchors"])),
        read_json(asset_path(references["stageControls"])), bake,
    )
    _, _, total, json_length, _ = struct.unpack_from("<4sIIII", model_path.read_bytes())
    payload = {
        "baselineCommit": BASE,
        "archiveCommit": ARCHIVE,
        "archivedPredecessors": native_sources(args.authoring_root),
        "runtimeManifestSha256": hash_bytes(manifest_data),
        "runtimeAssets": verified,
        "runtimeAssetsBytes": sum(item["bytes"] for item in verified.values()),
        "glbChunks": {"version": 2, "containerBytes": total, "jsonChunkBytes": json_length,
                      "binChunkBytes": len(glb.data)},
        "sceneContract": contract,
        "embeddedPbrImages": embedded_images(glb),
        "lightmap": {key: bake[key] for key in ("atlas", "atlasSize", "atlasIntensity", "samples", "primitiveCount",
                                                "receiverTriangles", "replacedLights", "indirectRealtimeLights",
                                                "indirectRealtimeLightWeight", "sourceSha256")},
        "matchedBefore": baseline_captures(hash_bytes(manifest_data), references),
        "previousIrisXeMeasurement": benchmark(manifest),
    }
    args.output.write_text(json.dumps(payload, ensure_ascii=False, indent=2) + "\n", encoding="utf-8", newline="\n")
    print(args.output)


if __name__ == "__main__":
    main()
