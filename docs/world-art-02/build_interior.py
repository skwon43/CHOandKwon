"""Add ART-02 interiors to a read-only ART-01 starting file."""

import argparse
import hashlib
import json
import sys
from math import atan, radians, tan
from pathlib import Path

import bpy
import numpy as np
from mathutils import Vector


ROOT = Path(__file__).resolve().parent
ART = ROOT.parent / "world-art-01"
BASE = ROOT.parent / "world-01-b"
sys.dont_write_bytecode = True
sys.path[:0] = [str(ROOT), str(ART), str(BASE)]

from art_lighting import packed_image
from bar_assets import build_bar
from build_art import contract, web_rig_gain
from lounge_assets import build_lounges
from stage_assets import Batch, pbr


REVIEW_POSES = {
    "AR2-Lounge": ((-5.7, -11.25, 1.52), (-9.05, -13.78, 0.82), 77),
    "AR2-Bar": ((8.04, -15.56, 1.59), (10.90, -12.87, 1.57), 71.51),
    "AR2-Terraces": ((0, -10.1, 2.50), (0, 9.1, 2.28), 87),
}


def as_file_hash(path):
    return hashlib.sha256(path.read_bytes()).hexdigest()


def collection(parent, name):
    result = bpy.data.collections.new(name)
    parent.children.link(result)
    return result


def make_portal(scene):
    entrance = collection(scene.collection.children["Architecture"], "AR2 Architecture | Entry and Guards")
    finishes = {
        "Dark Bronze": pbr("AR2 Entry | Dark anodized bronze", (0.069, 0.046, 0.031), 0.73, 0.27),
        "Brass Edge": pbr("AR2 Entry | Champagne brass edge", (0.28, 0.152, 0.071), 0.71, 0.26),
        "Lens": pbr("AR2 Entry | Recessed honey diffuser", (1, 0.52, 0.20), 0.01, 0.41, 1.61),
        "Blackened Steel": pbr("AR2 Entry | Blackened guard steel", (0.050, 0.057, 0.063), 0.66, 0.33),
        "Hardware": pbr("AR2 Entry | Brushed anchoring hardware", (0.14, 0.125, 0.092), 0.76, 0.33),
    }
    trim = Batch(entrance, finishes, "AR2 Portal | Layered bronze and recessed vertical strips")
    for sign in (-1, 1):
        x = sign * 2.376
        trim.softened((x, -13.379, 1.845), (0.142, 0.112, 3.685), "Dark Bronze", 0.013)
        trim.softened((sign * 2.454, -13.430, 1.85), (0.090, 0.014, 3.66), "Blackened Steel", 0.003)
        trim.softened((sign * 2.375, -13.441, 1.76), (0.039, 0.019, 2.94), "Brass Edge", 0.004)
        trim.softened((sign * 2.375, -13.453, 1.76), (0.017, 0.010, 2.90), "Lens", 0.002)
        trim.softened((sign * 2.42, -13.438, 0.19), (0.215, 0.024, 0.31), "Dark Bronze", 0.012)
        for z in (0.14, 0.24, 3.43):
            trim.cylinder((sign * 2.453, -13.455, z), 0.014, 0.009, "Hardware", (0, -1, 0), sides=10)
    trim.softened((0, -13.408, 3.776), (4.91, 0.10, 0.148), "Dark Bronze", 0.013)
    trim.box((0, -13.467, 3.744), (4.9, 0.013, 0.015), "Brass Edge")
    frame = trim.make()
    frame["lighting_channel"] = "entry_practical"

    returns = Batch(entrance, finishes, "AR2 Side Step | Integrated metal guard returns")
    for sign in (-1, 1):
        # Occupy the modeled column footprint, above the step-side perimeter and clear of both stair axes.
        x = sign * 7.78
        y0, y1 = 6.33, 6.75
        for y in (y0, y1):
            returns.softened((x, y, 0.94), (0.049, 0.051, 0.93), "Blackened Steel", 0.009)
        for z in (0.67, 1.35):
            returns.softened((x, (y0 + y1) / 2, z), (0.061, y1 - y0 + 0.04, 0.048), "Blackened Steel", 0.009)
        returns.softened((x - sign * 0.087, (y0 + y1) / 2, 1.35), (0.144, 0.40, 0.028), "Brass Edge", 0.006)
    returns.make()
    return entrance


