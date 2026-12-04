"""Bake a small floor irradiance probe without changing the venue asset."""

import json
import sys
from pathlib import Path

import bpy
import numpy as np


def main(output):
    scene = bpy.context.scene
    scene.render.engine = "CYCLES"
    scene.cycles.device = "CPU"
    scene.cycles.samples = 9
    scene.cycles.max_bounces = 3
    scene.cycles.diffuse_bounces = 2
    scene.cycles.use_denoising = False
    scene.render.threads_mode = "FIXED"
    scene.render.threads = 6
    bake = scene.render.bake
    bake.target = "IMAGE_TEXTURES"
    bake.use_pass_direct = False
    bake.use_pass_indirect = True
    bake.use_pass_color = False
    bake.margin = 5
    for obj in scene.objects:
        if obj.get("art_blender_only") or obj.get("art_static_bounce"):
            obj.hide_render = True
        obj.select_set(False)

    mesh = bpy.data.meshes.new("Floor irradiance probe")
    mesh.from_pydata([(-7, -10.5, 0.028), (7, -10.5, 0.028), (7, 7.5, 0.028), (-7, 7.5, 0.028)], [], [(0, 1, 2, 3)])
    for loop, coordinate in zip(mesh.uv_layers.new(name="Floor XY").data, ((0, 0), (1, 0), (1, 1), (0, 1))):
        loop.uv = coordinate
    probe = bpy.data.objects.new("Floor irradiance probe", mesh)
    scene.collection.objects.link(probe)

    material = bpy.data.materials.new("Floor irradiance probe")
    material.use_nodes = True
    mesh.materials.append(material)
    size = 128
    image = bpy.data.images.new("Floor irradiance linear", size, size, alpha=True, float_buffer=True)
    image.colorspace_settings.name = "Non-Color"
    receiver = material.node_tree.nodes.new("ShaderNodeTexImage")
    receiver.image = image
    material.node_tree.nodes.active = receiver
    probe.select_set(True)
    bpy.context.view_layer.objects.active = probe
    if bpy.ops.object.bake(type="DIFFUSE") != {"FINISHED"}:
        raise RuntimeError("Indirect diffuse bake failed")

    pixels = np.empty(size * size * 4, dtype=np.float32)
    image.pixels.foreach_get(pixels)
    rgb = np.maximum(pixels.reshape((size, size, 4))[:, :, :3], 0)
    luma = np.sum(rgb * (0.2126, 0.7152, 0.0722), axis=2)
    p95 = float(np.percentile(luma, 95))
    if p95 <= 0 or not np.isfinite(p95):
        raise RuntimeError("Indirect probe contains no usable intensity")
    output.mkdir(parents=True, exist_ok=True)
    image.file_format = "OPEN_EXR"
    image.filepath_raw = str(output / "indirect-floor-diffuse.exr")
    image.save()

    preview = bpy.data.images.new("Floor irradiance normalized", size, size, alpha=False)
    display = np.empty((size, size, 4), dtype=np.float32)
    display[:, :, :3] = np.minimum(rgb / (1.85 * p95), 1.0) ** (1 / 2.2)
    display[:, :, 3] = 1
    preview.pixels.foreach_set(display.ravel())
    preview.file_format = "PNG"
    preview.filepath_raw = str(output / "indirect-floor-preview.png")
    preview.save()
    report = {
        "blender_version": bpy.app.version_string,
        "resolution": [size, size],
        "plan_bounds_m": [-7, -10.5, 7, 7.5],
        "pass": "DIFFUSE indirect only (direct and material color excluded)",
        "linear_luma": {"min": float(luma.min()), "median": float(np.median(luma)), "p95": p95, "max": float(luma.max())},
        "source_exr_bytes": (output / "indirect-floor-diffuse.exr").stat().st_size,
        "preview_png_bytes": (output / "indirect-floor-preview.png").stat().st_size,
        "runtime_applied": False,
    }
    (output / "indirect-floor-verification.json").write_text(json.dumps(report, indent=2) + "\n", encoding="utf-8")
    print("WORLD_ART_INDIRECT_BAKE", json.dumps(report), flush=True)


if __name__ == "__main__":
    if not bpy.app.background:
        raise RuntimeError("Run this probe in isolated Blender background mode")
    main(Path(sys.argv[sys.argv.index("--") + 1]).resolve())
