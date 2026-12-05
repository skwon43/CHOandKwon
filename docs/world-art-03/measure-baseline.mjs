import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import { join } from "node:path";

const world = process.argv[2] ?? "public/world";
const expectedNames = [
  "underground_club_baked.glb", "b03.glb", "club_plan.json", "house-lightmap.png",
  "house-bake.json", "manifest.json",
];
const files = new Map(expectedNames.map((name) => [name, readFileSync(join(world, name))]));
const metadata = (data) => ({
  bytes: data.length,
  sha256: createHash("sha256").update(data).digest("hex"),
});
const assetMetadata = Object.fromEntries([...files].map(([name, data]) => [name, metadata(data)]));
const jsonFile = (name) => JSON.parse(files.get(name).toString("utf8"));
const manifest = jsonFile("manifest.json");
const plan = jsonFile("club_plan.json");
const bake = jsonFile("house-bake.json");

for (const ref of [...Object.values(manifest.venue), manifest.avatar.model]) {
  const name = ref.url.split("/").at(-1);
  const actual = assetMetadata[name];
  if (!actual || actual.bytes !== ref.bytes || actual.sha256 !== ref.sha256) {
    throw new Error("Release asset does not match manifest: " + name);
  }
}

function readGlb(file) {
  if (file.toString("ascii", 0, 4) !== "glTF" || file.readUInt32LE(4) !== 2) {
    throw new Error("Expected a glTF 2.0 binary.");
  }
  const jsonEnd = 20 + file.readUInt32LE(12);
  const doc = JSON.parse(file.toString("utf8", 20, jsonEnd));
  return { doc, binary: file.subarray(jsonEnd + 8) };
}

function nodeTransform(node, vertex) {
  if (node.matrix) {
    return [0, 1, 2].map((axis) => (
      node.matrix[axis] * vertex[0]
      + node.matrix[axis + 4] * vertex[1]
      + node.matrix[axis + 8] * vertex[2]
      + node.matrix[axis + 12]
    ));
  }
  const p = vertex.map((v, axis) => v * (node.scale?.[axis] ?? 1));
  const [x, y, z, w] = node.rotation ?? [0, 0, 0, 1];
  const cross = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
  const u = [x, y, z];
  const up = cross(u, p);
  const uup = cross(u, up);
  return p.map((v, axis) => v + 2 * (w * up[axis] + uup[axis]) + (node.translation?.[axis] ?? 0));
}

const toBlender = ([x, y, z]) => [x, -z, y];
const fixed = (number) => Number(number.toFixed(5));

function glbMeasures({ doc, binary }) {
  const parents = new Map();
  for (const [index, node] of doc.nodes.entries()) {
    for (const child of node.children ?? []) {
      parents.set(child, index);
    }
  }
  const positions = new Map();
  function readPositions(id) {
    if (positions.has(id)) return positions.get(id);
    const accessor = doc.accessors[id];
    if (accessor.componentType !== 5126 || accessor.type !== "VEC3" || accessor.sparse) {
      throw new Error("Expected dense float VEC3 positions.");
    }
    const view = doc.bufferViews[accessor.bufferView];
    const offset = (view.byteOffset ?? 0) + (accessor.byteOffset ?? 0);
    const stride = view.byteStride ?? 12;
    const vertices = Array.from({ length: accessor.count }, (_, index) => (
      [0, 4, 8].map((component) => binary.readFloatLE(offset + index * stride + component))
    ));
    positions.set(id, vertices);
    return vertices;
  }

  function boxes(indices, convert) {
    const lo = [Infinity, Infinity, Infinity];
    const hi = [-Infinity, -Infinity, -Infinity];
    for (const index of indices) {
      const node = doc.nodes[index];
      const ancestors = [node];
      for (let parent = parents.get(index); parent !== undefined; parent = parents.get(parent)) {
        ancestors.push(doc.nodes[parent]);
      }
      for (const primitive of doc.meshes[node.mesh].primitives) {
        for (const vertex of readPositions(primitive.attributes.POSITION)) {
          const world = convert(ancestors.reduce((point, ancestor) => nodeTransform(ancestor, point), vertex));
          for (const [axis, value] of world.entries()) {
            lo[axis] = Math.min(lo[axis], value);
            hi[axis] = Math.max(hi[axis], value);
          }
        }
      }
    }
    return { minM: lo.map(fixed), maxM: hi.map(fixed), sizeM: hi.map((value, axis) => fixed(value - lo[axis])) };
  }

  return {
    nodeBox(name) {
      const index = doc.nodes.findIndex((node) => node.name === name && node.mesh !== undefined);
      if (index < 0) throw new Error("Missing measured node: " + name);
      return boxes([index], toBlender);
    },
    avatarBox: () => boxes(doc.nodes.flatMap((node, index) => node.skin === undefined ? [] : [index]), (point) => point),
  };
}

