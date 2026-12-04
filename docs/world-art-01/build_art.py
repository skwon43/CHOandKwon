"""Build World Art 01 from the approved blockout using Blender 5.3 offline."""

import argparse
import json
import sys
from pathlib import Path

import bpy
from mathutils import Vector


ROOT = Path(__file__).resolve().parent
BASELINE = ROOT.parent / "world-01-b"
sys.dont_write_bytecode = True
sys.path[:0] = [str(ROOT), str(BASELINE)]

from art_lighting import apply_lighting, configure_beauty, led_material
from art_surfaces import apply_architecture
from blockout import build_club, configure_render, configure_viewport, render_still
from stage_assets import build_stage_assets


def contract(scene):
    return {
        obj.name: (
            tuple(tuple(row) for row in obj.matrix_world),
            tuple(tuple(vertex.co) for vertex in obj.data.vertices) if obj.type == "MESH" else None,
            tuple(tuple(face.vertices) for face in obj.data.polygons) if obj.type == "MESH" else None,
            ((obj.data.type, obj.data.lens, obj.data.ortho_scale, obj.data.clip_start, obj.data.clip_end)
             if obj.type == "CAMERA" else None),
        )
        for obj in scene.objects
        if obj.name.startswith(("Walk_", "Collider_", "Marker_", "REF-"))
    }


def replace_stage(club):
    names = ("DJ booth and control mockups", "LED wall placeholder", "Audio stack L", "Audio stack R",
             "Stage front monitors")
    for name in names:
        bpy.data.objects.remove(club.scene.objects[name], do_unlink=True)
    return build_stage_assets(club.scene, club.collections, {"Stage LED": led_material()})


def stage_library(club, path):
    entries = []
    children = tuple(club.collections["Stage"].children)
    for collection in children:
        collection.asset_mark()
        collection.asset_data.description = "FIRST STAGE original production asset, authored in meters."
        collection.asset_data.author = "FIRST STAGE"
        collection.asset_data.tags.new("Underground Club")
        points = [obj.matrix_world @ Vector(corner)
                  for obj in collection.all_objects if obj.type == "MESH" for corner in obj.bound_box]
        if points:
            collection.instance_offset = (
                (min(a.x for a in points) + max(a.x for a in points)) / 2,
                (min(a.y for a in points) + max(a.y for a in points)) / 2,
                min(a.z for a in points),
            )
        entries.append({"collection": collection.name, "objects": sorted(obj.name for obj in collection.all_objects),
                        "instance_offset": list(collection.instance_offset)})
    bpy.data.libraries.write(str(path), set(children), path_remap="RELATIVE_ALL", compress=True)
    return entries


def web_rig_gain(obj):
    if obj.data.type == "SPOT":
        return 0.018
    if obj.name.startswith("ART LED"):
        return 0.007
    if "Column wash" in obj.name or "Entry wash" in obj.name:
        return 0.010
    return 0.021


def export_glb(club, path):
    bpy.context.view_layer.update()
    collision = club.collections["Collision"]
    collision.hide_viewport = False
    lamp_energies = {}
    try:
        for obj in club.scene.objects:
            obj.select_set(False)
        for name in ("Architecture", "Ceiling", "Stage", "Lounge", "Bar", "Cameras", "Collision"):
            for obj in club.collections[name].all_objects:
                obj.select_set(True)
        for obj in club.collections["GameplayMarkers"].objects:
            if obj.type == "EMPTY":
                obj.select_set(True)
        for obj in club.collections["Lighting"].objects:
            if obj.type == "LIGHT" and obj.data.type in {"POINT", "SPOT", "SUN"}:
                obj.select_set(True)
                # Blender path tracing keeps the authored energy. The real-time export has its own photometric grade.
                lamp_energies[obj.data] = obj.data.energy
                obj.data.energy *= web_rig_gain(obj)
        result = bpy.ops.export_scene.gltf(
            filepath=str(path), export_format="GLB", use_active_scene=True, use_selection=True,
            use_renderable=False, export_apply=True, export_cameras=True, export_extras=True,
            export_animations=False, export_lights=True,
        )
    finally:
        for lamp, energy in lamp_energies.items():
            lamp.energy = energy
        collision.hide_viewport = True
    if result != {"FINISHED"} or not path.is_file():
        raise RuntimeError(f"Failed to export {path}: {result}")