def floor_bounce(scene, fixtures):
    # Repeat a single embedded diffuse falloff tile. It lights the side bay without new shader lights.
    u, v = np.meshgrid(np.linspace(-1, 1, 192), np.linspace(-1, 1, 192))
    distance = np.sqrt(u ** 2 + v ** 2)
    alpha = np.exp(-(2.8 * distance) ** 2) * np.clip((1 - distance) / 0.23, 0, 1)
    rgb = np.zeros((192, 192, 3), dtype=np.float32)
    rgb[:, :, :] = (0.83, 0.41, 0.13)
    image = packed_image("AR2 House | Shared warm bounce atlas", rgb, alpha * 0.34)
    material = pbr("AR2 House | Static warm spill", (0, 0, 0), 0.0, 1.0, 0.48)
    material.surface_render_method = "BLENDED"
    node = next(node for node in material.node_tree.nodes if node.type == "BSDF_PRINCIPLED")
    link = material.node_tree.nodes.new("ShaderNodeTexImage")
    link.image = image
    link.extension = "CLIP"
    material.node_tree.links.new(link.outputs["Color"], node.inputs["Emission Color"])
    material.node_tree.links.new(link.outputs["Alpha"], node.inputs["Alpha"])
    verts, quads = [], []
    for fixture in fixtures:
        x, y, _ = fixture["position"]
        z = 0.457 if abs(x) > 9.80 and y >= -10.5 else 0.008
        radius = 0.92 if z > 0.1 else 1.38
        index = len(verts)
        verts.extend([(x-radius, y-radius, z), (x+radius, y-radius, z),
                      (x+radius, y+radius, z), (x-radius, y+radius, z)])
        quads.append(list(range(index, index + 4)))
    mesh = bpy.data.meshes.new("AR2 House bounce atlas planes")
    mesh.from_pydata(verts, [], quads)
    uv = mesh.uv_layers.new(name="Repeated falloff tile")
    for loop in mesh.loops:
        uv.data[loop.index].uv = ((0, 0), (1, 0), (1, 1), (0, 1))[loop.index % 4]
    mesh.materials.append(material)
    obj = bpy.data.objects.new("AR2 Interior | Shared bounce cards", mesh)
    obj["lighting_channel"] = "house_bounce"
    obj["visual_only"] = True
    obj["ar2_web_only"] = True
    obj.hide_render = True
    scene.collection.children["Lounge"].objects.link(obj)


def separate_lighting(scene, fixtures):
    parent = scene.collection.children["Lighting"]
    channels = {name: collection(parent, name) for name in (
        "House practicals", "Stage spots", "Media spill", "Offline atmosphere", "Interior fixtures - offline bounce",
    )}
    for obj in list(parent.objects):
        channel = ("Stage spots" if obj.name.startswith("ART Show") else
                   "Media spill" if obj.name.startswith("ART LED") else
                   "Offline atmosphere" if obj.get("art_blender_only") or obj.data.type == "AREA" else
                   "House practicals")
        channels[channel].objects.link(obj)
        parent.objects.unlink(obj)
        obj["lighting_channel"] = channel
    for obj in scene.objects:
        if obj.name == "ART LED Display":
            obj["lighting_channel"] = "Media LED surface"
    for fixture in fixtures:
        name = "AR2 Interior fixture " + fixture["id"]
        lamp = bpy.data.lights.new(name, "POINT")
        lamp.energy = fixture["power"] * 2.9
        lamp.color = fixture.get("color", (1, 0.50, 0.21))
        lamp.shadow_soft_size = 0.17
        obj = bpy.data.objects.new(name, lamp)
        obj.location = fixture["position"]
        obj["ar2_offline_only"] = True
        obj["lighting_channel"] = "House interior lamp"
        channels["Interior fixtures - offline bounce"].objects.link(obj)
    floor_bounce(scene, fixtures)
    return {channel: sorted(obj.name for obj in group.objects) for channel, group in channels.items()}


def install_review_cameras(scene):
    group = collection(scene.collection, "AR2 Review Cameras")
    for key, (eye, target, hfov) in REVIEW_POSES.items():
        camera = bpy.data.cameras.new(key)
        camera.sensor_fit = "HORIZONTAL"
        camera.lens = camera.sensor_width / (2 * tan(radians(hfov) / 2))
        camera.clip_start, camera.clip_end = 0.07, 180
        obj = bpy.data.objects.new(key, camera)
        group.objects.link(obj)
        obj.location = eye
        obj.rotation_euler = (Vector(target) - Vector(eye)).to_track_quat("-Z", "Y").to_euler()
        obj["ar2_inspection"] = True


