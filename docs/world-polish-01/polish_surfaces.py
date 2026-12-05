"""Refinish the active SUBLEVEL 01 GLB without moving authored stage or seat nodes."""

import argparse
from pathlib import Path
import sys
from tempfile import TemporaryDirectory

import bpy
from mathutils import Vector

HERE = Path(__file__).resolve().parent
ROOT = HERE.parents[1]
MODEL = ROOT / "public/world/underground_club_art_03.glb"
sys.dont_write_bytecode = True
sys.path[:0] = [str(HERE)] + [str(HERE.parent / name) for name in ("world-art-01", "world-art-03")]

from glb_candidate import GLB, assemble
from stage_assets import Batch, pbr
from polish_layout import blender_point, lounge_sofas


# Reuse the authored base color, roughness and normal textures. The factors
# separate leather, stone and brushed metal under grazing practical light.
FINISHES = {
    "AR3 | Espresso aniline leather": ((1.04, 0.95, 0.88), 0.50, None, 0.53),
    "AR3 | Saddle welt": ((0.24, 0.13, 0.076), 0.59, None, None),
    "AR3 | Graphite powdercoat": ((0.052, 0.061, 0.074), 0.48, 0.24, None),
    "AR3 | Satin champagne bronze": ((0.34, 0.218, 0.116), 0.36, 0.42, None),
    "AR3 | Honed ash-colored stone": ((0.195, 0.18, 0.159), 0.38, 0.08, None),
    "AR3 | Smoked walnut": ((0.171, 0.084, 0.048), 0.55, None, None),
    "AR2 | Satin brass shade": ((0.43, 0.259, 0.115), 0.32, 0.39, None),
    "AR2 Bar | Smoked oak cabinetry": ((0.124, 0.068, 0.041), 0.5, None, None),
    "AR2 Bar | Warm unbranded stock": ((0.68, 0.57, 0.39), 0.73, None, None),
    "AR2 Bar | Amber bottle glass": ((0.31, 0.119, 0.034), 0.27, None, None),
    "AR2 Bar | Olive bottle glass": ((0.088, 0.192, 0.088), 0.26, None, None),
    "AR2 Bar | Smoky bottle glass": ((0.089, 0.165, 0.176), 0.26, None, None),
    "AR2 Bar | Clear bar glass": ((0.65, 0.78, 0.83), 0.18, None, None),
    "AR2 Bar | Cut glass edge": ((0.68, 0.76, 0.74), 0.23, None, None),
    "Stage Brushed Alloy": ((0.189, 0.216, 0.228), 0.36, 0.50, None),
    "Stage Machined Edge": ((0.225, 0.245, 0.255), 0.32, 0.45, None),
    "Stage Graphite": ((0.031, 0.041, 0.050), 0.49, None, None),
    "Stage Microperforated Grille": ((1.0, 1.0, 1.0), 0.71, 0.29, 0.68),
    "ART | Powder-coated structural steel": ((1.06, 1.07, 1.09), 0.94, None, 0.81),
    "ART | Board-formed concrete": ((1.04, 0.99, 0.94), 0.96, None, 0.85),
    "ART | Honed charcoal slab": ((1.04, 1.04, 1.04), 0.87, None, 0.64),
    "ART | Burnished stair nosing": ((0.19, 0.181, 0.16), 0.39, 0.43, None),
}

EMISSIVE_FINISHES = {
    "AR2 | Amber opal": (0.99, 0.52, 0.24),
    "AR2 Bar | Amber shelf backplate": (0.68, 0.57, 0.43),
    "AR3 | Recessed aqua lens": (0.065, 0.54, 0.57),
}


def finish_model(model):
    materials = {material["name"]: material for material in model.doc["materials"]}
    for name, (color, roughness, metal, normal) in FINISHES.items():
        material = materials[name]
        surface = material["pbrMetallicRoughness"]
        alpha = surface.get("baseColorFactor", (1, 1, 1, 1))[3]
        surface["baseColorFactor"] = [min(component, 1.0) for component in color] + [alpha]
        surface["roughnessFactor"] = roughness
        if metal is not None:
            surface["metallicFactor"] = metal
        if normal is not None and "normalTexture" in material:
            material["normalTexture"]["scale"] = normal
    for name, emission in EMISSIVE_FINISHES.items():
        materials[name]["emissiveFactor"] = list(emission)


def add_practical_trim(model, scene):
    palette = {
        "Housing": pbr("Polish | Graphite recess", (0.037, 0.044, 0.052), 0.20, 0.53),
        "Amber": pbr("Polish | Amber opal ribbon", (0.92, 0.50, 0.19), 0, 0.47, 0.72),
    }
    lounge = Batch(scene.collection, palette, "Polish | Sofa shadowline fixtures")
    for _, pose, width, front in lounge_sofas(model.doc):
        offset = min(width * 0.34, width / 2 - 0.11)
        start = blender_point(pose @ Vector((-offset, 0.098, front + 0.07)))
        end = blender_point(pose @ Vector((offset, 0.098, front + 0.07)))
        lounge.beam(start, end, 0.036, "Housing")
        lounge.beam(start + Vector((0, 0, -0.020)), end + Vector((0, 0, -0.020)), 0.011, "Amber")
    lounge.make()["visual_only"] = True

    bar = Batch(scene.collection, palette, "Polish | Counter toe-kick fixture")
    bar.box((10.715, -13.055, 0.102), (0.043, 4.06, 0.050), "Housing")
    bar.box((10.691, -13.055, 0.088), (0.010, 4.01, 0.014), "Amber")
    bar.make()["visual_only"] = True


def run(args):
    model = GLB(args.model)
    finish_model(model)
    bpy.ops.wm.read_factory_settings(use_empty=True)
    add_practical_trim(model, bpy.context.scene)
    with TemporaryDirectory(prefix="sublevel-trim-") as folder:
        delta_path = Path(folder) / "trim.glb"
        result = bpy.ops.export_scene.gltf(filepath=str(delta_path), export_format="GLB",
                                           export_extras=True, export_animations=False)
        if result != {"FINISHED"}:
            raise RuntimeError("Blender fixture export failed")
        polished, replaced = assemble(model, GLB(delta_path), {}, [], None)
    polished.doc["asset"]["generator"] = "Blender glTF + SUBLEVEL 01 WORLD-POLISH-01"
    polished.write(args.output or args.model)
    print(f"WORLD_POLISH_SURFACES {len(FINISHES) + len(EMISSIVE_FINISHES)} finishes, "
          f"{len(replaced)} regenerated fixture batches", flush=True)


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--model", type=Path, default=MODEL)
    parser.add_argument("--output", type=Path)
    run(parser.parse_args(sys.argv[sys.argv.index("--") + 1:]))
