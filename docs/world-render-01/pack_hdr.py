"""Convert the experimental float lightmap to ZIP-compressed linear Half EXR."""

import argparse
from pathlib import Path
import sys

import bpy
import numpy as np


def pack_hdr(source, target):
    image = bpy.data.images.load(str(source.resolve(strict=True)), check_existing=False)
    image.colorspace_settings.name = "Non-Color"
    scene = bpy.context.scene
    settings = scene.render.image_settings
    settings.file_format = "OPEN_EXR"
    settings.color_depth = "16"
    settings.color_mode = "RGB"
    settings.exr_codec = "ZIP"
    scene.view_settings.view_transform = "Raw"
    scene.view_settings.exposure = 0
    image.save_render(str(target.resolve()), scene=scene)

    linear = bpy.data.images.load(str(target.resolve(strict=True)), check_existing=False)
    linear.colorspace_settings.name = "Non-Color"
    if linear.size[:] != image.size[:]:
        raise RuntimeError("The packed atlas changed the UV1 image dimensions")
    original = np.empty(len(image.pixels), dtype=np.float32)
    restored = np.empty_like(original)
    image.pixels.foreach_get(original)
    linear.pixels.foreach_get(restored)
    rgb = original.reshape((-1, 4))[:, :3]
    error = np.abs(restored.reshape((-1, 4))[:, :3] - rgb)
    if np.any(error > 0.000125 + 0.0011 * np.abs(rgb)):
        raise RuntimeError("Half EXR conversion altered linear irradiance beyond quantization")
    print(f"Verified linear RGB Half EXR: {source.stat().st_size} → {target.stat().st_size} B, max error {error.max():.6g}")


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("source", type=Path)
    parser.add_argument("target", type=Path)
    args = parser.parse_args(sys.argv[sys.argv.index("--") + 1:])
    pack_hdr(args.source, args.target)
