"""Write the local ART-03 manifest from the exact files served by /venue."""

import hashlib
import json
from pathlib import Path


def write_manifest(world):
    release = world / "art-03"
    manifest_path = release / "manifest.json"
    manifest = json.loads((world / "manifest.json").read_bytes())
    refs = {
        "model": world / "underground_club_art_03.glb",
        "plan": release / "club_plan.json",
        "lightmapManifest": release / "house-bake.json",
        "seatAnchors": release / "seat-anchors.json",
        "stageControls": release / "stage-controls.json",
    }
    bake = json.loads(refs["lightmapManifest"].read_bytes())
    if bake["optimizedGlb"] != refs["model"].name:
        raise ValueError("ART-03 bake references a different model.")
    atlas = (world / bake["atlas"]).resolve()
    if not atlas.is_relative_to(world.resolve()) or atlas.suffix != ".png":
        raise ValueError("ART-03 bake must reference a PNG atlas in public/world.")
    refs["lightmap"] = atlas
    for key, path in refs.items():
        data = path.read_bytes()
        manifest["venue"][key] = {
            "url": "/world/" + path.relative_to(world).as_posix(),
            "bytes": len(data),
            "sha256": hashlib.sha256(data).hexdigest(),
        }
    manifest_path.write_text(json.dumps(manifest, indent=2) + "\n", encoding="utf-8", newline="\n")
    return manifest_path


if __name__ == "__main__":
    world = Path(__file__).resolve().parents[2] / "public" / "world"
    print(write_manifest(world))
