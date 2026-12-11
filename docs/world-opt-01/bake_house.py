"""Bake the ART-02 house lights to a secondary-UV atlas without rewriting the source."""

import argparse
from collections import Counter
import hashlib
import json
import math
from pathlib import Path
import struct
import sys
import tempfile

import bpy
from mathutils import Matrix, Quaternion, Vector
import numpy as np


ROOT = Path(__file__).resolve().parent
SOURCE = ROOT.parent / "world-art-02"
ATLAS = "house-lightmap.png"
OPTIMIZED_GLB = "underground_club_baked.glb"
STATIC_LOUNGE_ITEMS = {"AR2 FrontLoungeEnd", "AR2 FrontLoungeRear", "AR2 Front Oval Coffee Table"}
UV_NAME = "WORLD-OPT House Atlas"
POINT_NAMES = {"ART Lounge umbrella", "ART Bar umbrella"}
POINT_PREFIXES = ("ART Column wash ", "ART Entry wash ")
TYPES = {"SCALAR": 1, "VEC2": 2, "VEC3": 3, "VEC4": 4}
DTYPES = {5120: "i1", 5121: "u1", 5122: "<i2", 5123: "<u2", 5125: "<u4", 5126: "<f4"}
AXES = np.array(((1.0, 0, 0), (0, 0, -1.0), (0, 1.0, 0)))


def digest(path):
    return hashlib.sha256(path.read_bytes()).hexdigest()


class Glb:
    def __init__(self, path):
        source = path.read_bytes()
        magic, version, total = struct.unpack_from("<4sII", source)
        if magic != b"glTF" or version != 2 or total != len(source):
            raise ValueError("Expected GLB 2.0 with its embedded buffer")
        size, chunk = struct.unpack_from("<I4s", source, 12)
        if chunk != b"JSON":
            raise ValueError("Missing GLB JSON chunk")
        self.model = json.loads(source[20:20 + size])
        bin_size, chunk = struct.unpack_from("<I4s", source, 20 + size)
        if chunk != b"BIN\x00":
            raise ValueError("Missing GLB binary chunk")
        self.data = bytearray(source[28 + size:28 + size + bin_size])
        self.original_data_size = len(self.data)

    def read(self, index):
        accessor = self.model["accessors"][index]
        view = self.model["bufferViews"][accessor["bufferView"]]
        offset = view.get("byteOffset", 0) + accessor.get("byteOffset", 0)
        dtype = np.dtype(DTYPES[accessor["componentType"]])
        columns = TYPES[accessor["type"]]
        stride = view.get("byteStride", columns * dtype.itemsize)
        return np.ndarray((accessor["count"], columns), dtype=dtype, buffer=self.data,
                          offset=offset, strides=(stride, dtype.itemsize)).copy()

    def append(self, values, component_type, kind, target, original=None):
        values = np.ascontiguousarray(values, dtype=DTYPES[component_type])
        self.data.extend(b"\0" * (-len(self.data) % 4))
        view_index = len(self.model["bufferViews"])
        self.model["bufferViews"].append({
            "buffer": 0, "byteOffset": len(self.data), "byteLength": values.nbytes, "target": target,
        })
        self.data.extend(values.tobytes())
        accessor = {"bufferView": view_index, "componentType": component_type,
                    "count": len(values), "type": kind}
        if original:
            for key in ("normalized", "min", "max"):
                if key in original:
                    accessor[key] = original[key]
        self.model["accessors"].append(accessor)
        return len(self.model["accessors"]) - 1

    def write(self, path):
        self.data.extend(b"\0" * (-len(self.data) % 4))
        self.model["buffers"][0]["byteLength"] = len(self.data)
        body = json.dumps(self.model, separators=(",", ":"), ensure_ascii=False).encode()
        body += b" " * (-len(body) % 4)
        header = struct.pack("<4sII", b"glTF", 2, len(body) + len(self.data) + 28)
        path.write_bytes(header + struct.pack("<I4s", len(body), b"JSON") + body
                         + struct.pack("<I4s", len(self.data), b"BIN\x00") + self.data)


