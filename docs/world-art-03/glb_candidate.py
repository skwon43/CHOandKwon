"""Preserve baked GLB records while replacing selected Blender-exported furniture."""

import copy
import json
import struct


class GLB:
    def __init__(self, path):
        data = path.read_bytes()
        magic, version, length, json_size, json_type = struct.unpack_from("<4sIIII", data)
        if (magic, version, length, json_type) != (b"glTF", 2, len(data), 0x4E4F534A):
            raise ValueError(f"Invalid binary glTF: {path}")
        self.doc = json.loads(data[20:20 + json_size])
        start = 20 + json_size
        bin_size, bin_type = struct.unpack_from("<II", data, start)
        if bin_type != 0x004E4942 or start + 8 + bin_size != len(data):
            raise ValueError(f"Invalid binary buffer: {path}")
        self.data = bytearray(data[start + 8:])

    def write(self, path):
        self.doc["buffers"][0]["byteLength"] = len(self.data)
        payload = json.dumps(self.doc, ensure_ascii=False, separators=(",", ":")).encode("utf-8")
        payload += b" " * (-len(payload) % 4)
        self.data.extend(b"\0" * (-len(self.data) % 4))
        path.write_bytes(
            struct.pack("<4sIIII", b"glTF", 2, 28 + len(payload) + len(self.data), len(payload), 0x4E4F534A)
            + payload + struct.pack("<II", len(self.data), 0x004E4942) + self.data
        )


def texture_indices(value, remap):
    for key, item in value.items():
        if isinstance(item, dict):
            if key.lower().endswith("texture") and "index" in item:
                item["index"] = remap(item["index"])
            else:
                texture_indices(item, remap)


def primitive_indices(primitive, accessor, material):
    for semantic, index in primitive["attributes"].items():
        primitive["attributes"][semantic] = accessor(index)
    if "indices" in primitive:
        primitive["indices"] = accessor(primitive["indices"])
    if "material" in primitive:
        primitive["material"] = material(primitive["material"])


def copy_meshes(source, target):
    source_doc, target_doc = source.doc, target.doc
    offset = len(target.data)
    target.data.extend(source.data)
    starts = {key: len(target_doc.setdefault(key, [])) for key in (
        "bufferViews", "accessors", "samplers", "images", "textures", "materials", "meshes",
    )}
    for key in starts:
        target_doc[key].extend(copy.deepcopy(source_doc.get(key, [])))
    for view in target_doc["bufferViews"][starts["bufferViews"]:]:
        view["byteOffset"] = view.get("byteOffset", 0) + offset
    for accessor in target_doc["accessors"][starts["accessors"]:]:
        accessor["bufferView"] += starts["bufferViews"]
    for image in target_doc["images"][starts["images"]:]:
        image["bufferView"] += starts["bufferViews"]
    for texture in target_doc["textures"][starts["textures"]:]:
        for field, key in (("sampler", "samplers"), ("source", "images")):
            if field in texture:
                texture[field] += starts[key]
    for material in target_doc["materials"][starts["materials"]:]:
        texture_indices(material, lambda index: starts["textures"] + index)
    for mesh in target_doc["meshes"][starts["meshes"]:]:
        for primitive in mesh["primitives"]:
            primitive_indices(primitive, lambda index: starts["accessors"] + index,
                              lambda index: starts["materials"] + index)
    return starts["meshes"]


