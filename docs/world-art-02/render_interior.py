"""Render the saved ART-02 interior from its review cameras."""

import argparse
import sys
from pathlib import Path

import bpy


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--output", type=Path, required=True)
    parser.add_argument("--width", type=int, default=960)
    parser.add_argument("--samples", type=int, default=14)
    parser.add_argument("--cameras", nargs="+", default=["AR2-Lounge", "AR2-Bar", "AR2-Terraces", "REF-05"])
    args = parser.parse_args(sys.argv[sys.argv.index("--") + 1:])
    scene = bpy.context.scene
    if not bpy.app.background or scene.name != "WORLD-ART-02 Underground Club":
        raise RuntimeError("Open the saved ART-02 file in Blender background mode")
    scene.render.resolution_x = args.width
    scene.render.resolution_y = round(args.width * 9 / 16)
    scene.cycles.samples = args.samples
    scene.cycles.use_denoising = True
    scene.render.threads = 8
    args.output.mkdir(parents=True, exist_ok=True)
    for name in args.cameras:
        scene.camera = scene.objects[name]
        path = args.output.resolve() / f"{name.lower()}.png"
        scene.render.filepath = str(path)
        if bpy.ops.render.render(write_still=True) != {"FINISHED"} or not path.is_file():
            raise RuntimeError(f"Render failed: {name}")
        print(f"AR2_RENDERED {path}", flush=True)


if __name__ == "__main__":
    main()