def node_pose(node):
    if "matrix" in node:
        return Matrix(np.asarray(node["matrix"]).reshape((4, 4)).T.tolist())
    x, y, z, w = node.get("rotation", (0, 0, 0, 1))
    return Matrix.LocRotScale(Vector(node.get("translation", (0, 0, 0))),
                              Quaternion((w, x, y, z)), Vector(node.get("scale", (1, 1, 1))))


def world_nodes(model):
    def walk(index, parent):
        node = model["nodes"][index]
        transform = parent @ node_pose(node)
        yield index, node, transform
        for child in node.get("children", []):
            yield from walk(child, transform)
    for index in model["scenes"][model.get("scene", 0)]["nodes"]:
        yield from walk(index, Matrix.Identity(4))


def receiver_zone(name):
    if name.startswith(("Solid_EastColumn", "Solid_WestColumn")):
        return "columns"
    if name.startswith(("Solid_Portal", "Solid_Facade", "Ceiling_Facade")):
        return "entry"
    if name in {"Walk_Main", "Dance floor perimeter inlay"}:
        return "floor"
    if name.startswith(("Walk_EastStep", "Walk_WestStep")):
        return "stairs"
    if name.startswith(("Walk_East", "Walk_West", "Solid_OuterEast", "Solid_OuterWest", "Ceiling_OuterEast_cap", "Ceiling_OuterWest_cap")) or name in STATIC_LOUNGE_ITEMS:
        return "lounge"
    if name.startswith("AR2 Bar | Stool ") or name in {"AR2 Bar | Counter cabinet and stone worktop", "AR2 Bar | Framed back-bar cabinets and shelves"}:
        return "bar"
    return None


def source_light_nodes(model):
    lights = model["extensions"]["KHR_lights_punctual"]["lights"]
    entries = []
    for _, node, matrix in world_nodes(model):
        light = node.get("extensions", {}).get("KHR_lights_punctual", {}).get("light")
        if light is None:
            continue
        name = node["name"]
        if name in POINT_NAMES or name.startswith(POINT_PREFIXES):
            definition = lights[light]
            if definition["type"] != "point":
                raise ValueError(f"Expected static point lamp {name}")
            entries.append({
                "name": name, "type": "point", "webCandela": definition["intensity"],
                "position": list(matrix.translation), "range": definition.get("range"),
            })
    if len(entries) != 12:
        raise ValueError(f"Unexpected ART-02 house point lights: {len(entries)}")
    return entries


def transform_vertices(positions, matrix):
    affine = np.asarray(matrix, dtype=np.float64)
    return (positions @ affine[:3, :3].T + affine[:3, 3]) @ AXES.T