def compact(glb):
    """Discard replaced binary assets without changing retained vertex or image bytes."""
    old = {key: glb.doc.get(key, []) for key in (
        "bufferViews", "accessors", "samplers", "images", "textures", "materials", "meshes",
    )}
    old_data = glb.data
    glb.data = bytearray()
    seen = {key: {} for key in old}
    glb.doc.update({key: [] for key in old})

    def take(key, index):
        if index in seen[key]:
            return seen[key][index]
        value = old[key][index]
        if key == "meshes":
            for primitive in value["primitives"]:
                primitive_indices(primitive, lambda i: take("accessors", i), lambda i: take("materials", i))
        elif key == "materials":
            texture_indices(value, lambda i: take("textures", i))
        elif key == "textures":
            for field, group in (("sampler", "samplers"), ("source", "images")):
                if field in value:
                    value[field] = take(group, value[field])
        elif key in {"images", "accessors"}:
            value["bufferView"] = take("bufferViews", value["bufferView"])
        elif key == "bufferViews":
            offset = value.get("byteOffset", 0)
            length = value["byteLength"]
            glb.data.extend(b"\0" * (-len(glb.data) % 4))
            value["byteOffset"] = len(glb.data)
            glb.data.extend(old_data[offset:offset + length])
        new_index = len(glb.doc[key])
        seen[key][index] = new_index
        glb.doc[key].append(value)
        return new_index

    for node in glb.doc["nodes"]:
        if "mesh" in node:
            node["mesh"] = take("meshes", node["mesh"])


def gltf_bounds(spec):
    lo, hi = spec["min"], spec["max"]
    return (lo[0], lo[2], -hi[1]), (hi[0], hi[2], -lo[1])


def assemble(base, delta, adjustments, changed_bounds, additional_bounds):
    mesh_start = copy_meshes(delta, base)
    names = {node["name"]: node for node in base.doc["nodes"]}
    replaced = set()
    for authored in delta.doc["nodes"]:
        node = copy.deepcopy(authored)
        name = node["name"]
        node["mesh"] += mesh_start
        if name in names:
            original = names[name]
            node["extras"] = {**node.get("extras", {}), **original.get("extras", {})}
            original.clear()
            original.update(node)
            replaced.add(name)
        else:
            base.doc["scenes"][base.doc.get("scene", 0)]["nodes"].append(len(base.doc["nodes"]))
            base.doc["nodes"].append(node)
            names[name] = node

    for name, change in adjustments.items():
        if name not in names and "controlId" not in change:
            # Only some table bays have a plant.
            continue
        node = names[name]
        if "translation" in change:
            node["translation"] = change["translation"]
        if "extras" in change:
            node.setdefault("extras", {}).update(change["extras"])
        if "shift" in change:
            node["translation"] = [a + b for a, b in zip(node.get("translation", [0, 0, 0]), change["shift"])]
        if "controlId" in change:
            node.setdefault("extras", {})["objectId"] = change["controlId"]

    bounds_changes = list(changed_bounds)
    if additional_bounds is not None:
        bounds_changes.append(additional_bounds)
    for before, after in bounds_changes:
        node = names["Collider_" + before["id"]]
        if before["id"] != after["id"]:
            node = copy.deepcopy(node)
            for transform in ("translation", "rotation", "scale", "matrix"):
                node.pop(transform, None)
            node["name"] = "Collider_" + after["id"]
            node["extras"] = {"collision_id": after["id"], "plan_id": after["id"], "kind": after["kind"]}
            base.doc["scenes"][base.doc.get("scene", 0)]["nodes"].append(len(base.doc["nodes"]))
            base.doc["nodes"].append(node)
        if any(key in node for key in ("translation", "rotation", "scale", "matrix")):
            raise ValueError(f"Unexpected inherited collider transform: {before['id']}")
        old_lo, old_hi = gltf_bounds(before)
        new_lo, new_hi = gltf_bounds(after)
        scale = [(d - c) / (b - a) for a, b, c, d in zip(old_lo, old_hi, new_lo, new_hi)]
        node["scale"] = scale
        node["translation"] = [b - a * s for a, b, s in zip(old_lo, new_lo, scale)]

    base.doc["extensionsUsed"] = sorted(set(base.doc.get("extensionsUsed", [])) | set(delta.doc.get("extensionsUsed", [])))
    base.doc["asset"]["generator"] = "Blender glTF + SUBLEVEL 01 ART-03 asset splice"
    compact(base)
    return base, replaced