def build(output, width, samples, cameras, skip_renders):
    plan = json.loads((BASELINE / "club_plan.json").read_text(encoding="utf-8"))
    starting_scene = bpy.context.window.scene
    club = build_club(plan)
    bpy.context.window.scene = club.scene
    bpy.data.scenes.remove(starting_scene)
    club.scene.name = "WORLD-ART-01 Underground Club"
    bpy.context.view_layer.update()
    reference_contract = contract(club.scene)
    architecture = apply_architecture(club, plan)
    replace_stage(club)
    apply_lighting(club)
    bpy.context.view_layer.update()
    if contract(club.scene) != reference_contract:
        raise RuntimeError("A protected venue object changed")
    library = stage_library(club, output / "stage_asset_library.blend")
    configure_render(club)
    configure_beauty(club, width, samples)
    configure_viewport()

    beauty_dir = output / "blender"
    beauty_dir.mkdir(exist_ok=True)
    club.scale_guide.hide_render = True
    club.scale_guide.hide_set(True)
    club.scene.camera = club.scene.objects["REF-04"]
    club.scene.render.filepath = "//blender/ref-04.png"
    bpy.context.preferences.filepaths.save_version = 0
    blend = output / "underground_club_art.blend"
    if bpy.ops.wm.save_as_mainfile(filepath=str(blend), compress=True) != {"FINISHED"}:
        raise RuntimeError("Art .blend save failed")
    export_glb(club, output / "underground_club_art.glb")
    manifest = {
        "scene": club.scene.name,
        "protected_objects": len(reference_contract),
        "architecture": architecture,
        "stage_asset_collections": library,
        "images": [{"name": img.name, "size": list(img.size), "packed_bytes": img.packed_file.size}
                   for img in bpy.data.images if img.packed_file],
        "punctual_lights": [obj.name for obj in club.collections["Lighting"].objects
                            if obj.type == "LIGHT" and obj.data.type in {"POINT", "SPOT", "SUN"}],
        "web_light_gains": {obj.name: web_rig_gain(obj) for obj in club.collections["Lighting"].objects
                            if obj.type == "LIGHT" and obj.data.type in {"POINT", "SPOT", "SUN"}},
    }
    (output / "asset-manifest.json").write_text(json.dumps(manifest, indent=2, ensure_ascii=False) + "\n", encoding="utf-8")
    print(f"WORLD_ART_ASSETS_READY {output}", flush=True)
    if not skip_renders:
        for camera in cameras:
            club.scene.camera = club.scene.objects[camera]
            render_still(club.scene, beauty_dir / (camera.lower() + ".png"))
    print("WORLD_ART_COMPLETE", flush=True)


if __name__ == "__main__":
    if not bpy.app.background:
        raise RuntimeError("Use an isolated Blender --background process")
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--output", type=Path, default=ROOT)
    parser.add_argument("--width", type=int, default=1280)
    parser.add_argument("--samples", type=int, default=16)
    parser.add_argument("--cameras", nargs="+", choices=("REF-03", "REF-04", "REF-05"),
                        default=["REF-04", "REF-03", "REF-05"])
    parser.add_argument("--skip-renders", action="store_true")
    options = parser.parse_args(sys.argv[sys.argv.index("--") + 1:] if "--" in sys.argv else [])
    target = options.output.resolve()
    target.mkdir(parents=True, exist_ok=True)
    build(target, options.width, options.samples, options.cameras, options.skip_renders)