const namedNodes = [
  "AR2 FrontLoungeRear", "AR2 FrontLoungeEnd", "AR2 Front Oval Coffee Table",
  "AR2 WestSofa1", "AR2 EastSofa1", "AR2 WestTable1", "AR2 EastTable1",
  "AR2 Bar | Counter cabinet and stone worktop", "AR2 Bar | Framed back-bar cabinets and shelves",
  ...Array.from({ length: 4 }, (_, index) => "AR2 Bar | Stool " + (index + 1) + " finished asset"),
  "ART DJ Booth", "ART Decks and Mixer", "ART LED Display", "ART LED Wall Frame", "Walk_Stage",
  "Walk_WestRamp", "Walk_EastRamp", "Walk_WestDeck", "Walk_EastDeck",
];

const embeddedTextureBytes = (doc) => doc.images.reduce((sum, image) => sum + doc.bufferViews[image.bufferView].byteLength, 0);

function measureVenue(venue, plan, bake, measuredNodes) {
  const { doc } = venue;
  const geometry = glbMeasures(venue);
  const uniqueMeshes = (pattern) => new Set(doc.nodes.filter((node) => pattern.test(node.name)).map((node) => node.mesh)).size;
  const receivers = doc.nodes.filter((node) => bake.receiverNodes.includes(node.name));
  const receiverPrimitives = receivers.flatMap((node) => (
    doc.meshes[node.mesh].primitives.filter((primitive) => primitive.attributes.TEXCOORD_1 !== undefined)
  ));
  if (receivers.length !== bake.receiverNodes.length || receiverPrimitives.length !== bake.primitiveCount) {
    throw new Error("House lightmap receivers do not match the bake manifest.");
  }

  return {
    venue: {
      interiorM: [plan.dimensions.interior_width, plan.dimensions.interior_depth, plan.dimensions.ceiling_underside],
      walkSurfaces: plan.walk_surfaces.length,
      collisionBoxes: plan.collision_boxes.length,
      markers: plan.markers.length,
      planCameras: plan.cameras.length,
      glbCameras: doc.cameras.length,
      nodes: doc.nodes.length,
      meshes: doc.meshes.length,
      materials: doc.materials.length,
      embeddedTextures: doc.images.length,
      embeddedTextureBytes: embeddedTextureBytes(doc),
      uniqueSideSofaMeshes: uniqueMeshes(/^AR2 (East|West)Sofa[1-5]$/),
      uniqueSideTableMeshes: uniqueMeshes(/^AR2 (East|West)Table[1-5]$/),
      uniqueBarStoolMeshes: uniqueMeshes(/^AR2 Bar \| Stool [1-4] finished asset$/),
      punctualLights: doc.extensions.KHR_lights_punctual.lights.length,
      runtimeReplacedLights: bake.replacedLights.length,
      runtimeLights: bake.remainingRealtimeLights,
      atlasSize: bake.atlasSize,
      receiverNodes: receivers.length,
      receiverPrimitives: receiverPrimitives.length,
    },
    geometryBlenderAxes: Object.fromEntries(measuredNodes.map((name) => [name, geometry.nodeBox(name)])),
  };
}

const [candidateGlb, candidatePlan, candidateBake] = process.argv.slice(3);
if (candidateGlb) {
  if (!candidatePlan || !candidateBake) throw new Error("Provide the candidate GLB, plan, and bake manifest paths.");
  const readJson = (path) => JSON.parse(readFileSync(path, "utf8"));
  const file = readFileSync(candidateGlb);
  const venue = measureVenue(readGlb(file), readJson(candidatePlan), readJson(candidateBake), [
    ...namedNodes, "AR3 Monitor L", "AR3 Monitor R", "Collider_DJBooth",
  ]);
  console.log(JSON.stringify({ candidate: metadata(file), ...venue }, null, 2));
} else {
  const avatar = readGlb(files.get("b03.glb"));
  const { venue, geometryBlenderAxes } = measureVenue(readGlb(files.get("underground_club_baked.glb")), plan, bake, namedNodes);
  console.log(JSON.stringify({
    assets: assetMetadata,
    venue,
    avatar: {
      profile: plan.avatar,
      glbBindGeometryBounds: glbMeasures(avatar).avatarBox(),
      embeddedTextureBytes: embeddedTextureBytes(avatar.doc),
      joints: avatar.doc.skins[0].joints.length,
      runtimeYaw: manifest.avatar.runtimeYawCorrectionRadians,
      animations: avatar.doc.animations.map(({ name }) => name),
    },
    geometryBlenderAxes,
  }, null, 2));
}