def inspect_fits(scene, plan):
    specs = {spec["id"]: spec for spec in plan["collision_boxes"] if spec["kind"] == "furniture"}
    result = {}
    for obj in scene.objects:
        identifier = obj.get("related_collision_id")
        if identifier not in specs:
            continue
        if identifier in result:
            raise RuntimeError(f"Duplicate fitted object {identifier}")
        points = [obj.matrix_world @ Vector(vertex) for vertex in obj.bound_box]
        minimum = [min(point[i] for point in points) for i in range(3)]
        maximum = [max(point[i] for point in points) for i in range(3)]
        bounds = specs[identifier]
        error = max(abs(a - b) for a, b in zip(minimum + maximum, bounds["min"] + bounds["max"]))
        if error > 0.04:
            raise RuntimeError(f"Furniture envelope {identifier} changed by {error}m")
        result[identifier] = {"object": obj.name, "min": minimum, "max": maximum, "error_m": error}
    if set(result) != set(specs):
        raise RuntimeError(f"Furniture coverage incomplete: {set(specs) - set(result)}")
    return result


def save_library(scene, output, extras):
    assets = set(extras)
    templates = {}
    for collection in scene.collection.children_recursive:
        if collection.name.startswith(("AR2 Lounge |", "AR2 Bar |", "AR2 Architecture |")):
            collection.asset_mark()
            collection.asset_data.description = "FIRST STAGE interior, scale in meters."
            assets.add(collection)
    wanted = ("SOFA", "TABLE", "LAMP", "PLANT", "STOOL")
    for obj in list(scene.objects):
        if obj.type != "MESH" or not obj.name.startswith("AR2 "):
            continue
        category = next((category for category in wanted if category in obj.data.name.upper()), None)
        if not category or obj.data.name in templates:
            continue
        copy = obj.copy()
        copy.name = f"AR2 Asset | {obj.data.name.removeprefix('AR2 ')}"
        copy.location, copy.rotation_euler = (0, 0, 0), (0, 0, 0)
        copy.asset_mark()
        copy.asset_data.description = f"Reusable {category.lower()} module."
        copy.use_fake_user = True
        templates[obj.data.name] = copy.name
        assets.add(copy)
    bpy.data.libraries.write(str(output), assets, path_remap="RELATIVE_ALL", compress=True)
    return sorted(obj.name for obj in assets)


def interior_web_gain(obj):
    # The bar and lounge now have their own lit shelves and lamps. Their broad front fill can be lower.
    return {"ART Lounge umbrella": 0.008, "ART Bar umbrella": 0.009}.get(obj.name, web_rig_gain(obj))


def export(scene, path):
    energies = {}
    collision = scene.collection.children["Collision"]
    collision.hide_viewport = False
    try:
        bpy.context.view_layer.update()
        for obj in scene.objects:
            obj.select_set(False)
        for obj in scene.objects:
            if obj.type != "EMPTY" and any(group.name == "GameplayMarkers" for group in obj.users_collection):
                continue
            if obj.get("art_blender_only"):
                continue
            if obj.type == "LIGHT":
                if obj.data.type not in {"POINT", "SPOT"} or obj.get("ar2_offline_only"):
                    continue
                energies[obj.data] = obj.data.energy
                obj.data.energy *= interior_web_gain(obj)
            obj.select_set(True)
        result = bpy.ops.export_scene.gltf(filepath=str(path), export_format="GLB", use_active_scene=True,
                                           use_selection=True, use_renderable=False, export_apply=True,
                                           export_cameras=True, export_extras=True, export_animations=False,
                                           export_lights=True)
    finally:
        collision.hide_viewport = True
        for light, energy in energies.items():
            light.energy = energy
    if result != {"FINISHED"}:
        raise RuntimeError("ART-02 GLB could not be exported")


def visual_signature(obj):
    return (obj.data.name, tuple(tuple(vertex.co) for vertex in obj.data.vertices),
            tuple(tuple(face.vertices) for face in obj.data.polygons),
            tuple(mat.name for mat in obj.data.materials), tuple(tuple(row) for row in obj.matrix_world))