def assemble_receivers(glb, scene, zone_for=receiver_zone, *, uv_margin=0.0025):
    usage = Counter(node.get("mesh") for _, node, _ in world_nodes(glb.model))
    baked_names = {}
    material_names = [entry["name"] for entry in glb.model["materials"]]
    verts, normals, faces = [], [], []
    face_material, face_uv, primitives = [], [], []
    for _, node, matrix in world_nodes(glb.model):
        name = node.get("name", "")
        zone = zone_for(name)
        if zone is None or "mesh" not in node:
            continue
        if usage[node["mesh"]] != 1:
            raise ValueError(f"Receiver {name} references a shared GLB mesh")
        baked_names[name] = zone
        for primitive in glb.model["meshes"][node["mesh"]]["primitives"]:
            attrs = primitive["attributes"]
            positions = transform_vertices(glb.read(attrs["POSITION"]), matrix)
            normal_transform = np.asarray(matrix.to_3x3().inverted().transposed(), dtype=np.float64)
            directions = glb.read(attrs["NORMAL"]) @ normal_transform.T @ AXES.T
            directions /= np.linalg.norm(directions, axis=1)[:, None]
            vertices = np.arange(len(positions)) if "indices" not in primitive else glb.read(primitive["indices"]).ravel()
            direction_uv = glb.read(attrs["TEXCOORD_0"]) if "TEXCOORD_0" in attrs else np.zeros((len(positions), 2))
            if primitive.get("mode", 4) != 4:
                raise ValueError(f"Non-triangle receivers are unsupported: {name}")
            offset = len(verts)
            triangles = vertices.reshape((-1, 3)).astype(np.int64, copy=False)
            primitives.append((primitive, len(faces), triangles, len(positions)))
            verts.extend(positions.tolist())
            normals.extend(directions.tolist())
            faces.extend((triangles + offset).tolist())
            face_material.extend([material_names[primitive["material"]]] * len(triangles))
            face_uv.extend(direction_uv[vertices].tolist())
    mesh = bpy.data.meshes.new("WORLD-OPT immutable GLB receiver triangles")
    mesh.from_pydata(verts, [], faces)
    mesh.update()
    obj = bpy.data.objects.new(mesh.name, mesh)
    scene.collection.objects.link(obj)
    object_materials = {}
    for name in dict.fromkeys(face_material):
        material = bpy.data.materials.get(name)
        if material is None:
            raise ValueError(f"Missing saved ART-02 material: {name}")
        object_materials[name] = material.copy()
        mesh.materials.append(object_materials[name])
    slots = {name: index for index, name in enumerate(object_materials)}
    for polygon, material_name in zip(mesh.polygons, face_material):
        polygon.material_index = slots[material_name]
        polygon.use_smooth = True
    primary = mesh.uv_layers.new(name="UVMap")
    primary.active_render = True
    for loop, uv in zip(primary.uv, face_uv):
        loop.vector = (uv[0], 1.0 - uv[1])
    mesh.normals_split_custom_set_from_vertices(normals)
    secondary = mesh.uv_layers.new(name=UV_NAME)
    mesh.uv_layers.active = secondary
    for source in scene.objects:
        source.select_set(False)
        if source.name in baked_names:
            source.hide_render = True
            source.hide_set(True)
    obj.select_set(True)
    bpy.context.view_layer.objects.active = obj
    bpy.ops.object.mode_set(mode="EDIT")
    bpy.ops.mesh.select_all(action="SELECT")
    if bpy.ops.uv.smart_project(angle_limit=1.0471976, island_margin=uv_margin, margin_method="FRACTION") != {"FINISHED"}:
        raise RuntimeError("Unable to pack UVs for the house atlas")
    bpy.ops.object.mode_set(mode="OBJECT")
    for uv in secondary.uv:
        uv.vector = (0.006 + uv.vector.x * 0.988, 0.006 + uv.vector.y * 0.988)
    return obj, primitives, baked_names


def add_uv_attributes(glb, obj, primitives):
    mesh, added_vertices = obj.data, 0
    layer = mesh.uv_layers[UV_NAME].uv
    for primitive, start_face, triangles, vertex_count in primitives:
        uv_values = [(0.001, 0.999)] * vertex_count
        gathered = {}
        source_indexes = list(range(vertex_count))
        remapped = []
        for offset, triangle in enumerate(triangles):
            polygon = mesh.polygons[start_face + offset]
            for old_index, loop in zip(triangle, polygon.loop_indices):
                normal_uv = layer[loop].vector
                coordinate = (round(normal_uv.x, 7), round(1.0 - normal_uv.y, 7))
                uv_variants = gathered.setdefault(int(old_index), {})
                if not uv_variants:
                    uv_variants[coordinate] = int(old_index)
                    uv_values[old_index] = coordinate
                elif coordinate not in uv_variants:
                    uv_variants[coordinate] = len(source_indexes)
                    source_indexes.append(int(old_index))
                    uv_values.append(coordinate)
                remapped.append(uv_variants[coordinate])
        attributes = primitive["attributes"]
        if "TEXCOORD_1" in attributes:
            raise ValueError("ART-02 receiver already has a second UV set")
        if len(source_indexes) != vertex_count:
            added_vertices += len(source_indexes) - vertex_count
            for semantic, index in list(attributes.items()):
                original = glb.model["accessors"][index]
                values = glb.read(index)[source_indexes]
                attributes[semantic] = glb.append(values, original["componentType"], original["type"], 34962, original)
            index_type = 5123 if len(source_indexes) <= 65536 else 5125
            primitive["indices"] = glb.append(remapped, index_type, "SCALAR", 34963)
        attributes["TEXCOORD_1"] = glb.append(uv_values, 5126, "VEC2", 34962)
    return added_vertices


def image_values(image):
    width, height = image.size
    samples = np.empty(width * height * 4, dtype=np.float32)
    image.pixels.foreach_get(samples)
    return samples.reshape((height, width, 4))


def bake_light(scene, obj, lights, resolution, samples, threads, *, direct=True):
    scene.render.engine = "CYCLES"
    scene.cycles.device = "CPU"
    scene.cycles.samples = samples
    scene.cycles.max_bounces = 4
    scene.cycles.diffuse_bounces = 2
    scene.cycles.use_denoising = True
    scene.cycles.sample_clamp_direct = 16.0
    scene.cycles.sample_clamp_indirect = 2.0
    scene.cycles.caustics_reflective = False
    scene.cycles.caustics_refractive = False
    scene.render.threads_mode = "FIXED"
    scene.render.threads = threads
    scene.render.bake.target = "IMAGE_TEXTURES"
    scene.render.bake.use_pass_direct = direct
    scene.render.bake.use_pass_indirect = True
    scene.render.bake.use_pass_color = False
    scene.render.bake.margin = max(2, resolution // 512)
    scene.render.bake.margin_type = "EXTEND"
    static_names = {light["name"] for light in lights}
    visibility, strength, emission_inputs = {}, [], []
    for candidate in scene.objects:
        if candidate.type == "LIGHT" or candidate.get("art_blender_only") or candidate.get("ar2_web_only"):
            visibility[candidate] = candidate.hide_render
            if candidate.type == "LIGHT":
                candidate.hide_render = candidate.name not in static_names
            else:
                candidate.hide_render = True
    for tree in [*(mat.node_tree for mat in bpy.data.materials if mat.use_nodes), scene.world.node_tree]:
        if tree is None:
            continue
        for node in tree.nodes:
            if node.type not in {"BSDF_PRINCIPLED", "EMISSION", "BACKGROUND"}:
                continue
            socket = node.inputs["Emission Strength"] if node.type == "BSDF_PRINCIPLED" else node.inputs["Strength"]
            strength.append((socket, socket.default_value))
            for link in list(socket.links):
                emission_inputs.append((tree, socket, link.from_socket))
                tree.links.remove(link)
            socket.default_value = 0
    image = bpy.data.images.new("WORLD-OPT Cycles house diffuse linear", width=resolution, height=resolution,
                                alpha=True, float_buffer=True)
    image.colorspace_settings.name = "Non-Color"
    active_nodes = []
    for material in obj.data.materials:
        nodes = material.node_tree.nodes
        texture = nodes.new("ShaderNodeTexImage")
        texture.image = image
        nodes.active = texture
        active_nodes.append((nodes, texture))
    print(f"WORLD_OPT_BAKE {resolution}x{resolution} samples={samples} surfaces={len(obj.data.polygons)} lights={len(lights)} direct={direct}", flush=True)
    try:
        status = bpy.ops.object.bake(type="DIFFUSE", uv_layer=UV_NAME)
        if status != {"FINISHED"}:
            raise RuntimeError(f"Cycles diffuse bake failed: {status}")
        return image
    finally:
        for tree, socket, source in emission_inputs:
            tree.links.new(source, socket)
        for socket, value in strength:
            socket.default_value = value
        for candidate, hidden in visibility.items():
            candidate.hide_render = hidden
        for nodes, texture in active_nodes:
            nodes.remove(texture)


def linear_to_srgb(values):
    return np.where(values <= 0.0031308, 12.92 * values, 1.055 * np.power(values, 1 / 2.4) - 0.055)


def filter_isolated_peaks(rgb, occupied):
    """Suppress isolated path-tracing spikes while retaining supported highlights and hue."""
    luma = rgb @ np.asarray((0.2126, 0.7152, 0.0722), dtype=np.float32)
    padded = np.pad(luma, 2, mode="edge")
    height, width = luma.shape
    nearby = [
        padded[dy:dy + height, dx:dx + width]
        for dy in range(5) for dx in range(5) if (dy, dx) != (2, 2)
    ]
    similar = np.zeros_like(luma, dtype=np.uint8)
    for neighbor in nearby:
        similar += neighbor >= 0.42 * luma
    ring = np.stack([
        padded[dy:dy + height, dx:dx + width]
        for dy in range(1, 4) for dx in range(1, 4) if (dy, dx) != (2, 2)
    ])
    quartile = np.partition(ring, 5, axis=0)[5]
    marked = occupied & (luma > 0.09) & (similar < 3) & (luma > 1.9 * quartile + 0.055)
    rgb[marked] *= np.maximum(0.0, quartile[marked] / luma[marked])[:, None]
    return int(marked.sum())


def write_atlas(image, target, keep_exr=False):
    data = image_values(image)
    rgb = np.nan_to_num(data[:, :, :3], nan=0.0, posinf=0.0, neginf=0.0).clip(0)
    occupied = data[:, :, 3] > 0.9
    filtered = filter_isolated_peaks(rgb, occupied)
    samples = rgb[occupied]
    if not len(samples) or not np.any(samples > 0):
        raise RuntimeError("House bake contains no usable covered irradiance samples")
    upper = float(np.percentile(samples, 99.93))
    scale = max(0.01, upper * 1.1)
    data[:, :, :3] = linear_to_srgb(np.minimum(rgb / scale, 1.0))
    data[:, :, 3] = 1
    width, height = image.size
    atlas = bpy.data.images.new("WORLD-OPT house atlas encoded", width=width, height=height, alpha=False)
    atlas.colorspace_settings.name = "Non-Color"
    atlas.pixels.foreach_set(data.ravel())
    atlas.file_format = "PNG"
    atlas.filepath_raw = str(target)
    atlas.save()
    if keep_exr:
        image.file_format = "OPEN_EXR"
        image.filepath_raw = str(target.with_name("house-lightmap-source.exr"))
        image.save()
    lum = samples @ np.asarray([0.2126, 0.7152, 0.0722])
    return scale, {
        "coveredPixels": int(occupied.sum()), "coveredFraction": float(occupied.mean()),
        "linearLumaMedian": float(np.median(lum)), "linearLumaP95": float(np.percentile(lum, 95)),
        "linearLumaMax": float(lum.max()), "clippedChannelFraction": float((samples > scale).mean()),
        "isolatedPeakPixelsFiltered": filtered,
    }


def mix_irradiance(direct_and_indirect, indirect, weight):
    baked = image_values(direct_and_indirect)
    supplemental = image_values(indirect)
    baked[:, :, :3] += weight * supplemental[:, :, :3]
    baked[:, :, 3] = np.maximum(baked[:, :, 3], supplemental[:, :, 3])
    width, height = direct_and_indirect.size
    image = bpy.data.images.new("WORLD-OPT combined house diffuse linear", width=width, height=height,
                                alpha=True, float_buffer=True)
    image.colorspace_settings.name = "Non-Color"
    image.pixels.foreach_set(baked.ravel())
    return image


def install_preview(scene, obj, atlas_path, scale, light_names):
    image = bpy.data.images.load(str(atlas_path), check_existing=False)
    image.colorspace_settings.name = "sRGB"
    image.pack()
    image.filepath = "//packed-house-ten-light-preview.png"
    for material in obj.data.materials:
        tree = material.node_tree
        shader = next(node for node in tree.nodes if node.type == "BSDF_PRINCIPLED")
        output = next(node for node in tree.nodes if node.type == "OUTPUT_MATERIAL")
        original = output.inputs["Surface"].links[0].from_socket
        uv = tree.nodes.new("ShaderNodeUVMap")
        uv.uv_map = UV_NAME
        texture = tree.nodes.new("ShaderNodeTexImage")
        texture.image = image
        texture.extension = "EXTEND"
        tint = tree.nodes.new("ShaderNodeMixRGB")
        tint.blend_type = "MULTIPLY"
        tint.inputs[0].default_value = 1
        base = shader.inputs["Base Color"]
        if base.is_linked:
            tree.links.new(base.links[0].from_socket, tint.inputs[1])
        else:
            tint.inputs[1].default_value = base.default_value
        glow = tree.nodes.new("ShaderNodeEmission")
        glow.name = "WORLD-OPT House Bake Strength"
        glow.inputs["Strength"].default_value = scale * (1 - shader.inputs["Metallic"].default_value)
        combine = tree.nodes.new("ShaderNodeAddShader")
        tree.links.new(uv.outputs["UV"], texture.inputs["Vector"])
        tree.links.new(texture.outputs["Color"], tint.inputs[2])
        tree.links.new(tint.outputs[0], glow.inputs["Color"])
        tree.links.new(original, combine.inputs[0])
        tree.links.new(glow.outputs["Emission"], combine.inputs[1])
        tree.links.new(combine.outputs[0], output.inputs["Surface"])
        material["wo_baked_emission"] = glow.inputs["Strength"].default_value
    for name in light_names:
        scene.objects[name].hide_render = True
    scene["wo_static_lights"] = light_names
    scene["wo_preview_umbrella_indirect"] = "Live Cycles umbrella lighting is retained; the packed preview only replaces ten lights."
    scene.name = "WORLD-OPT-01 Baked House Preview"


def render_previews(scene, output, width, samples, threads, camera_names):
    scene.render.resolution_x = width
    scene.render.resolution_y = round(9 * width / 16)
    scene.render.resolution_percentage = 100
    scene.render.image_settings.file_format = "PNG"
    scene.render.threads_mode = "FIXED"
    scene.render.threads = threads
    scene.cycles.samples = samples
    scene.cycles.use_denoising = True
    for state in ("before", "after"):
        baked = state == "after"
        for name in scene["wo_static_lights"]:
            scene.objects[name].hide_render = baked
        for material in bpy.data.materials:
            if "wo_baked_emission" in material:
                node = material.node_tree.nodes["WORLD-OPT House Bake Strength"]
                node.inputs["Strength"].default_value = material["wo_baked_emission"] if baked else 0
        for name in camera_names:
            scene.camera = scene.objects[name]
            path = output / f"{name.lower()}-{state}.png"
            scene.render.filepath = str(path)
            if bpy.ops.render.render(write_still=True) != {"FINISHED"} or not path.is_file():
                raise RuntimeError(f"Failed to render review camera {name}: {state}")
            print(f"WORLD_OPT_REVIEW {path}", flush=True)


def bake_outputs(args):
    source_blend = args.source_blend.resolve()
    source_glb = args.source_glb.resolve()
    before = {"blend": digest(source_blend), "glb": digest(source_glb)}
    bpy.ops.wm.open_mainfile(filepath=str(source_blend), load_ui=False)
    scene = bpy.context.scene
    if scene.name != "WORLD-ART-02 Underground Club":
        raise RuntimeError("Expected the saved ART-02 source scene")
    model = Glb(source_glb)
    lights = source_light_nodes(model.model)
    replaced = [light for light in lights if light["name"] not in POINT_NAMES]
    retained = [light for light in lights if light["name"] in POINT_NAMES]
    receiver, primitives, receivers = assemble_receivers(model, scene)
    duplicates = add_uv_attributes(model, receiver, primitives)
    house = bake_light(scene, receiver, replaced, args.resolution, args.samples, args.threads)
    umbrella = bake_light(scene, receiver, retained, args.resolution, args.samples, args.threads, direct=False)
    combined = mix_irradiance(house, umbrella, args.umbrella_indirect_gain)
    scale, measurements = write_atlas(combined, args.output / ATLAS, args.keep_exr)
    model.write(args.output / OPTIMIZED_GLB)
    optimized = Glb(args.output / OPTIMIZED_GLB)
    if optimized.data[:model.original_data_size] != Glb(source_glb).data:
        raise RuntimeError("Existing ART-02 GLB binary payload changed")
    remaining = len(model.model["extensions"]["KHR_lights_punctual"]["lights"]) - len(replaced)
    report = {
        "atlas": ATLAS, "optimizedGlb": OPTIMIZED_GLB, "atlasIntensity": math.pi * scale * args.web_gain,
        "receiverNodes": sorted(receivers), "replacedLights": sorted(light["name"] for light in replaced),
        "indirectRealtimeLights": sorted(light["name"] for light in retained),
        "indirectRealtimeLightWeight": args.umbrella_indirect_gain,
        "receiverZones": dict(Counter(receivers.values())), "lightDetails": lights,
        "remainingRealtimeLights": remaining, "sourceSha256": before,
        "atlasSize": [args.resolution] * 2, "samples": args.samples, "primitiveCount": len(primitives),
        "receiverTriangles": len(receiver.data.polygons), "duplicatedSeamVertices": duplicates,
        "linearRadianceScale": scale, "webGain": args.web_gain,
        "staticOnlyDiffuse": "Cycles direct and indirect, material color excluded",
        "directSampleClamp": 16.0, "indirectSampleClamp": 2.0, "specularCaustics": False,
        "glbOriginalBinaryUnchanged": True, "preservedSource": True, **measurements,
    }
    if before != {"blend": digest(source_blend), "glb": digest(source_glb)}:
        raise RuntimeError("ART-02 source changed during bake")
    (args.output / "house-bake.json").write_text(json.dumps(report, indent=2) + "\n", encoding="utf-8")
    print("WORLD_OPT_ATLAS_READY", json.dumps({"intensity": report["atlasIntensity"], "receivers": len(receivers), **measurements}), flush=True)
    with tempfile.TemporaryDirectory(prefix="wo-preview-", dir=args.output) as temporary:
        folder = Path(temporary).resolve()
        if not folder.is_relative_to(args.output):
            raise RuntimeError("Preview cache is outside the output directory")
        preview_atlas = folder / "ten-light-preview.png"
        preview_scale, _ = write_atlas(house, preview_atlas)
        install_preview(scene, receiver, preview_atlas, preview_scale, report["replacedLights"])
    bpy.context.preferences.filepaths.save_version = 0
    bpy.ops.wm.save_as_mainfile(filepath=str(args.output / "house-bake-preview.blend"), compress=True)
    if args.render:
        render_previews(scene, args.output, args.width, args.preview_samples, args.threads, args.cameras)


def parse_args():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--source-blend", type=Path, default=SOURCE / "underground_club_art02.blend")
    parser.add_argument("--source-glb", type=Path, default=SOURCE / "underground_club_art02.glb")
    parser.add_argument("--output", type=Path, default=ROOT)
    parser.add_argument("--resolution", type=int, default=1024)
    parser.add_argument("--samples", type=int, default=16)
    parser.add_argument("--threads", type=int, default=4)
    parser.add_argument("--width", type=int, default=720)
    parser.add_argument("--preview-samples", type=int, default=10)
    parser.add_argument("--web-gain", type=float, default=1.0)
    parser.add_argument("--umbrella-indirect-gain", type=float, default=0.6)
    parser.add_argument("--cameras", nargs="+", default=("AR2-Bar", "AR2-Terraces", "REF-05"))
    parser.add_argument("--keep-exr", action="store_true")
    parser.add_argument("--render", action="store_true")
    parser.add_argument("--preview-only", action="store_true")
    return parser.parse_args(sys.argv[sys.argv.index("--") + 1:] if "--" in sys.argv else [])


if __name__ == "__main__":
    if not bpy.app.background:
        raise RuntimeError("Run the house bake in an independent Blender background process")
    args = parse_args()
    args.output = args.output.resolve()
    args.output.mkdir(parents=True, exist_ok=True)
    if args.preview_only:
        bpy.ops.wm.open_mainfile(filepath=str(args.output / "house-bake-preview.blend"), load_ui=False)
        render_previews(bpy.context.scene, args.output, args.width, args.preview_samples, args.threads, args.cameras)
    else:
        bake_outputs(args)