def main(source, output):
    before = as_file_hash(source)
    bpy.ops.wm.open_mainfile(filepath=str(source), load_ui=True)
    scene = bpy.context.scene
    if scene.name != "WORLD-ART-01 Underground Club":
        raise RuntimeError("Expected the saved WORLD-ART-01 source")
    plan = json.loads((BASE / "club_plan.json").read_text(encoding="utf-8"))
    original = contract(scene)
    stage_meshes = {obj.name: visual_signature(obj)
                    for obj in scene.collection.children["Stage"].all_objects if obj.type == "MESH"}
    floor_meshes = {obj.name: visual_signature(obj) for obj in scene.collection.children["Architecture"].objects
                    if obj.type == "MESH" and any(text in obj.name for text in ("Dance floor", "Slab", "Floor Color Bounce"))}
    lounge = scene.collection.children["Lounge"]
    bar = scene.collection.children["Bar"]
    for obj in [*lounge.objects, *bar.objects]:
        if obj.name != "Side terrace edge lighting strips":
            bpy.data.objects.remove(obj, do_unlink=True)
    lounges = build_lounges(scene, plan)
    drinks_before = set(bpy.data.objects)
    bar_result = build_bar(scene, plan)
    drink_assets = [obj for obj in bpy.data.objects if obj not in drinks_before and obj.asset_data]
    make_portal(scene)
    light_groups = separate_lighting(scene, lounges["fixtures"])
    install_review_cameras(scene)
    bpy.context.view_layer.update()
    fits = inspect_fits(scene, plan)
    if contract(scene) != original or not all(
        key in scene.objects and value == visual_signature(scene.objects[key])
        for key, value in (stage_meshes | floor_meshes).items()
    ):
        raise RuntimeError("Original stage or traversal contract changed")
    scene.name = "WORLD-ART-02 Underground Club"
    scene.camera = scene.objects["REF-04"]
    scene.render.filepath = "//blender/ref-04.png"
    scene["ar2_lighting_modes_are_preview_data"] = True
    asset_names = save_library(scene, output / "interior_asset_library.blend", drink_assets)
    bpy.context.preferences.filepaths.save_version = 0
    art_blend = output / "underground_club_art02.blend"
    if art_blend.resolve() == source.resolve():
        raise RuntimeError("ART-02 cannot overwrite ART-01")
    bpy.ops.wm.save_as_mainfile(filepath=str(art_blend), compress=True)
    export(scene, output / "underground_club_art02.glb")
    if as_file_hash(source) != before:
        raise RuntimeError("ART-01 base was modified")

    modes = {"LOUNGE": {"house": 1.0, "show": 0.16, "media": 0.14},
             "PRE-SHOW": {"house": 0.78, "show": 0.55, "media": 0.68},
             "LIVE": {"house": 0.60, "show": 1.0, "media": 1.0},
             "AFTER-SHOW": {"house": 0.95, "show": 0.23, "media": 0.18}}
    manifest = {"art01_source_sha256": before, "protected_object_count": len(original),
                "preserved_stage_meshes": sorted(stage_meshes), "preserved_floor_meshes": sorted(floor_meshes), "furniture_fits": fits,
                "assets": asset_names, "bar": bar_result, "light_groups": light_groups,
                "mode_profiles": modes, "mode_profiles_linked_to_service": False,
                "media_surface": "ART LED Display", "interior_bounce": "AR2 Interior | Shared bounce cards",
                "web_house_fill_gain": {"ART Lounge umbrella": 0.008, "ART Bar umbrella": 0.009}}
    (output / "interior-manifest.json").write_text(json.dumps(manifest, indent=2, ensure_ascii=False) + "\n", encoding="utf-8")
    print(f"AR2_READY protected={len(original)} fits={len(fits)} stage={len(stage_meshes)} assets={len(asset_names)}", flush=True)


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--output", type=Path, default=ROOT)
    parser.add_argument("--source", type=Path, default=ART / "underground_club_art.blend")
    settings = parser.parse_args(sys.argv[sys.argv.index("--") + 1:] if "--" in sys.argv else [])
    settings.output.mkdir(parents=True, exist_ok=True)
    main(settings.source.resolve(), settings.output.resolve())
